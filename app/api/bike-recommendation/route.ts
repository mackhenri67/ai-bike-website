import { compactAiCatalogue } from "@/lib/ai-catalogue";
import { recommendBikeAccessories } from "@/lib/bike-accessories";
import { describeBikeIntent, extractPromptBudget, inferBikeIntent, resolveBikeRiderFit, type BikeRiderFit } from "@/lib/bike-intent";
import { resolveCompatibleBikeBuild, type PreferredBikeSelection } from "@/lib/bike-compatibility";
import { withAiDeadline, AiDeadlineError } from "@/lib/ai-request-deadline";
import { NextResponse } from "next/server";
import {
  getBikeBuilderSteps,
  getBikeAccessoryProducts,
  type BuilderStep,
} from "@/lib/data/customer/bike-builder";
import { getUser } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const maxDuration = 60;

const COOLDOWN_MS = 30_000;
// A basic cooldown for one running server. Use shared storage if deploying
// multiple server instances; this map is not a distributed rate limiter.
const nextRequestAt = new Map<string, number>();

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function reply(body: unknown, status = 200, headers?: Record<string, string>) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store", ...headers },
  });
}


function detectPricePriority(prompt: string): "cheapest" | "most_expensive" | null {
  const text = prompt.toLowerCase();
  if (/\b(?:most expensive|highest[- ]priced|highest price|maximum[- ]price|priciest)\b/.test(text)) {
    return "most_expensive";
  }
  if (/\b(?:cheapest|as cheap as possible|lowest[- ]priced|lowest price|minimum[- ]price|least expensive|minimi[sz]e cost)\b/.test(text)) {
    return "cheapest";
  }
  return null;
}

function availableSteps(steps: BuilderStep[]): BuilderStep[] {
  return steps.map((step) => ({
    ...step,
    products: step.products.filter(
      (product) =>
        product.stock > 0 &&
        Number.isFinite(product.price) &&
        product.price >= 0
    ),
  }));
}

export async function GET() {
  return reply({
    message:
      "Bike recommendation route is available. Sign in and send a POST request with a prompt.",
  });
}

