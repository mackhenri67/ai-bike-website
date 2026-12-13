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
function route({ user = async () => ({ id: 'test' }), catalogue, accessories, generate } = {}) {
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
    '@/lib/data/customer/bike-builder': {
      getBikeBuilderSteps: async () => ({ data: catalogue ? catalogue(++calls) : steps })
    },
  }, async (url, options) => {
    assert.equal(url, 'https://api.groq.com/openai/v1/chat/completions');
    assert.equal(options.headers.Authorization, 'Bearer test-only');
    if (generate) return generate(JSON.parse(options.body), options);
    return { ok: true, json: async () => ({ choices: [{ message: { content: JSON.stringify({ selections: [{ stepNumber: 1, productId: 'frame', variantId: '' }] }) } }] }) };
  });
}
function request(prompt = 'Road bicycle', budget = 1000, riderFit = undefined) {
  return new Request('https://example.test/api/bike-recommendation', {
    method: 'POST',
    body: JSON.stringify({ prompt, budget, ...(riderFit ? { riderFit } : {}) })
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
    assert.deepEqual(Array.from(params.response_format.json_schema.schema.required), ['selections']);
    assert.deepEqual(Array.from(Object.keys(params.response_format.json_schema.schema.properties)), ['selections']);
    const strictSchema = JSON.stringify(params.response_format.json_schema.schema);
    assert.ok(!strictSchema.includes('"maxItems"'), 'Strict Groq schema must not contain unsupported maxItems constraints');
    assert.ok(strictSchema.includes('"additionalProperties":false'));
    assert.equal(params.reasoning_effort, 'low');
    assert.ok(params.max_completion_tokens >= 1_600, 'Leave enough room for all category selections');
    assert.ok(strictSchema.includes('variantId'), 'The model should choose a listed variation ID when available');
    assert.ok(options.signal instanceof AbortSignal);
    assert.equal(JSON.parse(params.messages[1].content).catalogue[0].products[0].id, 'frame');
    return { ok: true, json: async () => ({ choices: [{ message: { content: JSON.stringify({ selections: [{ stepNumber: 1, productId: 'frame', variantId: '' }] }) } }] }) };
  } }).POST(request());
  assert.equal(result.status, 200);
  assert.equal(result.body.total, 500);
  assert.equal(result.body.totalCents, 50000);
  assert.equal(result.body.recommendationSource, 'ai');
  assert.notEqual(result.body.explanation, 'Suitable');
});
test('road-bike-only prompt is not interpreted as mountain biking or comfort', () => {
  const intent = bikeIntent.inferBikeIntent('Build a road bike');
  assert.equal(intent.ridingStyle, 'road');
  assert.deepEqual(Array.from(intent.priorities), []);
  assert.equal(intent.selectionMode, 'balanced');
});

test('explicit road-bike wording is not overridden by commute or distance wording', () => {
  assert.equal(bikeIntent.inferBikeIntent('Build a road bicycle for daily commuting').ridingStyle, 'road');
  assert.equal(bikeIntent.inferBikeIntent('Road riding and long distances').ridingStyle, 'road');
});

test('the three preset prompts preserve their own riding intent', () => {
  const commute = bikeIntent.inferBikeIntent('Daily commute on mixed city roads, rainy weather, 170cm');
  const mountain = bikeIntent.inferBikeIntent('Mountain trails, rocky terrain, 4\'11", comfort and control');
  const road = bikeIntent.inferBikeIntent('Road riding and long distances, 175cm, lightweight and efficient');
  assert.equal(commute.ridingStyle, 'commuting');
  assert.ok(commute.priorities.includes('wet_weather'));
  assert.equal(mountain.ridingStyle, 'mountain');
  assert.ok(mountain.priorities.includes('comfort'));
  assert.equal(road.ridingStyle, 'road');
  assert.ok(road.priorities.includes('lightweight'));
  assert.ok(!road.priorities.includes('comfort'));
});

