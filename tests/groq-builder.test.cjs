const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
function compile(path, imports = {}, fetchMock) {
  const module = { exports: {} };
  const js = ts.transpileModule(fs.readFileSync(path, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  vm.runInNewContext(js, { module, exports: module.exports,
    require: id => { if (id in imports) return imports[id]; throw Error(id); },
    Buffer, fetch: fetchMock, AbortController, AbortSignal, setTimeout, clearTimeout, Date, Map, Set, URL,
    process: { env: { GROQ_API_KEY: 'test-only' } }, console: { error() {} }
  }, { filename: path });
  return module.exports;
}
const deadline = compile('lib/ai-request-deadline.ts');
const productOptions = compile('lib/product-options.ts');
const builderOptions = compile('lib/builder-options.ts', {
  '@/lib/product-options': productOptions
});
const bikeIntent = compile('lib/bike-intent.ts');
const bikeCompatibility = compile('lib/bike-compatibility.ts', {
  '@/lib/product-options': productOptions,
  '@/lib/builder-options': builderOptions,
  '@/lib/bike-intent': bikeIntent
});
function route({ user = async () => ({ id: 'test' }), catalogue, generate } = {}) {
  let calls = 0;
  const steps = [{ stepNumber: 1, name: 'Frame', axes: [], products: [{ id: 'frame', name: 'Frame', stock: 1, price: 500, variants: [] }] }];
  return compile('app/api/bike-recommendation/route.ts', {
    '@/lib/ai-catalogue': compile('lib/ai-catalogue.ts'),
    '@/lib/product-options': productOptions,
    '@/lib/builder-options': builderOptions,
    '@/lib/bike-compatibility': bikeCompatibility,
    '@/lib/bike-intent': bikeIntent,
    '@/lib/ai-request-deadline': { ...deadline,
      withAiDeadline: work => deadline.withAiDeadline(work, 100) },
    'next/server': { NextResponse: { json: (body, options) => ({ body, ...options }) } },
    '@/lib/supabase/server': { getUser: user },
    '@/lib/data/customer/bike-builder': { getBikeBuilderSteps: async () => ({ data: catalogue ? catalogue(++calls) : steps }) },
  }, async (url, options) => {
    assert.equal(url, 'https://api.groq.com/openai/v1/chat/completions');
    assert.equal(options.headers.Authorization, 'Bearer test-only');
    if (generate) return generate(JSON.parse(options.body), options);
    return { ok: true, json: async () => ({ choices: [{ message: { content: JSON.stringify({ status: 'ok', explanation: 'Suitable', intent: { ridingStyle: 'road', priorities: ['performance'], selectionMode: 'balanced', pricePreference: 'none' }, selections: [{ stepNumber: 1, productId: 'frame', reason: 'Fits request', variantOptions: [] }] }) } }] }) };
  });
}
function request(prompt = 'Road bicycle', budget = 1000) {
  return new Request('https://example.test/api/bike-recommendation', {
    method: 'POST',
    body: JSON.stringify({ prompt, budget })
  });
}
test('deadline aborts hung work and returns a typed error', async () => {
  let signal;
  await assert.rejects(deadline.withAiDeadline(s => { signal = s; return new Promise(() => {}); }, 15), { name: 'AiDeadlineError' });
  assert.equal(signal.aborted, true);
});
test('successful work returns before deadline', async () => {
  assert.equal(await deadline.withAiDeadline(async () => 42, 20), 42);
});
test('hung authentication returns structured timeout', async () => {
  const result = await route({ user: () => new Promise(() => {}) }).POST(request());
  assert.equal(result.status, 504); assert.equal(result.body.code, 'AI_TIMEOUT');
});
test('Groq request uses strict schema and database prices', async () => {
  const result = await route({ generate: async (params, options) => {
    assert.equal(params.model, 'openai/gpt-oss-20b');
    assert.equal(params.response_format.json_schema.strict, true);
    assert.ok(params.response_format.json_schema.schema.required.includes('intent'));
    const strictSchema = JSON.stringify(params.response_format.json_schema.schema);
    assert.ok(!strictSchema.includes('"maxItems"'), 'Strict Groq schema must not contain unsupported maxItems constraints');
    assert.ok(strictSchema.includes('"additionalProperties":false'));
    assert.equal(params.reasoning_effort, 'low');
    assert.ok(options.signal instanceof AbortSignal);
    assert.equal(JSON.parse(params.messages[1].content).catalogue[0].products[0].id, 'frame');
    return { ok: true, json: async () => ({ choices: [{ message: { content: JSON.stringify({ status: 'ok', explanation: 'Suitable', intent: { ridingStyle: 'road', priorities: ['performance'], selectionMode: 'balanced', pricePreference: 'none' }, selections: [{ stepNumber: 1, productId: 'frame', reason: 'Fits request', variantOptions: [] }] }) } }] }) };
  } }).POST(request());
  assert.equal(result.status, 200);
  assert.equal(result.body.total, 500);
  assert.equal(result.body.totalCents, 50000);
  assert.notEqual(result.body.explanation, 'Suitable');
});
test('Groq timeout returns structured timeout', async () => {
  const result = await route({ generate: async () => { const error = new Error(); error.name = 'TimeoutError'; throw error; } }).POST(request());
  assert.equal(result.status, 504); assert.equal(result.body.code, 'AI_TIMEOUT');
});
for (const [upstream, expected, code] of [[401, 503, 'AI_CREDENTIALS_INVALID'], [429, 429, undefined], [400, 503, 'AI_MODEL_OR_REQUEST_INVALID']]) {
  test(`Groq ${upstream} returns safe error without retries`, async () => {
    let calls = 0;
    const result = await route({ generate: async () => { calls++; return { ok: false, status: upstream }; } }).POST(request());
    assert.equal(result.status, expected); assert.equal(calls, 1);
    if (code) assert.equal(result.body.code, code);
    assert.ok(!JSON.stringify(result).includes('test-only'));
  });
}
test('malformed provider content is rejected', async () => {
  const result = await route({ generate: async () => ({ ok: true, json: async () => ({ choices: [{ message: { content: 'bad JSON' } }] }) }) }).POST(request());
  assert.equal(result.status, 502);
});
test('authentication is still required', async () => {
  assert.equal((await route({ user: async () => null }).POST(request())).status, 401);
});
test('stock disappearing during generation is rejected', async () => {
  const result = await route({ catalogue: count => [{ stepNumber: 1, name: 'Frame', axes: [], products: [{ id: 'frame', name: 'Frame', stock: count === 1 ? 1 : 0, price: 500, variants: [] }] }] }).POST(request());
  assert.equal(result.status, 502);
});

test('oversized upstream request returns a useful size error', async () => {
  const result = await route({ generate: async () => ({ ok: false, status: 413 }) }).POST(request());
  assert.equal(result.status, 503); assert.equal(result.body.code, 'AI_REQUEST_TOO_LARGE');
});
test('large catalogue stays bounded with every step and cheapest options retained', () => {
  const { compactAiCatalogue } = compile('lib/ai-catalogue.ts');
  const steps = Array.from({ length: 18 }, (_, i) => ({ stepNumber: i + 1, name: `Category ${i}`, products: Array.from({ length: 100 }, (_, j) => ({ id: `product-${i}-${j}`, name: `Road part ${j}`, price: j + 10, stock: 1, specs: { material: 'alloy '.repeat(400) }, description: 'text '.repeat(1000), variants: Array.from({ length: 30 }, (_, k) => ({ available: true, stock: 1, price: j + 10, options: { Size: 'Medium', Color: 'Black', Finish: 'Matte' } })) })) }));
  const before = JSON.stringify(steps);
  const catalogue = compactAiCatalogue(steps, 'Road riding');
  assert.equal(catalogue.length, 18);
  assert.ok(Buffer.byteLength(JSON.stringify(catalogue), 'utf8') <= 8000);
  assert.equal(JSON.stringify(steps), before);
  for (let i = 0; i < 18; i++) {
    assert.ok(catalogue[i].products.some(p => p.id === `product-${i}-0`));
    for (const p of catalogue[i].products) assert.ok(steps[i].products.some(original => original.id === p.id));
  }
});
test('impossibly small payload budget declines instead of omitting steps', () => {
  const { compactAiCatalogue } = compile('lib/ai-catalogue.ts');
  assert.equal(compactAiCatalogue([{ stepNumber: 1, name: 'Frame', axes: [], products: [{ id: 'x', name: 'Frame', price: 10, variants: [] }] }], 'road', 1), null);
});


test('surprise me overrides a model attempt to force a cheapest build', async () => {
  const result = await route({
    generate: async () => ({
      ok: true,
      json: async () => ({
        choices: [{
          message: {
            content: JSON.stringify({
              status: 'ok',
              explanation: 'This is the cheapest set of parts.',
              intent: {
                ridingStyle: 'unspecified',
                priorities: ['value'],
                selectionMode: 'economy',
                pricePreference: 'lowest_cost'
              },
              selections: [{
                stepNumber: 1,
                productId: 'frame',
                reason: 'Available catalogue option',
                variantOptions: []
              }]
            })
          }
        }]
      })
    })
  }).POST(request('Surprise me', 900000));
  assert.equal(result.status, 200);
  assert.equal(result.body.intent.ridingStyle, 'all_round');
  assert.equal(result.body.intent.selectionMode, 'balanced');
  assert.equal(result.body.intent.pricePreference, 'none');
  assert.match(result.body.explanation, /balanced selection approach/i);
  assert.equal(result.body.totalCents, 50000);
});


test('a budget written in the prompt is treated as preferred maximum when a build fits', async () => {
  const result = await route().POST(request('Road bicycle build under PHP 75,000', null));
  assert.equal(result.status, 200);
  assert.equal(result.body.budget, 75000);
  assert.equal(result.body.total, 500);
  assert.equal(result.body.budgetExceeded, false);
  assert.equal(result.body.budgetOverageCents, 0);
});

test('an insufficient budget still returns a complete closest available build', async () => {
  const result = await route().POST(request('Road bicycle build for commuting, budget PHP 100', 100));
  assert.equal(result.status, 200);
  assert.equal(result.body.selections.length, 1);
  assert.equal(result.body.total, 500);
  assert.equal(result.body.budget, 100);
  assert.equal(result.body.budgetExceeded, true);
  assert.equal(result.body.budgetOverageCents, 40000);
});


test('an underfunded request automatically selects the lowest-priced complete build', async () => {
  const catalogue = [{
    stepNumber: 1, name: 'Frame', axes: [],
    products: [
      { id: 'frame', name: 'Road frame premium', stock: 1, price: 900, variants: [], specs: ['Road frame'] },
      { id: 'frame-cheap', name: 'Road frame alloy', stock: 1, price: 350, variants: [], specs: ['Road frame'] },
      { id: 'frame-mid', name: 'Road frame sport', stock: 1, price: 600, variants: [], specs: ['Road frame'] },
    ],
  }];
  const result = await route({ catalogue: () => catalogue }).POST(request('Road bicycle build for commuting', 100));
  assert.equal(result.status, 200);
  assert.equal(result.body.selections[0].productId, 'frame-cheap');
  assert.equal(result.body.total, 350);
  assert.equal(result.body.budgetExceeded, true);
  assert.match(result.body.explanation, /lowest-priced complete build/i);
});

test('lowest-price fallback still chooses compatibility before price', () => {
  const steps = [
    {
      stepNumber: 1, name: 'Frameset', axes: [],
      products: [{
        id: 'frame-29', name: '29 inch frame 12 x 148', stock: 1, price: 100,
        variants: [], specs: ['Wheel size: 29 inch', 'Rear axle: 12 x 148'],
      }],
    },
    {
      stepNumber: 7, name: 'Wheelset', axes: [],
      products: [
        { id: 'wheel-cheap', name: '27.5 inch wheelset 12 x 142', stock: 1, price: 50, variants: [], specs: ['Wheel size: 27.5 inch', 'Axle: 12 x 142'] },
        { id: 'wheel-compatible', name: '29 inch wheelset 12 x 148', stock: 1, price: 200, variants: [], specs: ['Wheel size: 29 inch', 'Axle: 12 x 148'] },
      ],
    },
  ];
  const preferred = new Map([
    [1, { productId: 'frame-29', variantOptions: {}, reason: 'Road fit' }],
    [7, { productId: 'wheel-cheap', variantOptions: {}, reason: 'Low price' }],
  ]);
  const result = bikeCompatibility.resolveCompatibleBikeBuild(
    steps, preferred, '29 inch road bicycle', null, 'cheapest', bikeIntent.inferBikeIntent('29 inch road bicycle')
  );
  assert.ok(result);
  assert.equal(result.selections.find(item => item.stepNumber === 7).productId, 'wheel-compatible');
  assert.equal(result.totalCents, 30000);
  assert.equal(result.compatibility.conflicts, 0);
});

test('budget fallback runs when the only in-budget complete build has known compatibility conflicts', async () => {
  const catalogue = [
    {
      stepNumber: 1, name: 'Frameset', axes: [],
      products: [{
        id: 'frame-29', name: '29 inch frame 12 x 148', stock: 1, price: 100,
        variants: [], specs: ['Wheel size: 29 inch', 'Rear axle: 12 x 148'],
      }],
    },
    {
      stepNumber: 7, name: 'Wheelset', axes: [],
      products: [
        { id: 'wheel-cheap', name: '27.5 inch wheelset 12 x 142', stock: 1, price: 50, variants: [], specs: ['Wheel size: 27.5 inch', 'Axle: 12 x 142'] },
        { id: 'wheel-compatible', name: '29 inch wheelset 12 x 148', stock: 1, price: 200, variants: [], specs: ['Wheel size: 29 inch', 'Axle: 12 x 148'] },
      ],
    },
  ];
  const recommendation = {
    status: 'ok', explanation: 'Road build',
    intent: { ridingStyle: 'road', priorities: [], selectionMode: 'balanced', pricePreference: 'none' },
    selections: [
      { stepNumber: 1, productId: 'frame-29', reason: 'Road frame', variantOptions: [] },
      { stepNumber: 7, productId: 'wheel-cheap', reason: 'Cheap wheelset', variantOptions: [] },
    ],
  };
  const result = await route({
    catalogue: () => catalogue,
    generate: async () => ({
      ok: true,
      json: async () => ({ choices: [{ message: { content: JSON.stringify(recommendation) } }] }),
    }),
  }).POST(request('29 inch road bicycle', 200));
  assert.equal(result.status, 200);
  assert.equal(result.body.selections.find(item => item.stepNumber === 7).productId, 'wheel-compatible');
  assert.equal(result.body.total, 300);
  assert.equal(result.body.budgetExceeded, true);
  assert.equal(result.body.compatibilityStatus, 'compatible');
  assert.match(result.body.explanation, /lowest-priced complete build/i);
});

function refinementRequest({ prompt = 'Replace the handlebar with a wider option', currentSelections = [{ stepNumber: 1, productId: 'frame', axisValues: {} }] } = {}) {
  return new Request('https://example.test/api/bike-recommendation', {
    method: 'POST',
    body: JSON.stringify({
      mode: 'refine',
      prompt,
      originalPrompt: 'Build a comfortable road bike for a 5 foot 8 rider',
      budget: 1000,
      currentSelections
    })
  });
}

test('refinement only accepts a complete current build and returns a server-validated selection', async () => {
  const result = await route({
    generate: async (params) => {
      assert.equal(params.response_format.json_schema.name, 'bike_build_refinement');
      assert.equal(params.response_format.json_schema.strict, true);
      const payload = JSON.parse(params.messages[1].content);
      assert.equal(payload.originalRiderRequest, 'Build a comfortable road bike for a 5 foot 8 rider');
      assert.equal(payload.currentBuild[0].product, 'Frame');
      assert.match(params.messages[0].content, /Do not create a new build from scratch/);
      return {
        ok: true,
        json: async () => ({
          choices: [{
            message: {
              content: JSON.stringify({
                status: 'ok',
                explanation: 'Use a wider part.',
                selections: [{ stepNumber: 1, productId: 'frame', reason: 'Matches request', variantOptions: [] }]
              })
            }
          }]
        })
      };
    }
  }).POST(refinementRequest());
  assert.equal(result.status, 200);
  assert.equal(result.body.selections.length, 1);
  assert.equal(result.body.selections[0].productId, 'frame');
  assert.equal(result.body.total, 500);
});

test('refinement refuses stale or unavailable existing parts before calling the AI', async () => {
  let calls = 0;
  const result = await route({
    generate: async () => {
      calls++;
      throw new Error('AI should not be called for a stale build');
    }
  }).POST(refinementRequest({
    currentSelections: [{ stepNumber: 1, productId: 'removed-frame', axisValues: {} }]
  }));
  assert.equal(result.status, 409);
  assert.equal(calls, 0);
  assert.equal(result.body.code, 'CURRENT_BUILD_STALE');
});

test('the customer can refine immediately after the first AI build completes', async () => {
  const handler = route({
    generate: async (params) => {
      const schemaName = params.response_format.json_schema.name;
      const isRefinement = schemaName === 'bike_build_refinement';
      const content = isRefinement
        ? {
            status: 'ok',
            explanation: 'Updated the requested part.',
            selections: [{ stepNumber: 1, productId: 'frame', reason: 'Refined selection', variantOptions: [] }]
          }
        : {
            status: 'ok',
            explanation: 'Initial suggestion.',
            intent: { ridingStyle: 'road', priorities: [], selectionMode: 'balanced', pricePreference: 'none' },
            selections: [{ stepNumber: 1, productId: 'frame', reason: 'Initial selection', variantOptions: [] }]
          };
      return { ok: true, json: async () => ({ choices: [{ message: { content: JSON.stringify(content) } }] }) };
    }
  });
  const initial = await handler.POST(request());
  assert.equal(initial.status, 200);
  const refined = await handler.POST(refinementRequest());
  assert.equal(refined.status, 200);
  assert.equal(refined.body.selections.length, 1);
});