async function recommend(request: Request, signal: AbortSignal, remainingMs: () => number) {
  try {
    const origin = request.headers.get("origin");
    if (origin && origin !== new URL(request.url).origin) {
      return reply({ error: "Please send the request from this website." }, 403);
    }

    const user = await getUser();
    if (!user) {
      return reply({ error: "Please log in before requesting an AI build." }, 401);
    }

    let body: unknown;
    try {
      const text = await request.text();
      if (text.length > 8_192) {
        return reply({ error: "The request is too long." }, 413);
      }
      body = JSON.parse(text) as unknown;
    } catch {
      return reply({ error: "Send a valid JSON request." }, 400);
    }

    if (!isRecord(body) || typeof body.prompt !== "string") {
      return reply({ error: "Please provide a prompt as text." }, 400);
    }

    const prompt = body.prompt.trim();
    const pricePriority = detectPricePriority(prompt);
    if (prompt.length < 3 || prompt.length > 2_000) {
      return reply({ error: "Your prompt must contain 3 to 2,000 characters." }, 400);
    }

    // A separately entered budget takes precedence. Otherwise, parse a PHP
    // ceiling stated naturally in the customer's prompt and enforce it here.
    const suppliedBudget = body.budget === undefined || body.budget === null
      ? null
      : body.budget;
    const budget = suppliedBudget ?? extractPromptBudget(prompt);
    if (
      budget !== null &&
      (typeof budget !== "number" ||
        !Number.isFinite(budget) ||
        budget <= 0 ||
        !Number.isSafeInteger(Math.round(budget * 100)))
    ) {
      return reply({ error: "Budget must be a positive number in PHP." }, 400);
    }
    const budgetCents = budget === null ? null : Math.round(budget * 100);

    if (body.riderFit !== undefined && body.riderFit !== null && !isRecord(body.riderFit)) {
      return reply({ error: "Rider fit measurements must be sent as an object." }, 400);
    }
    const suppliedFit = (isRecord(body.riderFit) ? body.riderFit : {}) as Record<string, unknown>;
    const readMeasurement = (
      field: "heightCm" | "inseamCm",
      minimum: number,
      maximum: number,
    ): number | null | "invalid" => {
      const value = suppliedFit[field];
      if (value === undefined || value === null || value === "") return null;
      if (typeof value !== "number" || !Number.isFinite(value) || value < minimum || value > maximum) {
        return "invalid";
      }
      return value;
    };
    const heightCm = readMeasurement("heightCm", 120, 220);
    const inseamCm = readMeasurement("inseamCm", 40, 120);
    if (heightCm === "invalid") {
      return reply({ error: "Rider height must be between 120 and 220 cm." }, 400);
    }
    if (inseamCm === "invalid") {
      return reply({ error: "Rider inseam must be between 40 and 120 cm." }, 400);
    }
    const riderFitInput: Partial<BikeRiderFit> = { heightCm, inseamCm };
    const riderFit = resolveBikeRiderFit(prompt, riderFitInput);

    const apiKey = process.env.GROQ_API_KEY?.trim();
    if (!apiKey) {
      return reply({
        error: "AI recommendations are temporarily unavailable. Please use the manual builder.",
        code: "AI_NOT_CONFIGURED",
      }, 503);
    }

    signal.throwIfAborted();
    const catalogueResult = await getBikeBuilderSteps();
    signal.throwIfAborted();
    if (catalogueResult.error || !catalogueResult.data?.length) {
      return reply({
        error: "The bike catalogue is currently unavailable. Please try again later.",
        code: "CATALOGUE_UNAVAILABLE",
      }, 503);
    }

    const steps = availableSteps(catalogueResult.data);
    const missingSteps = steps.filter((step) => step.products.length === 0);
    if (missingSteps.length > 0) {
      return reply({
        error: "A complete build is unavailable because some categories have no in-stock parts.",
        missingSteps: missingSteps.map((step) => step.name),
      }, 422);
    }

    const now = Date.now();
    for (const [id, expiry] of nextRequestAt) {
      if (expiry <= now) nextRequestAt.delete(id);
    }
    const retryAt = nextRequestAt.get(user.id);
    if (retryAt && retryAt > now) {
      const seconds = Math.ceil((retryAt - now) / 1_000);
      return reply(
        { error: "Please wait before requesting another AI build.", retryAfter: seconds },
        429,
        { "Retry-After": String(seconds) }
      );
    }
    if (nextRequestAt.size >= 2_000) {
      return reply({ error: "The AI builder is busy. Please try again shortly." }, 503);
    }
    nextRequestAt.set(user.id, now + COOLDOWN_MS);

    const catalogue = compactAiCatalogue(steps, prompt);
    if (!catalogue) {
      return reply({ error: "The catalogue is too large for this AI request. Please use the manual builder.", code: "AI_CATALOGUE_TOO_LARGE" }, 503);
    }
    const offeredIds = new Map(catalogue.map(step => [step.stepNumber, new Set(step.products.map(p => p.id))]));

    // Native server-side fetch: no extra SDK or automatic retries required.
    const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      cache: "no-store",
      signal: AbortSignal.any([
        signal,
        request.signal,
        AbortSignal.timeout(Math.max(1, Math.min(40_000, remainingMs() - 5_000))),
      ]),
      body: JSON.stringify({
        model: process.env.GROQ_MODEL?.trim() || "openai/gpt-oss-20b",
        max_completion_tokens: 2_048,
        reasoning_effort: "low",
        messages: [
          { role: "system", content: [
        "Interpret the rider's full natural-language request. Infer the riding purpose, terrain, rider fit, desired feel, and stated priorities instead of matching only isolated keywords.",
        "An open-ended request such as 'surprise me' means take initiative and create a balanced, coherent, well-rounded build. It does NOT mean choose the cheapest part in every category. Do not optimize for lowest price unless the rider explicitly asks for the cheapest or lowest-cost option.",
        "A numeric budget is a preferred maximum, not a reason to stop the recommendation. First seek a complete in-stock build within the budget. If no complete build can fit, still return one complete build using available products; preserve the rider's fit, riding style, and compatibility needs, then prefer the closest available total with the smallest amount over budget. Never return unavailable or omit categories solely because the budget is too low.",
        "Return an intent object with ridingStyle, priorities, selectionMode, and pricePreference. Use the closest supported riding style and only priorities supported by the request. Use balanced/no_preference for open-ended requests unless a clear goal is stated.",
        "Recommend using only the supplied in-stock catalogue. Some specifications are abbreviated; never assume omitted specifications. Never invent products, prices, stock, variants, or specifications.",
        "For status ok, select exactly one existing product ID for every step and a reason under 20 words. Choose variantOptions only from that product's listed in-stock variants and return exact label/value pairs. Use the rider's height to choose the closest suitable available frame size.",
        "Consider the complete bike as a system. Prefer parts that suit the riding request and work together. Do not knowingly select incompatible parts. If specifications do not establish compatibility, mark the uncertainty in the explanation rather than pretending it is confirmed.",
        "budgetPHP covers parts only. Stay within it when a complete suitable build is available; otherwise still recommend the closest complete suitable build and let the server clearly disclose any overage.",
        ...(pricePriority === "cheapest" ? ["The customer explicitly requested the lowest cost. Among complete builds with the best compatibility and riding fit, minimize the actual total using catalogue prices."] : []),
        ...(pricePriority === "most_expensive" ? ["The customer explicitly requested the highest price. Among complete builds with the best compatibility and riding fit, prefer the highest actual catalogue total."] : []),
        "Do not calculate, estimate, or mention a build total or any total price in your explanation. The server calculates the displayed total from the final selected catalogue items.",
        "The server has confirmed that every required category has in-stock products. Always return one closest available product for every step, even if the catalogue can only provide an approximate fit.",
      ].join("\n") },
          { role: "user", content: JSON.stringify({ riderRequest: prompt, riderProfile: riderFit, budgetPHP: budget, currency: "PHP", catalogue }) },
        ],
        response_format: {
          type: "json_schema",
          json_schema: {
            name: "bike_recommendation",
            strict: true,
            schema: {
          type: "object",
          properties: {
            status: { type: "string", enum: ["ok"] },
            explanation: { type: "string" },
            intent: {
              type: "object",
              properties: {
                ridingStyle: {
                  type: "string",
                  enum: ["road", "mountain", "gravel", "commuting", "touring", "racing", "downhill", "trail", "fitness", "casual", "all_round", "unspecified"],
                },
                priorities: {
                  type: "array",
                  items: {
                    type: "string",
                    enum: ["comfort", "performance", "durability", "lightweight", "versatility", "style", "wet_weather", "low_maintenance", "value"],
                  },
                },
                selectionMode: {
                  type: "string",
                  enum: ["balanced", "economy", "value", "performance", "comfort", "durability", "lightweight", "versatile", "style", "premium"],
                },
                pricePreference: {
                  type: "string",
                  enum: ["none", "lowest_cost", "best_value", "premium"],
                },
              },
              required: ["ridingStyle", "priorities", "selectionMode", "pricePreference"],
              additionalProperties: false,
            },
            selections: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  stepNumber: { type: "integer" },
                  productId: { type: "string" },
                  reason: { type: "string" },
                  variantOptions: { type: "array", items: { type: "object", properties: { label: { type: "string" }, value: { type: "string" } }, required: ["label", "value"], additionalProperties: false } },
                },
                required: ["stepNumber", "productId", "reason", "variantOptions"],
                additionalProperties: false,
              },
            },
          },
          required: ["status", "explanation", "intent", "selections"],
          additionalProperties: false,
        },
          },
        },
      }),
    });
    if (response.status === 413) {
      console.error("[bike-recommendation] Groq rejected request size", {
        status: 413, catalogueBytes: Buffer.byteLength(JSON.stringify(catalogue), "utf8"),
      });
      return reply({ error: "The AI request exceeds the provider's size limit. Please shorten your request or use the manual builder.", code: "AI_REQUEST_TOO_LARGE" }, 503);
    }
    if (!response.ok) {
      // Log only structured provider error metadata, never the full response,
      // request prompt, or authorization header.
      let providerCode: string | undefined;
      let providerType: string | undefined;
      let providerMessage: string | undefined;
      try {
        const providerBody: unknown = await response.json();
        const providerError = isRecord(providerBody) && isRecord(providerBody.error)
          ? providerBody.error
          : null;
        if (providerError) {
          if (typeof providerError.code === "string") providerCode = providerError.code.slice(0, 100);
          if (typeof providerError.type === "string") providerType = providerError.type.slice(0, 100);
          if (typeof providerError.message === "string") providerMessage = providerError.message.slice(0, 500);
        }
      } catch {
        // Ignore non-JSON provider error bodies.
      }
      console.error("[bike-recommendation] Provider rejected request", {
        status: response.status,
        code: providerCode,
        type: providerType,
        message: providerMessage,
      });
      throw Object.assign(new Error("Groq request failed"), { status: response.status });
    }
    const result: unknown = await response.json();
    const choices = isRecord(result) && Array.isArray(result.choices) ? result.choices : [];
    const first = choices[0];
    const message = isRecord(first) && isRecord(first.message) ? first.message : null;
    const outputText = message && typeof message.content === "string" ? message.content : "";
    signal.throwIfAborted();

    let recommendation: unknown;
    try {
      recommendation = JSON.parse(outputText) as unknown;
    } catch {
      return reply({ error: "Groq returned an unreadable recommendation. Please try again." }, 502);
    }
    if (
      !isRecord(recommendation) ||
      typeof recommendation.explanation !== "string" ||
      !Array.isArray(recommendation.selections)
    ) {
      return reply({ error: "Groq returned an invalid recommendation." }, 502);
    }
    if (recommendation.status === "unavailable") {
      return reply({
        error: recommendation.explanation.trim().slice(0, 1_000) ||
          "No suitable build is available from the current catalogue.",
      }, 422);
    }
    if (
      recommendation.status !== "ok" ||
      recommendation.selections.length !== steps.length
    ) {
      return reply({ error: "Groq did not return a complete build." }, 502);
    }

    // Re-read stock and prices after generation; never trust model-supplied
    // prices or assume the catalogue stayed unchanged during the request.
    const latest = await getBikeBuilderSteps();
    if (latest.error || !latest.data?.length) {
      return reply({ error: "The catalogue could not be checked. Please try again." }, 503);
    }
    const latestSteps = availableSteps(latest.data);
    const latestByStep = new Map(
      latestSteps.map((step) => [step.stepNumber, step]),
    );
    const seenSteps = new Set<number>();
    const preferred = new Map<number, PreferredBikeSelection>();

    // Validate the AI's primary suggestions against the fresh catalogue.
    // The compatibility resolver may replace them only with real in-stock
    // alternatives from the same builder category.
    for (const choice of recommendation.selections) {
      if (
        !isRecord(choice) ||
        typeof choice.stepNumber !== "number" ||
        !Number.isInteger(choice.stepNumber) ||
        typeof choice.productId !== "string" ||
        typeof choice.reason !== "string" ||
        !Array.isArray(choice.variantOptions) ||
        choice.variantOptions.some(
          (item) =>
            !isRecord(item) ||
            typeof item.label !== "string" ||
            typeof item.value !== "string",
        ) ||
        seenSteps.has(choice.stepNumber)
      ) {
        return reply({ error: "Groq returned an invalid or duplicate selection." }, 502);
      }

      const step = latestByStep.get(choice.stepNumber);
      const product = step?.products.find((item) => item.id === choice.productId);
      if (
        !step ||
        !product ||
        !offeredIds.get(choice.stepNumber)?.has(choice.productId)
      ) {
        return reply({
          error: "A suggested product is invalid, unavailable, or in the wrong category. Please try again.",
        }, 502);
      }

      seenSteps.add(choice.stepNumber);
      const variantOptions = Object.fromEntries(
        (choice.variantOptions as { label: string; value: string }[]).map(
          (item) => [item.label, item.value],
        ),
      );
      preferred.set(choice.stepNumber, {
        productId: product.id,
        variantOptions,
        reason: choice.reason.trim().slice(0, 500),
      });
    }

    if (
      seenSteps.size !== latestByStep.size ||
      !steps.every((step) => seenSteps.has(step.stepNumber))
    ) {
      return reply({ error: "The builder steps changed. Please request a new recommendation." }, 409);
    }

    const intent = inferBikeIntent(prompt, recommendation.intent);
    // Enforce the priority limit locally; Groq strict schemas reject maxItems.
    intent.priorities = intent.priorities.slice(0, 5);
    // First try a complete build at or below the customer's preferred budget.
    // If no budget-fitting build avoids known compatibility conflicts, choose
    // the lowest-priced complete build among the best compatible in-stock
    // options while retaining the rider's request and fit.
    let resolved = resolveCompatibleBikeBuild(
      latestSteps,
      preferred,
      prompt,
      budgetCents,
      pricePriority,
      intent,
      riderFit,
    );
    const budgetFallbackApplied = budgetCents !== null &&
      (!resolved || resolved.compatibility.status === "best_match");
    if (budgetFallbackApplied) {
      resolved = resolveCompatibleBikeBuild(
        latestSteps,
        preferred,
        prompt,
        null,
        "cheapest",
        intent,
        riderFit,
      );
    }
    if (!resolved) {
      return reply({
        error: "A complete build could not be assembled from the current in-stock catalogue. Please review the available parts.",
      }, 422);
    }
    const budgetExceeded = budgetCents !== null && resolved.totalCents > budgetCents;
    const budgetOverageCents = budgetExceeded ? resolved.totalCents - budgetCents! : 0;

    const frameSelection = resolved.selections.find((selection) => selection.stepNumber === 1);
    const frameSizeEntry = Object.entries(frameSelection?.axisValues ?? {})
      .find(([label]) => /size|frame/i.test(label));
    const frameSize = frameSizeEntry?.[1] ?? null;
    const fitReview = riderFit.heightCm !== null || riderFit.inseamCm !== null
      ? {
          heightCm: riderFit.heightCm,
          inseamCm: riderFit.inseamCm,
          frameSize,
          notice: riderFit.heightCm !== null && riderFit.inseamCm !== null
            ? "Height set the starting frame size and inseam was used as a proportional fit check. Frame geometry varies by model, so ask LNR to confirm reach and standover before assembly."
            : riderFit.heightCm !== null
              ? "Height set the starting frame size. An inseam measurement can further refine the starting suggestion; LNR should confirm the final fit against the selected frame geometry."
              : "Your inseam is recorded, but height is also needed for a reliable starting size. Ask LNR to confirm frame sizing and standover before assembly.",
        }
      : null;

    const accessoryCatalogue = await getBikeAccessoryProducts();
    signal.throwIfAborted();
    const accessories = recommendBikeAccessories(
      accessoryCatalogue.data ?? [],
      intent,
      prompt,
    );

    return reply({
      selections: resolved.selections,
      // Never display the model's free-form cost claims. The summary is
      // generated from the validated interpretation; prices come only from
      // the final server-selected catalogue records below.
      explanation: describeBikeIntent(intent, budgetFallbackApplied),
      intent,
      fitReview,
      accessories,
      totalCents: resolved.totalCents,
      total: resolved.totalCents / 100,
      currency: "PHP",
      budget,
      budgetExceeded,
      budgetOverageCents,
      compatibilityStatus: resolved.compatibility.status,
      compatibilityNotice: resolved.compatibility.notice,
      compatibilityChecks: resolved.compatibility.checks,
    });
  } catch (error) {
    const name = isRecord(error) && typeof error.name === "string" ? error.name : "";
    if (signal.aborted || error instanceof AiDeadlineError || /Timeout|Deadline|ContinuationInterrupted/.test(name)) {
      console.error("[bike-recommendation] Request timed out", { name });
      return timeoutReply();
    }
    const status = isRecord(error) && typeof error.status === "number" ? error.status : undefined;
    // Do not log the raw SDK error: it may contain request details.
    console.error("[bike-recommendation] Request failed", { status });
    if (status === 429) {
      return reply({ error: "Groq's request quota was reached. Try again later or check your Groq usage." }, 429);
    }
    if (status === 401 || status === 403) {
      return reply({
        error: "AI recommendations are temporarily unavailable. Please use the manual builder.",
        code: "AI_CREDENTIALS_INVALID",
      }, 503);
    }
    if (status === 400 || status === 404) {
      return reply({
        error: "AI recommendations are temporarily unavailable. Please use the manual builder.",
        code: "AI_MODEL_OR_REQUEST_INVALID",
      }, 503);
    }
    return reply({ error: "The AI recommendation could not be completed. Please try again." }, 502);
  }
}

function timeoutReply() {
  return reply({
    error: "The AI builder took too long to respond. Please try again, or use the manual builder.",
    code: "AI_TIMEOUT",
  }, 504);
}

export async function POST(request: Request) {
  try {
    return await withAiDeadline((signal, remainingMs) => recommend(request, signal, remainingMs));
  } catch (error) {
    if (error instanceof AiDeadlineError) {
      console.error("[bike-recommendation] Overall request deadline exceeded");
      return timeoutReply();
    }
    return reply({ error: "The AI recommendation could not be completed. Please try again." }, 502);
  }
}