test('partial AI product selections are retained and missing categories are completed', async () => {
  const catalogue = [
    { stepNumber: 1, name: 'Frame', axes: [], products: [
      { id: 'frame', name: 'Road frame premium', stock: 1, price: 900, variants: [] },
      { id: 'frame-mid', name: 'Road frame sport', stock: 1, price: 600, variants: [] },
    ] },
    { stepNumber: 2, name: 'Handlebar', axes: [], products: [
      { id: 'bar', name: 'Road drop bar', stock: 1, price: 100, variants: [] },
    ] },
  ];
  const result = await route({
    catalogue: () => catalogue,
    generate: async (params) => {
      const offered = JSON.parse(params.messages[1].content).catalogue;
      assert.ok(offered.every(step => step.products.every(product => !Object.hasOwn(product, 'variants'))));
      return { ok: true, json: async () => ({ choices: [{ message: { content: JSON.stringify({
        selections: [{ stepNumber: 1, productId: 'frame', variantId: '' }]
      }) } }] }) };
    },
  }).POST(request('Road bike build', null));
  assert.equal(result.status, 200);
  assert.equal(result.body.recommendationSource, 'ai_partial');
  assert.equal(result.body.selections.find(item => item.stepNumber === 1).productId, 'frame');
  assert.equal(result.body.selections.find(item => item.stepNumber === 2).productId, 'bar');
  assert.match(result.body.explanation, /selected some of your requested parts/i);
});

test('AI-selected products are preserved when compatible instead of being replaced by generic price ranking', async () => {
  const catalogue = [{ stepNumber: 1, name: 'Frame', axes: [], products: [
    { id: 'frame-cheap', name: 'Generic frame', stock: 1, price: 100, variants: [] },
    { id: 'frame-ai', name: 'Road racing frame', stock: 1, price: 800, variants: [] },
  ] }];
  const result = await route({
    catalogue: () => catalogue,
    generate: async () => ({ ok: true, json: async () => ({ choices: [{ message: { content: JSON.stringify({
      selections: [{ stepNumber: 1, productId: 'frame-ai', variantId: '' }]
    }) } }] }) }),
  }).POST(request('Road bike, lightweight and fast', null));
  assert.equal(result.status, 200);
  assert.equal(result.body.recommendationSource, 'ai');
  assert.equal(result.body.selections[0].productId, 'frame-ai');
});

test('incomplete AI output gets a repair retry before using fallback', async () => {
  const catalogue = [
    { stepNumber: 1, name: 'Frame', axes: [], products: [{ id: 'frame', name: 'Road frame', stock: 1, price: 500, variants: [] }] },
    { stepNumber: 2, name: 'Handlebar', axes: [], products: [{ id: 'bar', name: 'Road drop bar', stock: 1, price: 100, variants: [] }] },
  ];
  let calls = 0;
  const result = await route({
    catalogue: () => catalogue,
    generate: async () => {
      calls++;
      const selections = calls === 1
        ? [{ stepNumber: 1, productId: 'frame', variantId: '' }]
        : [
            { stepNumber: 1, productId: 'frame', variantId: '' },
            { stepNumber: 2, productId: 'bar', variantId: '' },
          ];
      return { ok: true, json: async () => ({ choices: [{ message: { content: JSON.stringify({ selections }) } }] }) };
    },
  }).POST(request('Road bike', null));
  assert.equal(calls, 2);
  assert.equal(result.status, 200);
  assert.equal(result.body.recommendationSource, 'ai');
  assert.deepEqual(Array.from(result.body.selections.map(item => item.productId)), ['frame', 'bar']);
});

test('AI-selected live variation is retained unless rider fit requires frame-size correction', async () => {
  const catalogue = [{
    stepNumber: 1,
    name: 'Frameset',
    axes: [{ label: 'Size', options: ['Small', 'Medium'] }],
    products: [{
      id: 'road-frame',
      name: 'Road frame',
      stock: 2,
      price: 500,
      variants: [
        { id: 'frame-small', size: 'Small', color: null, options: { Size: 'Small' }, price: 500, stock: 1, available: true },
        { id: 'frame-medium', size: 'Medium', color: null, options: { Size: 'Medium' }, price: 600, stock: 1, available: true },
      ],
    }],
  }];
  const result = await route({
    catalogue: () => catalogue,
    generate: async () => ({ ok: true, json: async () => ({ choices: [{ message: { content: JSON.stringify({
      selections: [{ stepNumber: 1, productId: 'road-frame', variantId: 'frame-small' }]
    }) } }] }) }),
  }).POST(request('Build a road bike', null));
  assert.equal(result.status, 200);
  assert.equal(result.body.recommendationSource, 'ai');
  assert.equal(result.body.selections[0].productId, 'road-frame');
  assert.equal(result.body.selections[0].axisValues.Size, 'Small');
});

