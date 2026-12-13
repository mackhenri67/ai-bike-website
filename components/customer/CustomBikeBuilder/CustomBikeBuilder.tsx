"use client";
import { useRouter } from "next/navigation";
import { saveDirectCheckout } from "../direct-checkout";
import type { AddToCartInput } from "../cart-store";
import { legacyOptions } from "@/lib/product-options";
import { builderAxes, builderStartingPrice, builderVariant } from "@/lib/builder-options";

import Image from "next/image";
import Link from "next/link";
import { useMemo, useState } from "react";
import { useCart } from "../CartContext";
import { formatPeso, PRODUCT_PLACEHOLDER_SRC } from "../data";
import type {
  BuilderStep,
  BuilderProduct,
} from "@/lib/data/customer/bike-builder";
import styles from "./CustomBikeBuilder.module.css";

/**
 * "Custom Bike Builder" — a 10-step product configurator.
 *
 * Flow:
 *   1. Landing   – hero, price, optional AI prompt + the 10-part checklist,
 *                  then "Start building".
 *   2. Builder   – steps 1..10. For each step the customer picks one part and
 *                  answers that part's customization axes (size/colour, etc.).
 *   3. Review    – the full 10-part build with line total + grand total.
 *
 * On "Add to cart" every chosen part becomes its own cart line, so the whole
 * build appears alongside normal storefront items in the existing cart,
 * checkout and order pipeline (the selected axes are carried on the existing
 * size/color fields — no new cart machinery needed).
 *
 * All step + product data is passed in from the server component
 * (`getBikeBuilderSteps`), never hardcoded here.
 */

type View = "landing" | "builder" | "review";

type Selection = {
  /** Chosen product for this step. */
  product: BuilderProduct;
  /** axis label → chosen option string. */
  axisValues: Record<string, string>;
  /** Cleared if the customer replaces the suggested product. */
  reason?: string;
};

type AiCompatibilityReview = {
  status: "compatible" | "best_match" | "unverified";
  notice: string;
  checks: Array<{
    area: string;
    status: "match" | "mismatch" | "unknown";
    detail: string;
  }>;
};

type AiFitReview = {
  heightCm: number | null;
  inseamCm: number | null;
  frameSize: string | null;
  notice: string;
};


function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isAvailableProduct(value: unknown): value is BuilderProduct {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    typeof value.name === "string" &&
    typeof value.slug === "string" &&
    (value.description === null || typeof value.description === "string") &&
    Array.isArray(value.specs) &&
    value.specs.every((spec: unknown) => typeof spec === "string") &&
    typeof value.price === "number" &&
    Number.isFinite(value.price) &&
    value.price >= 0 &&
    (value.compareAtPrice === null ||
      (typeof value.compareAtPrice === "number" &&
        Number.isFinite(value.compareAtPrice))) &&
    typeof value.stock === "number" &&
    Number.isFinite(value.stock) &&
    value.stock > 0 &&
    (value.image === null || typeof value.image === "string")
  );
}

function hasChosenOptions(step: BuilderStep, selection?: Selection): boolean {
  return Boolean(
    selection &&
      selection.product.stock > 0 &&
      (!selection.product.variants?.length ||
        Boolean(builderVariant(selection.product, selection.axisValues))) &&
      builderAxes(step, selection.product).every(
        (axis) =>
          axis.options.length === 0 ||
          axis.options.includes(selection.axisValues[axis.label]),
      ),
  );
}

const AI_SUGGESTIONS = [
  "Daily commute on mixed city roads, rainy weather, 170cm",
  "Mountain trails, rocky terrain, 4'11\", comfort and control",
  "Road riding and long distances, 175cm, lightweight and efficient",
];

export default function CustomBikeBuilder({
  steps,
  stepsError,
}: {
  steps: BuilderStep[];
  stepsError: string | null;
}) {
  const { addItem } = useCart();
  const router = useRouter();
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [view, setView] = useState<View>("landing");
  const [currentStep, setCurrentStep] = useState(0);
  const [prompt, setPrompt] = useState("");
  // stepNumber -> Selection
  const [selections, setSelections] = useState<Record<number, Selection>>({});
  const [added, setAdded] = useState(false);
  const [aiGenerated, setAiGenerated] = useState(false);
  const [budgetInput, setBudgetInput] = useState("");
  const [heightInput, setHeightInput] = useState("");
  const [inseamInput, setInseamInput] = useState("");
  const [aiBudget, setAiBudget] = useState<number | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [loginRequired, setLoginRequired] = useState(false);
  const [aiExplanation, setAiExplanation] = useState("");
  const [aiCompatibility, setAiCompatibility] = useState<AiCompatibilityReview | null>(null);
  const [aiFitReview, setAiFitReview] = useState<AiFitReview | null>(null);
  const [aiOriginalPrompt, setAiOriginalPrompt] = useState("");
  const [refinePrompt, setRefinePrompt] = useState("");
  const [refineLoading, setRefineLoading] = useState(false);
  const [refineError, setRefineError] = useState<string | null>(null);
  const [refineOpen, setRefineOpen] = useState(false);
  const [refineBudgetNotice, setRefineBudgetNotice] = useState<string | null>(null);
  const [editingStepNumber, setEditingStepNumber] = useState<number | null>(null);
  const [editingSelection, setEditingSelection] = useState<Selection | null>(null);
  const [partEditLoading, setPartEditLoading] = useState(false);
  const [partEditError, setPartEditError] = useState<string | null>(null);

  const orderedSteps = useMemo(
    () => [...steps].sort((a, b) => a.stepNumber - b.stepNumber),
    [steps],
  );
  const startingPrice = useMemo(
    () => builderStartingPrice(orderedSteps),
    [orderedSteps],
  );

  const startBuilding = () => {
    // Pre-select the first in-stock product + first axis option on every step
    // so the customer can jump straight in and refine as they go.
    const initial: Record<number, Selection> = {};
    for (const step of orderedSteps) {
      const firstInStock = step.products.find((p) => p.stock > 0);
      if (!firstInStock) continue;
      const values: Record<string, string> = {};
      for (const axis of builderAxes(step, firstInStock)) {
        if (axis.options.length > 0) values[axis.label] = axis.options[0];
      }
      const firstChoice = firstInStock.variants?.find((v) => v.available && v.stock > 0);
      if (firstChoice) Object.assign(values, legacyOptions(firstChoice));
      initial[step.stepNumber] = {
        product: (() => {
          const v = builderVariant(firstInStock, values);
          return v
            ? {
                ...firstInStock,
                price: v.price,
                stock: Math.min(
                  firstInStock.catalogueStock ?? firstInStock.stock,
                  v.stock,
                ),
              }
            : firstInStock;
        })(),
        axisValues: values,
      };
    }
    setAiGenerated(false);
    setEditingStepNumber(null);
    setEditingSelection(null);
    setPartEditError(null);
    setAiBudget(null);
    setAiCompatibility(null);
    setAiFitReview(null);
    setAiExplanation("");
    setAiOriginalPrompt("");
    setRefinePrompt("");
    setRefineError(null);
    setRefineOpen(false);
    setRefineBudgetNotice(null);
    setAiError(null);
    setLoginRequired(false);
    setSelections(initial);
    setCurrentStep(0);
    setAdded(false);
    setView(orderedSteps.length > 0 ? "builder" : "review");
  };

  const changeAxis = (stepNumber: number, label: string, value: string) => {
    setAdded(false);
    // Any customer edit invalidates the AI compatibility check for the
    // original complete combination.
    setAiCompatibility(null);
    setRefineBudgetNotice(null);
    setSelections((previous) => {
      const selection = previous[stepNumber];
      if (!selection) return previous;
      const step = orderedSteps.find((item) => item.stepNumber === stepNumber)!;
      const axes = builderAxes(step, selection.product);
      const index = axes.findIndex((axis) => axis.label === label);
      const candidate = selection.product.variants?.find((row) => row.available && row.stock > 0 && legacyOptions(row)[label] === value && axes.slice(0, index).every((axis) => legacyOptions(row)[axis.label] === selection.axisValues[axis.label]));
      const picks = candidate ? legacyOptions(candidate) : { ...selection.axisValues, [label]: value };
      const v = builderVariant(selection.product, picks);
      return { ...previous, [stepNumber]: { ...selection, axisValues: picks, product: v ? { ...selection.product, price: v.price, stock: Math.min(selection.product.catalogueStock ?? selection.product.stock, v.stock) } : selection.product } };

    });
  };


  const openPartEditor = (stepNumber: number) => {
    const current = selections[stepNumber];
    if (!current) return;
    setEditingStepNumber(stepNumber);
    setEditingSelection(current);
    setPartEditError(null);
    setPartEditLoading(false);
  };

  const choosePartReplacement = (stepNumber: number, product: BuilderProduct) => {
    const step = orderedSteps.find((item) => item.stepNumber === stepNumber);
    if (!step || product.stock <= 0) return;
    const values: Record<string, string> = {};
    for (const axis of builderAxes(step, product)) {
      if (axis.options.length > 0) values[axis.label] = axis.options[0];
    }
    const firstVariant = product.variants?.find((variant) => variant.available && variant.stock > 0);
    if (firstVariant) Object.assign(values, legacyOptions(firstVariant));
    const variant = builderVariant(product, values);
    setEditingSelection({
      product: variant
        ? {
            ...product,
            price: variant.price,
            stock: Math.min(product.catalogueStock ?? product.stock, variant.stock),
          }
        : product,
      axisValues: values,
    });
    setPartEditError(null);
  };

  const changePartReplacementAxis = (stepNumber: number, label: string, value: string) => {
    const step = orderedSteps.find((item) => item.stepNumber === stepNumber);
    if (!step || !editingSelection) return;
    const axes = builderAxes(step, editingSelection.product);
    const axisIndex = axes.findIndex((axis) => axis.label === label);
    const candidate = editingSelection.product.variants?.find(
      (row) =>
        row.available &&
        row.stock > 0 &&
        legacyOptions(row)[label] === value &&
        axes.slice(0, axisIndex).every(
          (axis) => legacyOptions(row)[axis.label] === editingSelection.axisValues[axis.label],
        ),
    );
    const axisValues = candidate
      ? legacyOptions(candidate)
      : { ...editingSelection.axisValues, [label]: value };
    const variant = builderVariant(editingSelection.product, axisValues);
    setEditingSelection({
      ...editingSelection,
      axisValues,
      product: variant
        ? {
            ...editingSelection.product,
            price: variant.price,
            stock: Math.min(
              editingSelection.product.catalogueStock ?? editingSelection.product.stock,
              variant.stock,
            ),
          }
        : editingSelection.product,
    });
    setPartEditError(null);
  };

  const applyPartReplacement = async (stepNumber: number) => {
    if (partEditLoading || !editingSelection || editingStepNumber !== stepNumber) return;
    const step = orderedSteps.find((item) => item.stepNumber === stepNumber);
    if (!step || !hasChosenOptions(step, editingSelection)) {
      setPartEditError("Choose an available product and all required options first.");
      return;
    }
    if (!aiOriginalPrompt) {
      setPartEditError("The original AI build details are missing. Generate a new AI build before editing a part here.");
      return;
    }

    const currentSelections = orderedSteps.map((item) => {
      const selection = selections[item.stepNumber];
      return selection
        ? {
            stepNumber: item.stepNumber,
            productId: selection.product.id,
            axisValues: selection.axisValues,
          }
        : null;
    });
    if (currentSelections.some((item) => item === null)) {
      setPartEditError("Your current build is incomplete. Review the missing parts before continuing.");
      return;
    }

    setPartEditError(null);
    setLoginRequired(false);
    setPartEditLoading(true);
    try {
      const response = await fetch("/api/bike-recommendation", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({
          mode: "part-edit",
          prompt: "Apply the selected part replacement.",
          originalPrompt: aiOriginalPrompt,
          changedStepNumber: stepNumber,
          replacementProductId: editingSelection.product.id,
          replacementAxisValues: editingSelection.axisValues,
          currentSelections,
          riderFit: aiFitReview
            ? { heightCm: aiFitReview.heightCm, inseamCm: aiFitReview.inseamCm }
            : { heightCm: null, inseamCm: null },
        }),
      });
      let data: unknown;
      try {
        data = await response.json();
      } catch {
        throw new Error("The part editor is unavailable. Your current build has not been changed.");
      }
      if (!response.ok) {
        setLoginRequired(response.status === 401);
        throw new Error(
          isRecord(data) && typeof data.error === "string"
            ? data.error
            : "The selected replacement could not be applied. Your current build has not been changed.",
        );
      }
      if (!isRecord(data) || !Array.isArray(data.selections) || data.selections.length !== orderedSteps.length) {
        throw new Error("The server did not return a complete updated build. Your current selections have not been changed.");
      }

      const updated: Record<number, Selection> = {};
      for (const choice of data.selections) {
        if (
          !isRecord(choice) ||
          typeof choice.stepNumber !== "number" ||
          !Number.isInteger(choice.stepNumber) ||
          typeof choice.productId !== "string" ||
          typeof choice.reason !== "string" ||
          !isRecord(choice.axisValues) ||
          Object.values(choice.axisValues).some((value) => typeof value !== "string") ||
          !isAvailableProduct(choice.product) ||
          choice.product.id !== choice.productId ||
          updated[choice.stepNumber]
        ) {
          throw new Error("The updated build contained an invalid part. Your current selections have not been changed.");
        }
        if (!orderedSteps.some((item) => item.stepNumber === choice.stepNumber)) {
          throw new Error("The component categories have changed. Refresh the builder and try again.");
        }
        updated[choice.stepNumber] = {
          product: choice.product,
          axisValues: choice.axisValues as Record<string, string>,
          reason: choice.reason.trim().slice(0, 500),
        };
      }

      if (!orderedSteps.every((item) => Boolean(updated[item.stepNumber]))) {
        throw new Error("The server did not preserve every component category. Your current selections have not been changed.");
      }

      const calculatedTotalCents = Object.values(updated).reduce(
        (sum, selection) => sum + Math.round(selection.product.price * 100),
        0,
      );
      if (
        typeof data.totalCents !== "number" ||
        !Number.isSafeInteger(data.totalCents) ||
        data.totalCents !== calculatedTotalCents
      ) {
        throw new Error("The updated prices did not match the server total. Your current selections have not been changed.");
      }

      if (
        !["compatible", "best_match", "unverified"].includes(String(data.compatibilityStatus)) ||
        typeof data.compatibilityNotice !== "string" ||
        !Array.isArray(data.compatibilityChecks)
      ) {
        throw new Error("The updated compatibility review could not be verified. Your current selections have not been changed.");
      }
      const checks = data.compatibilityChecks.filter(
        (check: unknown): check is AiCompatibilityReview["checks"][number] =>
          isRecord(check) &&
          typeof check.area === "string" &&
          ["match", "mismatch", "unknown"].includes(String(check.status)) &&
          typeof check.detail === "string",
      );

      const fitValue = isRecord(data.fitReview) ? data.fitReview : null;
      const nextFitReview: AiFitReview | null =
        fitValue &&
        (fitValue.heightCm === null || (typeof fitValue.heightCm === "number" && Number.isFinite(fitValue.heightCm))) &&
        (fitValue.inseamCm === null || (typeof fitValue.inseamCm === "number" && Number.isFinite(fitValue.inseamCm))) &&
        (fitValue.frameSize === null || typeof fitValue.frameSize === "string") &&
        typeof fitValue.notice === "string"
          ? {
              heightCm: fitValue.heightCm as number | null,
              inseamCm: fitValue.inseamCm as number | null,
              frameSize: fitValue.frameSize as string | null,
              notice: fitValue.notice.slice(0, 500),
            }
          : null;

      setSelections(updated);
      setAiExplanation(typeof data.explanation === "string" ? data.explanation.slice(0, 1_000) : "");
      setAiCompatibility({
        status: data.compatibilityStatus as AiCompatibilityReview["status"],
        notice: data.compatibilityNotice,
        checks,
      });
      setAiFitReview(nextFitReview);
      setRefineBudgetNotice(null);
      setAdded(false);
      setEditingStepNumber(null);
      setEditingSelection(null);
    } catch (error) {
      setPartEditError(
        error instanceof Error && !(error instanceof TypeError)
          ? error.message
          : "The part editor could not be reached. Your current build has not been changed.",
      );
    } finally {
      setPartEditLoading(false);
    }
  };

  const requestAiBuild = async () => {
    if (aiLoading) return;
    setEditingStepNumber(null);
    setEditingSelection(null);
    setPartEditError(null);
    setAiError(null);
    setLoginRequired(false);
    setAiCompatibility(null);
    setAiFitReview(null);
    setAiExplanation("");
    setAiBudget(null);
    setRefineOpen(false);
    setRefineBudgetNotice(null);
    const riderPrompt = prompt.trim();
    if (riderPrompt.length < 3 || riderPrompt.length > 2_000) {
      setAiError(
        "Describe how and where you ride using 3 to 2,000 characters.",
      );
      return;
    }
    const budget = budgetInput.trim() === "" ? null : Number(budgetInput);
    if (
      budget !== null &&
      (!Number.isFinite(budget) ||
        budget <= 0 ||
        !Number.isSafeInteger(Math.round(budget * 100)))
    ) {
      setAiError("Enter a positive parts budget in pesos, or leave it empty.");
      return;
    }

    const heightCm = heightInput.trim() === "" ? null : Number(heightInput);
    const inseamCm = inseamInput.trim() === "" ? null : Number(inseamInput);
    if (heightCm !== null && (!Number.isFinite(heightCm) || heightCm < 120 || heightCm > 220)) {
      setAiError("Enter a rider height between 120 and 220 cm, or leave it empty.");
      return;
    }
    if (inseamCm !== null && (!Number.isFinite(inseamCm) || inseamCm < 40 || inseamCm > 120)) {
      setAiError("Enter an inseam between 40 and 120 cm, or leave it empty.");
      return;
    }

    setAiLoading(true);
    try {
      const response = await fetch("/api/bike-recommendation", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({
          prompt: riderPrompt,
          budget,
          riderFit: { heightCm, inseamCm },
        }),
      });
      let data: unknown;
      try {
        data = await response.json();
      } catch {
        throw new Error("The AI builder is unavailable. Please try again.");
      }
      if (!response.ok) {
        setLoginRequired(response.status === 401);
        let message =
          isRecord(data) && typeof data.error === "string"
            ? data.error
            : "The AI builder could not complete your request.";
        if (isRecord(data) && Array.isArray(data.missingSteps)) {
          const missing = data.missingSteps.filter(
            (name: unknown): name is string => typeof name === "string",
          );
          if (missing.length > 0)
            message += " Unavailable parts: " + missing.join(", ") + ".";
        }
        if (
          response.status === 429 &&
          isRecord(data) &&
          typeof data.retryAfter === "number" &&
          Number.isFinite(data.retryAfter) &&
          data.retryAfter > 0
        ) {
          message +=
            " Try again in " + Math.ceil(data.retryAfter) + " seconds.";
        }
        throw new Error(message);
      }
      if (
        !isRecord(data) ||
        !Array.isArray(data.selections) ||
        data.selections.length !== orderedSteps.length
      ) {
        throw new Error(
          "The AI builder did not return a complete recommendation.",
        );
      }

      const suggested: Record<number, Selection> = {};
      for (const choice of data.selections) {
        if (
          !isRecord(choice) ||
          typeof choice.stepNumber !== "number" ||
          !Number.isInteger(choice.stepNumber) ||
          typeof choice.productId !== "string" ||
          typeof choice.reason !== "string" ||
          !isRecord(choice.axisValues) ||
          Object.values(choice.axisValues).some(value => typeof value !== "string") ||
          !isAvailableProduct(choice.product) ||
          choice.product.id !== choice.productId ||
          suggested[choice.stepNumber]
        ) {
          throw new Error(
            "The AI builder returned an invalid selection. Please try again.",
          );
        }
        const step = orderedSteps.find(
          (item) => item.stepNumber === choice.stepNumber,
        );
        if (
          !step
        ) {
          throw new Error(
            "The catalogue has changed. Refresh the page and request a new build.",
          );
        }
        suggested[choice.stepNumber] = {
          product: choice.product,
          // The server resolves these against currently available catalogue variants.
          axisValues: choice.axisValues as Record<string, string>,
          reason: choice.reason.trim().slice(0, 500),
        };
      }

      const selectedTotalCents = Object.values(suggested).reduce(
        (sum, selection) => sum + Math.round(selection.product.price * 100),
        0,
      );
      if (
        typeof data.totalCents !== "number" ||
        !Number.isSafeInteger(data.totalCents) ||
        data.totalCents !== selectedTotalCents
      ) {
        throw new Error(
          "The recommended build prices did not match the server total. Please request the build again.",
        );
      }

      const allowedCompatibilityStatuses = ["compatible", "best_match", "unverified"];
      if (
        !allowedCompatibilityStatuses.includes(String(data.compatibilityStatus)) ||
        typeof data.compatibilityNotice !== "string" ||
        !Array.isArray(data.compatibilityChecks)
      ) {
        throw new Error(
          "The compatibility review could not be verified. Please request the build again.",
        );
      }
      const compatibilityChecks = data.compatibilityChecks.filter(
        (check: unknown): check is AiCompatibilityReview["checks"][number] =>
          isRecord(check) &&
          typeof check.area === "string" &&
          ["match", "mismatch", "unknown"].includes(String(check.status)) &&
          typeof check.detail === "string",
      );

      const fitValue = isRecord(data.fitReview) ? data.fitReview : null;
      const fitReview: AiFitReview | null =
        fitValue &&
        (fitValue.heightCm === null || (typeof fitValue.heightCm === "number" && Number.isFinite(fitValue.heightCm))) &&
        (fitValue.inseamCm === null || (typeof fitValue.inseamCm === "number" && Number.isFinite(fitValue.inseamCm))) &&
        (fitValue.frameSize === null || typeof fitValue.frameSize === "string") &&
        typeof fitValue.notice === "string"
          ? {
              heightCm: fitValue.heightCm as number | null,
              inseamCm: fitValue.inseamCm as number | null,
              frameSize: fitValue.frameSize as string | null,
              notice: fitValue.notice.slice(0, 500),
            }
          : null;

      setSelections(suggested);
      setAiFitReview(fitReview);
      // This is a server-generated interpretation summary, not the model's
      // free-form explanation, so it cannot invent totals or claim a cheapest build.
      setAiExplanation(typeof data.explanation === "string" ? data.explanation.slice(0, 1_000) : "");
      setAiCompatibility({
        status: data.compatibilityStatus as AiCompatibilityReview["status"],
        notice: data.compatibilityNotice,
        checks: compatibilityChecks,
      });
      setAiBudget(
        typeof data.budget === "number" && Number.isFinite(data.budget) && data.budget > 0
          ? data.budget
          : null,
      );
      setAiOriginalPrompt(riderPrompt);
      setRefinePrompt("");
      setRefineError(null);
      setAiGenerated(true);

      setCurrentStep(0);
      setAdded(false);
      setView("review");
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (error) {
      setAiError(
        error instanceof Error && !(error instanceof TypeError)
          ? error.message
          : "The AI builder could not be reached. Please try again.",
      );
    } finally {
      setAiLoading(false);
    }
  };

  const refineAiBuild = async () => {
    if (refineLoading || aiLoading) return;
    const modification = refinePrompt.trim();
    if (modification.length < 3 || modification.length > 2_000) {
      setRefineError("Describe the change you want using 3 to 2,000 characters.");
      return;
    }
    if (!aiOriginalPrompt || !orderedSteps.every((step) =>
      hasChosenOptions(step, selections[step.stepNumber]),
    )) {
      setRefineError("Complete every part of your current build before asking AI to refine it.");
      return;
    }

    const currentSelections = orderedSteps.map((step) => {
      const selection = selections[step.stepNumber]!;
      return {
        stepNumber: step.stepNumber,
        productId: selection.product.id,
        axisValues: selection.axisValues,
      };
    });

    setRefineError(null);
    setLoginRequired(false);
    setRefineLoading(true);
    try {
      const response = await fetch("/api/bike-recommendation", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({
          mode: "refine",
          prompt: modification,
          originalPrompt: aiOriginalPrompt,
          budget: aiBudget,
          currentSelections,
          riderFit: aiFitReview
            ? { heightCm: aiFitReview.heightCm, inseamCm: aiFitReview.inseamCm }
            : { heightCm: null, inseamCm: null },
        }),
      });
      let data: unknown;
      try {
        data = await response.json();
      } catch {
        throw new Error("The AI refinement service is unavailable. Your current build has not been changed.");
      }
      if (!response.ok) {
        setLoginRequired(response.status === 401);
        let message = isRecord(data) && typeof data.error === "string"
          ? data.error
          : "The AI could not refine your current build.";
        if (
          response.status === 429 &&
          isRecord(data) &&
          typeof data.retryAfter === "number" &&
          Number.isFinite(data.retryAfter) &&
          data.retryAfter > 0
        ) {
          message += " Try again in " + Math.ceil(data.retryAfter) + " seconds.";
        }
        throw new Error(message);
      }
      if (
        !isRecord(data) ||
        !Array.isArray(data.selections) ||
        data.selections.length !== orderedSteps.length
      ) {
        throw new Error("The AI did not return a complete refined build. Your current build has not been changed.");
      }

      const refined: Record<number, Selection> = {};
      for (const choice of data.selections) {
        if (
          !isRecord(choice) ||
          typeof choice.stepNumber !== "number" ||
          !Number.isInteger(choice.stepNumber) ||
          typeof choice.productId !== "string" ||
          typeof choice.reason !== "string" ||
          !isRecord(choice.axisValues) ||
          Object.values(choice.axisValues).some((value) => typeof value !== "string") ||
          !isAvailableProduct(choice.product) ||
          choice.product.id !== choice.productId ||
          refined[choice.stepNumber]
        ) {
          throw new Error("The AI returned an invalid part selection. Your current build has not been changed.");
        }
        const step = orderedSteps.find((item) => item.stepNumber === choice.stepNumber);
        if (!step) {
          throw new Error("The builder categories changed. Refresh the page before refining your build.");
        }
        refined[choice.stepNumber] = {
          product: choice.product,
          axisValues: choice.axisValues as Record<string, string>,
          reason: choice.reason.trim().slice(0, 500),
        };
      }

      const selectedTotalCents = Object.values(refined).reduce(
        (sum, selection) => sum + Math.round(selection.product.price * 100),
        0,
      );
      if (
        typeof data.totalCents !== "number" ||
        !Number.isSafeInteger(data.totalCents) ||
        data.totalCents !== selectedTotalCents
      ) {
        throw new Error("The refined prices did not match the server total. Your current build has not been changed.");
      }

      if (Object.keys(refined).length !== orderedSteps.length ||
        !orderedSteps.every((step) => Boolean(refined[step.stepNumber]))) {
        throw new Error("The AI did not preserve a complete build. Your current selections have not been changed.");
      }

      const allowedCompatibilityStatuses = ["compatible", "best_match", "unverified"];
      if (
        !allowedCompatibilityStatuses.includes(String(data.compatibilityStatus)) ||
        typeof data.compatibilityNotice !== "string" ||
        !Array.isArray(data.compatibilityChecks)
      ) {
        throw new Error("The updated compatibility review could not be verified. Your current build has not been changed.");
      }
      const compatibilityChecks = data.compatibilityChecks.filter(
        (check: unknown): check is AiCompatibilityReview["checks"][number] =>
          isRecord(check) &&
          typeof check.area === "string" &&
          ["match", "mismatch", "unknown"].includes(String(check.status)) &&
          typeof check.detail === "string",
      );

      setSelections(refined);
      setAiExplanation(typeof data.explanation === "string" ? data.explanation.slice(0, 1_000) : "");
      setAiCompatibility({
        status: data.compatibilityStatus as AiCompatibilityReview["status"],
        notice: data.compatibilityNotice,
        checks: compatibilityChecks,
      });
      setAiBudget(
        typeof data.budget === "number" && Number.isFinite(data.budget) && data.budget > 0
          ? data.budget
          : null,
      );
      setRefineBudgetNotice(
        typeof data.budgetNotice === "string" ? data.budgetNotice.slice(0, 1_000) : null,
      );
      const fitValue = isRecord(data.fitReview) ? data.fitReview : null;
      const nextFitReview: AiFitReview | null =
        fitValue &&
        (fitValue.heightCm === null || (typeof fitValue.heightCm === "number" && Number.isFinite(fitValue.heightCm))) &&
        (fitValue.inseamCm === null || (typeof fitValue.inseamCm === "number" && Number.isFinite(fitValue.inseamCm))) &&
        (fitValue.frameSize === null || typeof fitValue.frameSize === "string") &&
        typeof fitValue.notice === "string"
          ? {
              heightCm: fitValue.heightCm as number | null,
              inseamCm: fitValue.inseamCm as number | null,
              frameSize: fitValue.frameSize as string | null,
              notice: fitValue.notice.slice(0, 500),
            }
          : null;
      setAiFitReview(nextFitReview);
      setAdded(false);
      setRefinePrompt("");
      setRefineError(null);
      setRefineOpen(false);
    } catch (error) {
      setRefineError(
        error instanceof Error && !(error instanceof TypeError)
          ? error.message
          : "The AI could not be reached. Your current build has not been changed.",
      );
    } finally {
      setRefineLoading(false);
    }
  };

  if (stepsError) {
    return (
      <main className={styles.page}>
        <div className={styles.message}>
          <h1 className={styles.title}>Custom Bike Builder</h1>
          <p className={styles.errorText}>{stepsError}</p>
        </div>
      </main>
    );
  }

  if (steps.length === 0) {
    return (
      <main className={styles.page}>
        <div className={styles.message}>
          <h1 className={styles.title}>Custom Bike Builder</h1>
          <p className={styles.errorText}>
            The bike builder isn&apos;t set up yet. Please check back soon.
          </p>
        </div>
      </main>
    );
  }

  // ---- Landing -------------------------------------------------------------
  if (view === "landing") {
    return (
      <main className={styles.page}>
        <div className={styles.column}>
          <h1 className={styles.title}>Custom Bike Builder</h1>
          <p className={styles.lead}>
            A hand-built alloy trail platform tuned in our Tabaco City workshop.
            Pick your fit, finish and parts — we assemble, tune and ship it
            ride-ready.
          </p>

          <div className={styles.hero}>
            <Image
              src="/Customerpageimages/image1forbikecustomize.png"
              alt="Custom-built alloy trail bike"
              fill
              sizes="(max-width: 760px) 100vw, 720px"
              className={styles.heroImg}
              priority
            />
          </div>

          <div className={styles.priceRow}>
            <span className={styles.priceLabel}>Starts at</span>
            <span className={styles.priceValue}>
              {startingPrice === null ? "Unavailable" : formatPeso(startingPrice)}
            </span>
          </div>

          {/* AI builder (optional) */}
          <section className={styles.aiCard} aria-busy={aiLoading}>
            <div className={styles.aiHead}>
              <svg
                className={styles.aiIcon}
                viewBox="0 0 24 24"
                aria-hidden="true"
                focusable="false"
              >
                <path
                  d="M12 2 L13.6 10.4 L22 12 L13.6 13.6 L12 22 L10.4 13.6 L2 12 L10.4 10.4 Z"
                  fill="currentColor"
                />
              </svg>
              <span className={styles.aiTitle}>Let AI build it for you</span>
              
            </div>

            <p className={styles.aiDesc}>
              Describe your riding style, terrain, weather, height, inseam and budget.
              AI will match available parts, check compatibility and use your fit details
              to choose a suitable starting frame size.
            </p>

            <div className={styles.textarea}>
              <textarea
                className={styles.textareaInput}
                placeholder="e.g. Daily commute in rainy weather, 170cm, needs lights and a lock, ₱35,000"
                value={prompt}
                onChange={(event) => setPrompt(event.target.value)}
                aria-label="Describe how and where you ride"
                maxLength={2_000}
                disabled={aiLoading}
              />
            </div>

            <details className={styles.fitDetails}>
              <summary>Advanced customization <span>(optional)</span></summary>
              <p className={styles.fitHelp}>
                Add rider measurements to refine the starting frame-size suggestion, or set a maximum budget for the parts in your build.
              </p>
              <div className={styles.fitGrid}>
                <label className={styles.fitField}>
                  <span className={styles.axisLabel}>Height (cm)</span>
                  <input
                    type="number"
                    inputMode="decimal"
                    min="120"
                    max="220"
                    step="0.1"
                    className={styles.budgetInput}
                    placeholder="e.g. 170"
                    value={heightInput}
                    onChange={(event) => setHeightInput(event.target.value)}
                    disabled={aiLoading}
                  />
                </label>
                <label className={styles.fitField}>
                  <span className={styles.axisLabel}>Inseam (cm)</span>
                  <input
                    type="number"
                    inputMode="decimal"
                    min="40"
                    max="120"
                    step="0.1"
                    className={styles.budgetInput}
                    placeholder="e.g. 79"
                    value={inseamInput}
                    onChange={(event) => setInseamInput(event.target.value)}
                    disabled={aiLoading}
                  />
                </label>
                <label className={styles.budgetField}>
                  <span className={styles.axisLabel}>
                    Maximum parts budget (₱, optional)
                  </span>
                  <input
                    type="number"
                    inputMode="decimal"
                    min="0.01"
                    step="0.01"
                    value={budgetInput}
                    onChange={(event) => setBudgetInput(event.target.value)}
                    className={styles.budgetInput}
                    placeholder="For example, 50000"
                    aria-label="Maximum parts budget (PHP)"
                    disabled={aiLoading}
                  />
                </label>
              </div>
            </details>

            <div className={styles.chips}>
              {AI_SUGGESTIONS.map((suggestion) => (
                <button
                  key={suggestion}
                  type="button"
                  className={styles.chip}
                  onClick={() => setPrompt(suggestion)}
                  disabled={aiLoading}
                >
                  {suggestion}
                </button>
              ))}
            </div>

            <button
              type="button"
              className={styles.buildBtn}
              onClick={requestAiBuild}
              disabled={aiLoading}
            >
              <svg
                className={styles.buildIcon}
                viewBox="0 0 24 24"
                aria-hidden="true"
                focusable="false"
              >
                <path
                  d="M12 2 L13.6 10.4 L22 12 L13.6 13.6 L12 22 L10.4 13.6 L2 12 L10.4 10.4 Z"
                  fill="currentColor"
                />
              </svg>
              {aiLoading ? "Building your recommendation…" : "Build it for me"}
            </button>
            {aiLoading ? (
              <p className={styles.aiDesc} role="status">
                Choosing parts from the available catalogue. This may take a
                moment.
              </p>
            ) : null}
            {aiError ? (
              <p className={styles.errorText} role="alert">
                {aiError}
                {loginRequired ? (
                  <>
                    {" "}
                    <Link href="/login?next=%2Fcustom-bike-builder">
                      Sign in to request a build
                    </Link>
                    .
                  </>
                ) : null}
              </p>
            ) : null}
          </section>

          <h2 className={styles.partsHeading}>Choose the parts yourself</h2>
          <ul className={styles.partsList}>
            {orderedSteps.map((step) => (
              <li className={styles.partItem} key={step.stepNumber}>
                <span className={styles.partBadge} aria-hidden="true">
                  {step.stepNumber}
                </span>
                <div className={styles.partBody}>
                  <p className={styles.partTitle}>{step.name}</p>
                  <p className={styles.partDesc}>{step.description}</p>
                </div>
              </li>
            ))}
          </ul>

          <p className={styles.note}>
            You can go back and change anything before checkout.
          </p>

          <button
            type="button"
            className={styles.startBuilding}
            onClick={startBuilding}
            disabled={aiLoading}
          >
            Start building
            <svg
              className={styles.startArrow}
              viewBox="0 0 24 24"
              aria-hidden="true"
              focusable="false"
            >
              <path
                d="M4 12 H19 M13 6 L19 12 L13 18"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
        </div>
      </main>
    );
  }

  // ---- Builder -------------------------------------------------------------
  if (view === "builder") {
    const step = orderedSteps[currentStep];
    const selection = selections[step.stepNumber];
    const isLast = currentStep === orderedSteps.length - 1;
    const canContinue = hasChosenOptions(step, selection);
    const products =
      selection &&
      !step.products.some((product) => product.id === selection.product.id)
        ? [selection.product, ...step.products]
        : step.products.map((product) =>
            product.id === selection?.product.id ? selection.product : product,
          );

    const chooseProduct = (product: BuilderProduct) => {
      setAdded(false);
      setRefineBudgetNotice(null);
      const first = product.variants?.find((row) => row.available && row.stock > 0);
      if (first) product = { ...product, price: first.price, stock: Math.min(product.catalogueStock ?? product.stock, first.stock) };
      setAiExplanation("");
      setAiCompatibility(null);
      setSelections((prev) => ({
        ...prev,
        [step.stepNumber]: {
          product,
          axisValues: product.variants?.find((v) => v.available && v.stock > 0) ? legacyOptions(product.variants.find((v) => v.available && v.stock > 0)!) : {},
        },
      }));
    };

    const handleNext = () => {
      if (!canContinue) return;
      if (isLast) {
        setView("review");
      } else {
        setCurrentStep((i) => i + 1);
      }
    };

    return (
      <main className={styles.page}>
        <div className={styles.column}>
          {/* Progress */}
          <div className={styles.progressRow}>
            <span className={styles.progressLabel}>
              Step {currentStep + 1} of {orderedSteps.length}
            </span>
            <div className={styles.progressTrack}>
              <div
                className={styles.progressFill}
                style={{
                  width: `${((currentStep + 1) / orderedSteps.length) * 100}%`,
                }}
              />
            </div>
          </div>

          {/* Step heading */}
          <h1 className={styles.stepTitle}>
            {step.stepNumber}. {step.name}
          </h1>
          <p className={styles.stepDesc}>{step.description}</p>
          {step.notice ? (
            <p className={styles.stepNotice}>{step.notice}</p>
          ) : null}

          {/* Product options */}
          <div className={styles.productGrid}>
            {products.map((product) => {
              const active = selection?.product.id === product.id;
              const outOfStock = product.stock <= 0;
              const onSale =
                product.compareAtPrice !== null &&
                product.compareAtPrice > product.price;
              return (
                <button
                  key={product.id}
                  type="button"
                  className={
                    active ? styles.productCardActive : styles.productCard
                  }
                  onClick={() => chooseProduct(product)}
                  aria-pressed={active}
                  disabled={outOfStock}
                >
                  <div className={styles.productImage}>
                    <Image
                      src={product.image ?? PRODUCT_PLACEHOLDER_SRC}
                      alt={product.name}
                      fill
                      sizes="(max-width: 640px) 45vw, 220px"
                      className={styles.productImg}
                    />
                    {onSale ? (
                      <span className={styles.saleBadge}>Sale</span>
                    ) : null}
                  </div>
                  <div className={styles.productBody}>
                    <h3 className={styles.productName}>{product.name}</h3>
                    {product.description ? (
                      <p className={styles.productDesc}>
                        {product.description}
                      </p>
                    ) : null}
                    <p className={styles.productPrice}>
                      {formatPeso(product.price)}
                      {onSale ? (
                        <span className={styles.compareAt}>
                          {formatPeso(product.compareAtPrice ?? 0)}
                        </span>
                      ) : null}
                    </p>
                    <p
                      className={
                        outOfStock ? styles.stockOut : styles.productStock
                      }
                    >
                      {outOfStock
                        ? "Out of stock"
                        : `${product.stock} in stock`}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Axis selectors for the chosen product */}
          {builderAxes(step, selection?.product).length > 0 ? (
            <div className={styles.optionsCard}>
              <h2 className={styles.optionsTitle}>Customize this part</h2>
              <div className={styles.axisGrid}>
                {builderAxes(step, selection?.product).map((axis, axisIndex) => {
                  const current = selection?.axisValues[axis.label] ?? "";
                  return (
                    <label key={axis.label} className={styles.axisField}>
                      <span className={styles.axisLabel}>{axis.label}</span>
                      <select
                        className={styles.axisSelect}
                        value={current}
                        aria-label={step.name + " " + axis.label}
                        disabled={!selection || axis.options.length === 0}
                        onChange={(event) =>
                          changeAxis(
                            step.stepNumber,
                            axis.label,
                            event.target.value,
                          )
                        }
                      >
                        <option value="" disabled>
                          Choose {axis.label.toLowerCase()}
                        </option>
                        {axis.options.map((option) => (
                          <option key={option} value={option} disabled={Boolean(selection?.product.variants?.length) && !selection?.product.variants?.some((row) => row.available && row.stock > 0 && legacyOptions(row)[axis.label] === option && builderAxes(step, selection.product).slice(0, axisIndex).every((a) => legacyOptions(row)[a.label] === selection.axisValues[a.label]))}>
                            {option}
                          </option>
                        ))}
                      </select>
                    </label>
                  );
                })}
              </div>
            </div>
          ) : null}

          {/* Nav */}
          <div className={styles.stepNav}>
            <button
              type="button"
              className={styles.backBtn}
              disabled={currentStep === 0}
              onClick={() => setCurrentStep((i) => i - 1)}
            >
              Previous
            </button>
            <button
              type="button"
              className={styles.nextBtn}
              onClick={handleNext}
              disabled={!canContinue}
            >
              {isLast ? "Review build" : "Next"}
              <svg
                className={styles.nextArrow}
                viewBox="0 0 24 24"
                aria-hidden="true"
                focusable="false"
              >
                <path
                  d="M4 12 H19 M13 6 L19 12 L13 18"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </button>
          </div>
        </div>
      </main>
    );
  }

  // ---- Review --------------------------------------------------------------
  const total = orderedSteps.reduce((sum, step) => {
    const s = selections[step.stepNumber];
    return sum + (s ? s.product.price : 0);
  }, 0);

  const orderedSelections = orderedSteps
    .map((step) => ({
      step,
      selection: selections[step.stepNumber],
    }))
    .filter((entry) => entry.selection);

  const buildComplete = orderedSteps.every((step) =>
    hasChosenOptions(step, selections[step.stepNumber]),
  );

  const getBuildItems = (): AddToCartInput[] => {
    const result: AddToCartInput[] = [];
    for (const entry of orderedSelections) {
      const { step, selection } = entry;
      const axisEntries = Object.entries(selection!.axisValues);
      // The selected options travel on the existing size/color cart fields so
      // they display in the cart and persist onto the order line.
      const sizeText = axisEntries
        .map(([label, value]) => `${label}: ${value}`)
        .join(" · ");
      const colorText =
        axisEntries.find(([label]) =>
          /colour|color|finish/i.test(label),
        )?.[1] ??
        axisEntries[0]?.[1] ??
        "Custom";

      result.push({
        productId: selection!.product.id,
        slug: selection!.product.slug,
        options: selection!.axisValues,
        builderStepNumber: step.stepNumber,
        variantId: builderVariant(selection!.product, selection!.axisValues)
          ?.id,
        name: `${step.name} — ${selection!.product.name}`,
        price: selection!.product.price,
        image: selection!.product.image ?? PRODUCT_PLACEHOLDER_SRC,
        size: sizeText || "Standard",
        color: colorText,
        quantity: 1,
        // Carry the real stock so the cart/order line reflects the product's
        // actual availability from the Admin catalog (0 means "no cap" for
        // legacy behavior, but the real value is used when available).
        stock: selection!.product.stock,
      });
    }
    return result;
  };

  const handleAddToCart = () => {
    if (!buildComplete || added) return;
    for (const item of getBuildItems()) addItem(item);
    setAdded(true);
  };
  const handleBuyNow = () => {
    if (!buildComplete) return;
    try { saveDirectCheckout(getBuildItems()); router.push("/checkout/buy-now"); }
    catch (error) { setCheckoutError(error instanceof Error ? error.message : "Checkout could not be opened."); }
  };

  return (
    <main className={styles.page}>
      <div className={styles.column}>
        <h1 className={styles.title}>
          {aiGenerated ? "Your AI-assisted build" : "Your custom build"}
        </h1>
        <p className={styles.lead}>
          Review every part below. You can go back to any step to make changes
          before buying or adding your build to the cart.
        </p>

        {aiGenerated ? (
          <section className={styles.optionsCard} aria-label="AI recommendation">
            <h2 className={styles.optionsTitle}>Suggested parts for your request</h2>
            {aiExplanation ? <p className={styles.aiDesc}>{aiExplanation}</p> : null}
            <p className={styles.aiDesc}>
              AI interpreted your request and selected available parts and variations. Review them below and change anything you want before buying or adding your build to the cart.
            </p>
          </section>
        ) : null}

        {aiGenerated && refineBudgetNotice ? (
          <p className={styles.budgetNotice} role="status">
            {refineBudgetNotice}
          </p>
        ) : aiGenerated && aiBudget !== null && total > aiBudget ? (
          <p className={styles.budgetNotice} role="status">
            This complete build is {formatPeso(total - aiBudget)} above your {formatPeso(aiBudget)} budget.
            No complete in-stock build could satisfy your request within that amount, so the AI selected
            the closest available build instead of stopping. You can still review and change the parts below.
          </p>
        ) : null}

        {aiGenerated ? (
          <details className={styles.optionsCard + " " + styles.fitCompatibilityPanel}>
            <summary className={styles.fitCompatibilitySummary}>
              <span className={styles.fitCompatibilityHeading}>
                <strong>Advanced details</strong>
                <span>Rider sizing and component checks</span>
              </span>
              <span className={styles.fitCompatibilityMetrics}>
                <span>Height <strong>{aiFitReview?.heightCm !== null && aiFitReview?.heightCm !== undefined ? aiFitReview.heightCm + " cm" : "Not entered"}</strong></span>
                <span>Suggested frame <strong>{aiFitReview?.frameSize || "Not available"}</strong></span>
              </span>
              <span className={styles.fitCompatibilityChevron} aria-hidden="true" />
            </summary>

            <div className={styles.fitCompatibilityContent}>
              <section className={styles.fitCompatibilitySection} aria-label="Rider fit details">
                <h3 className={styles.fitCompatibilitySectionTitle}>Rider fit starting point</h3>
                <div className={styles.fitSummary}>
                  <span>Height: <strong>{aiFitReview?.heightCm !== null && aiFitReview?.heightCm !== undefined ? aiFitReview.heightCm + " cm" : "Not provided"}</strong></span>
                  <span>Inseam: <strong>{aiFitReview?.inseamCm !== null && aiFitReview?.inseamCm !== undefined ? aiFitReview.inseamCm + " cm" : "Not provided"}</strong></span>
                  <span>Suggested frame size: <strong>{aiFitReview?.frameSize || "Not available"}</strong></span>
                </div>
                <p className={styles.aiDesc}>
                  {aiFitReview?.notice || "No rider measurements were entered. The selected frame is a catalogue-based starting point and should be confirmed with LNR before assembly."}
                </p>
              </section>

              <section className={styles.fitCompatibilitySection} aria-label="Parts compatibility details">
                <h3 className={styles.fitCompatibilitySectionTitle}>Parts compatibility</h3>
                {aiCompatibility ? (
                  <>
                    <p className={styles.compatibilityStatus}>
                      {aiCompatibility.status === "compatible"
                        ? "Catalogue checks: compatible"
                        : aiCompatibility.status === "best_match"
                          ? "Catalogue checks: closest available match"
                          : "Catalogue checks: some connections unverified"}
                    </p>
                    <p className={styles.aiDesc}>{aiCompatibility.notice}</p>
                    <details className={styles.compatibilityDetails}>
                      <summary>View {aiCompatibility.checks.length} compatibility checks</summary>
                      <ul className={styles.compatibilityChecks}>
                        {aiCompatibility.checks.map((check, index) => (
                          <li className={styles.compatibilityCheck} key={check.area + "-" + index}>
                            <span className={styles.compatibilityArea}>{check.area}</span>
                            <span className={styles.compatibilityDetail}>{check.detail}</span>
                            <span className={styles.compatibilityStatus}>
                              {check.status === "match"
                                ? "Match"
                                : check.status === "mismatch"
                                  ? "Conflict"
                                  : "Not verified"}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </details>
                  </>
                ) : (
                  <p className={styles.aiDesc}>Compatibility information is unavailable for this build.</p>
                )}
              </section>
            </div>
          </details>
        ) : null}

        <div className={styles.reviewUtilityActions}>
          <button
            type="button"
            className={styles.editBtn}
            onClick={() => {
              setAdded(false);
              setCurrentStep(0);
              setView("builder");
            }}
          >
            Edit parts
          </button>
          {aiGenerated ? (
            <button
              type="button"
              className={styles.refineToggleBtn}
              onClick={() => setRefineOpen((open) => !open)}
              aria-expanded={refineOpen}
              aria-controls="ai-build-refinement-panel"
              disabled={refineLoading}
            >
              {refineOpen ? "Close refinement" : "Refine your build"}
            </button>
          ) : null}
        </div>

        {aiGenerated && refineOpen ? (
          <section
            id="ai-build-refinement-panel"
            className={`${styles.optionsCard} ${styles.refineCard}`}
            aria-label="Refine your AI-generated build"
            aria-busy={refineLoading}
          >
            <div className={styles.refinePanelHeader}>
              <h2 className={styles.optionsTitle}>Refine your build with AI</h2>
              <button
                type="button"
                className={styles.refineCloseBtn}
                onClick={() => setRefineOpen(false)}
                disabled={refineLoading}
              >
                Close
              </button>
            </div>
            <p className={styles.aiDesc}>
              Describe what you want to change. AI will keep the other selected parts unless a connected component needs an adjustment for compatibility.
            </p>
            <div className={styles.textarea}>
              <textarea
                className={styles.textareaInput}
                placeholder="e.g. Replace the handlebar with a wider riser bar, but keep the rest of the build."
                value={refinePrompt}
                onChange={(event) => setRefinePrompt(event.target.value)}
                aria-label="Describe how to refine your current bike build"
                maxLength={2_000}
                disabled={refineLoading}
              />
            </div>
            <div className={styles.refineActions}>
              <button
                type="button"
                className={styles.refineBtn}
                onClick={refineAiBuild}
                disabled={refineLoading || !buildComplete || refinePrompt.trim().length < 3}
              >
                <svg
                  className={styles.buildIcon}
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                  focusable="false"
                >
                  <path
                    d="M12 2 L13.6 10.4 L22 12 L13.6 13.6 L12 22 L10.4 13.6 L2 12 L10.4 10.4 Z"
                    fill="currentColor"
                  />
                </svg>
                {refineLoading ? "Updating your build…" : "Update my build"}
              </button>
            </div>
            {refineLoading ? (
              <p className={styles.aiDesc} role="status">
                Checking replacement parts, current stock, rider fit, and compatibility. Your existing build remains unchanged until the updated build is verified.
              </p>
            ) : null}
            {refineError ? (
              <p className={styles.errorText} role="alert">
                {refineError}
                {loginRequired ? (
                  <>
                    {" "}
                    <Link href="/login?next=%2Fcustom-bike-builder">Sign in to refine your build</Link>.
                  </>
                ) : null}
              </p>
            ) : null}
          </section>
        ) : null}

        <ul className={styles.reviewList}>
          {orderedSelections.map(({ step, selection }) => {
            const axisText = Object.entries(selection!.axisValues)
              .map(([label, value]) => `${label}: ${value}`)
              .join(" · ");
            return (
              <li className={styles.reviewItem} key={step.stepNumber}>
                <span className={styles.reviewBadge} aria-hidden="true">
                  {step.stepNumber}
                </span>
                <div className={styles.reviewBody}>
                  <button
                    type="button"
                    className={styles.changePart}
                    onClick={() => {
                      setAdded(false);
                      if (aiGenerated) {
                        openPartEditor(step.stepNumber);
                      } else {
                        setCurrentStep(orderedSteps.findIndex((item) => item.stepNumber === step.stepNumber));
                        setView("builder");
                      }
                    }}
                    aria-expanded={aiGenerated ? editingStepNumber === step.stepNumber : undefined}
                    aria-controls={aiGenerated ? "ai-part-editor-" + step.stepNumber : undefined}
                  >
                    Change part
                  </button>
                  <div className={styles.reviewProductRow}>
                    <div className={styles.reviewThumb}>
                      <Image
                        src={selection!.product.image ?? PRODUCT_PLACEHOLDER_SRC}
                        alt={selection!.product.name}
                        fill
                        sizes="80px"
                        className={styles.reviewThumbImg}
                      />
                    </div>
                    <div className={styles.reviewProductDetails}>
                      <p className={styles.reviewName}>
                        {step.name}
                        <span className={styles.reviewProduct}>
                          {selection!.product.name}
                        </span>
                      </p>
                      {axisText ? (
                        <p className={styles.reviewAxes}>{axisText}</p>
                      ) : null}
                      {selection!.reason ? (
                        <p className={styles.reviewReason}>{selection!.reason}</p>
                      ) : null}
                    </div>
                  </div>
                  {builderAxes(step, selection?.product).some(
                    (axis) => axis.options.length > 0,
                  ) ? (
                    <div className={styles.reviewOptions}>
                      {builderAxes(step, selection?.product)
                        .filter((axis) => axis.options.length > 0)
                        .map((axis, axisIndex) => (
                          <label
                            key={axis.label}
                            className={styles.reviewOption}
                          >
                            <span className={styles.axisLabel}>
                              {axis.label}
                            </span>
                            <select
                              className={styles.axisSelect}
                              value={selection!.axisValues[axis.label] ?? ""}
                              aria-label={step.name + " " + axis.label}
                              onChange={(event) =>
                                changeAxis(
                                  step.stepNumber,
                                  axis.label,
                                  event.target.value,
                                )
                              }
                            >
                              <option value="" disabled>
                                Choose {axis.label.toLowerCase()}
                              </option>
                              {axis.options.map((option) => (
                                <option
                                  key={option}
                                  value={option}
                                  disabled={Boolean(selection?.product.variants?.length) && !selection?.product.variants?.some(
                                    (row) =>
                                      row.available &&
                                      row.stock > 0 &&
                                      legacyOptions(row)[axis.label] === option &&
                                      builderAxes(step, selection.product)
                                        .slice(0, axisIndex)
                                        .every((a) => legacyOptions(row)[a.label] === selection.axisValues[a.label]),
                                  )}
                                >
                                  {option}
                                </option>
                              ))}
                            </select>
                          </label>
                        ))}
                    </div>
                  ) : null}
                  {aiGenerated && editingStepNumber === step.stepNumber ? (
                    <section
                      id={"ai-part-editor-" + step.stepNumber}
                      className={styles.partEditorPanel}
                      aria-label={"Change " + step.name}
                      aria-busy={partEditLoading}
                    >
                      <div className={styles.partEditorHeader}>
                        <div>
                          <h3 className={styles.partEditorTitle}>Choose a replacement {step.name.toLowerCase()}</h3>
                          <p className={styles.partEditorHint}>Only this category is being changed. Connected parts may be adjusted if compatibility requires it.</p>
                        </div>
                        <button
                          type="button"
                          className={styles.partEditorClose}
                          onClick={() => {
                            setEditingStepNumber(null);
                            setEditingSelection(null);
                            setPartEditError(null);
                          }}
                          disabled={partEditLoading}
                        >
                          Close
                        </button>
                      </div>

                      <div className={styles.partEditorGrid}>
                        {[
                          ...step.products.filter((product) => product.stock > 0),
                          ...(step.products.some((product) => product.id === selection!.product.id)
                            ? []
                            : [selection!.product]),
                        ].map((product) => {
                          const active = editingSelection?.product.id === product.id;
                          const outOfStock = product.stock <= 0;
                          const onSale = product.compareAtPrice !== null && product.compareAtPrice > product.price;
                          return (
                            <button
                              key={product.id}
                              type="button"
                              className={active ? styles.partEditorProductActive : styles.partEditorProduct}
                              onClick={() => choosePartReplacement(step.stepNumber, product)}
                              aria-pressed={active}
                              disabled={outOfStock || partEditLoading}
                            >
                              <span className={styles.partEditorImage}>
                                <Image
                                  src={product.image ?? PRODUCT_PLACEHOLDER_SRC}
                                  alt={product.name}
                                  fill
                                  sizes="(max-width: 560px) 42vw, 150px"
                                />
                              </span>
                              <span className={styles.partEditorProductName}>{product.name}</span>
                              <span className={styles.partEditorProductPrice}>{formatPeso(product.price)}</span>
                              {onSale ? <span className={styles.partEditorCompare}>{formatPeso(product.compareAtPrice ?? 0)}</span> : null}
                              <span className={styles.partEditorStock}>{outOfStock ? "Out of stock" : product.stock + " in stock"}</span>
                            </button>
                          );
                        })}
                      </div>

                      {editingSelection && builderAxes(step, editingSelection.product).some((axis) => axis.options.length > 0) ? (
                        <div className={styles.partEditorOptions}>
                          <h4 className={styles.partEditorOptionsTitle}>Select available options</h4>
                          <div className={styles.partEditorAxes}>
                            {builderAxes(step, editingSelection.product)
                              .filter((axis) => axis.options.length > 0)
                              .map((axis, axisIndex) => (
                                <label key={axis.label} className={styles.partEditorAxis}>
                                  <span className={styles.axisLabel}>{axis.label}</span>
                                  <select
                                    className={styles.axisSelect}
                                    value={editingSelection.axisValues[axis.label] ?? ""}
                                    aria-label={step.name + " " + axis.label}
                                    disabled={partEditLoading}
                                    onChange={(event) => changePartReplacementAxis(step.stepNumber, axis.label, event.target.value)}
                                  >
                                    <option value="" disabled>Choose {axis.label.toLowerCase()}</option>
                                    {axis.options.map((option) => (
                                      <option
                                        key={option}
                                        value={option}
                                        disabled={Boolean(editingSelection.product.variants?.length) && !editingSelection.product.variants?.some(
                                          (row) =>
                                            row.available &&
                                            row.stock > 0 &&
                                            legacyOptions(row)[axis.label] === option &&
                                            builderAxes(step, editingSelection.product)
                                              .filter((item) => item.options.length > 0)
                                              .slice(0, axisIndex)
                                              .every((previousAxis) => legacyOptions(row)[previousAxis.label] === editingSelection.axisValues[previousAxis.label]),
                                        )}
                                      >
                                        {option}
                                      </option>
                                    ))}
                                  </select>
                                </label>
                              ))}
                          </div>
                        </div>
                      ) : null}

                      {partEditError ? (
                        <p className={styles.partEditorError} role="alert">
                          {partEditError}
                          {loginRequired ? <>{" "}<Link href="/login?next=%2Fcustom-bike-builder">Sign in again</Link>.</> : null}
                        </p>
                      ) : null}
                      <div className={styles.partEditorActions}>
                        <button
                          type="button"
                          className={styles.partEditorCancel}
                          onClick={() => {
                            setEditingStepNumber(null);
                            setEditingSelection(null);
                            setPartEditError(null);
                          }}
                          disabled={partEditLoading}
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          className={styles.partEditorApply}
                          onClick={() => applyPartReplacement(step.stepNumber)}
                          disabled={partEditLoading || !editingSelection || !hasChosenOptions(step, editingSelection)}
                        >
                          {partEditLoading ? "Checking compatibility…" : "Apply replacement"}
                        </button>
                      </div>
                    </section>
                  ) : null}
                </div>
                <p className={styles.reviewPrice}>
                  {formatPeso(selection!.product.price)}
                </p>
              </li>
            );
          })}
        </ul>

        <div className={styles.totalRow}>
          <span className={styles.totalLabel}>Build total</span>
          <span className={styles.totalValue}>{formatPeso(total)}</span>
        </div>

        <p className={styles.note}>
          {aiGenerated
            ? "AI suggested the starting parts. Your edits are included in the total. Shipping is calculated at checkout."
            : "Shipping is calculated at checkout. You can change any part below before adding to cart."}
        </p>
        {!buildComplete ? (
          <p className={styles.note} role="status">
            Choose the sizes, colours, and other available options above to
            complete your build.
          </p>
        ) : null}

        <div className={styles.reviewActions}>
          <button
            type="button"
            className={styles.backBtn}
            onClick={() => {
              if (aiGenerated) {
                setAiError(null);
                setView("landing");
              } else {
                setCurrentStep(orderedSteps.length - 1);
                setView("builder");
              }
            }}
          >
            {aiGenerated ? "Change request" : "Back"}
          </button>
          <div className={styles.purchaseActions}>
            <button type="button" className={styles.cartSquare} onClick={handleAddToCart} disabled={added || !buildComplete} aria-label={added ? "Build added to cart" : "Add build to cart"} title={added ? "Added to cart" : "Add to cart"}>
              {added ? <span aria-hidden="true">✓</span> : <svg viewBox="0 0 24 24" width="25" height="25" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M2 3h3l3 12h11l2-8H7"/><circle cx="10" cy="20" r="1"/><circle cx="18" cy="20" r="1"/><path d="M15 2v6m-3-3h6"/></svg>}
            </button>
            <button type="button" className={styles.addToCart} onClick={handleBuyNow} disabled={!buildComplete}>Buy Now</button>
          </div>
        </div>
        {checkoutError ? <p role="alert">{checkoutError}</p> : null}
      </div>
    </main>
  );
}