test('provider timeout falls back to a complete catalogue build', async () => {
  const result = await route({ generate: async () => { const error = new Error(); error.name = 'TimeoutError'; throw error; } }).POST(request());
  assert.equal(result.status, 200);
  assert.equal(result.body.recommendationSource, 'catalogue_fallback');
  assert.equal(result.body.selections[0].productId, 'frame');
});
test('overall request deadline still returns a structured timeout', async () => {
  const timedRoute = compile('app/api/bike-recommendation/route.ts', {
    '@/lib/ai-catalogue': compile('lib/ai-catalogue.ts'),
    '@/lib/product-options': productOptions,
    '@/lib/builder-options': builderOptions,
    '@/lib/bike-compatibility': bikeCompatibility,
    '@/lib/bike-intent': bikeIntent,
    '@/lib/ai-request-deadline': {
      ...deadline,
      withAiDeadline: work => deadline.withAiDeadline(work, 10)
    },
    'next/server': { NextResponse: { json: (body, options) => ({ body, ...options }) } },
    '@/lib/supabase/server': { getUser: async () => ({ id: 'test' }) },
    '@/lib/data/customer/bike-builder': {
      getBikeBuilderSteps: async () => ({ data: [{ stepNumber: 1, name: 'Frame', axes: [], products: [{ id: 'frame', name: 'Frame', stock: 1, price: 500, variants: [] }] }] })
    },
  }, async () => new Promise(() => {}));
  const result = await timedRoute.POST(request());
  assert.equal(result.status, 504);
  assert.equal(result.body.code, 'AI_TIMEOUT');
});
for (const upstream of [400, 401, 429, 413]) {
  test(`Groq ${upstream} falls back to a complete compatibility-checked catalogue build`, async () => {
    let calls = 0;
    const result = await route({ generate: async () => { calls++; return { ok: false, status: upstream }; } }).POST(request());
    assert.equal(result.status, 200);
    assert.equal(calls, 1);
    assert.equal(result.body.recommendationSource, 'catalogue_fallback');
    assert.equal(result.body.selections.length, 1);
    assert.equal(result.body.selections[0].productId, 'frame');
    assert.ok(!JSON.stringify(result).includes('test-only'));
  });
}
test('malformed provider content falls back to a complete catalogue build', async () => {
  const result = await route({ generate: async () => ({ ok: true, json: async () => ({ choices: [{ message: { content: 'bad JSON' } }] }) }) }).POST(request());
  assert.equal(result.status, 200);
  assert.equal(result.body.recommendationSource, 'catalogue_fallback');
  assert.equal(result.body.selections[0].productId, 'frame');
});
test('authentication is still required', async () => {
  assert.equal((await route({ user: async () => null }).POST(request())).status, 401);
});
test('stock disappearing during generation is rejected', async () => {
  const result = await route({ catalogue: count => [{ stepNumber: 1, name: 'Frame', axes: [], products: [{ id: 'frame', name: 'Frame', stock: count === 1 ? 1 : 0, price: 500, variants: [] }] }] }).POST(request());
  assert.equal(result.status, 422);
});

test('oversized upstream request returns a catalogue-based fallback', async () => {
  const result = await route({ generate: async () => ({ ok: false, status: 413 }) }).POST(request());
  assert.equal(result.status, 200);
  assert.equal(result.body.recommendationSource, 'catalogue_fallback');
  assert.equal(result.body.selections[0].productId, 'frame');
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


test('rider fit measurements are validated and returned with the complete bike build', async () => {
  const invalid = await route().POST(request('Road bicycle', 1000, { heightCm: 230, inseamCm: 80 }));
  assert.equal(invalid.status, 400);
  assert.match(invalid.body.error, /height must be between 120 and 220 cm/i);

  const result = await route().POST(request('Road bicycle', 1000, { heightCm: 170, inseamCm: 79 }));
  assert.equal(result.status, 200);
  assert.equal(result.body.totalCents, 50000);
  assert.equal(result.body.fitReview.heightCm, 170);
  assert.equal(result.body.fitReview.inseamCm, 79);
  assert.equal(result.body.fitReview.frameSize, null);
  assert.ok(!Object.hasOwn(result.body, 'accessories'));
});
