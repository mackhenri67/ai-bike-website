import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const sourceUrl = (path) => new URL('../' + path, import.meta.url);
function compile(path, imports = {}) {
  const unit = { exports: {} };
  const source = readFileSync(sourceUrl(path), 'utf8');
  const js = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  vm.runInThisContext('(function(exports,require){' + js + '})', { filename: path })(
    unit.exports,
    (id) => {
      if (id in imports) return imports[id];
      throw new Error('Unexpected module ' + id);
    },
  );
  return unit.exports;
}

const registrationWindow = compile('lib/event-registration-window.ts');

function setup() {
  const state = {
    user: { id: 'session-user' },
    event: {
      status: 'published',
      event_date: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
      end_date: null,
    },
    eventLookupError: null,
    active: null,
    lookupError: null,
    filters: [],
    calls: [],
    rpcError: null,
  };
  const client = {
    from(table) {
      const query = {
        select() { return query; },
        eq(key, value) { state.filters.push({ table, key, value }); return query; },
        async maybeSingle() {
          if (table === 'events') return { data: state.event, error: state.eventLookupError };
          if (table === 'customers') return { data: { id: 'own-customer' }, error: null };
          return { data: state.active, error: state.lookupError };
        },
      };
      return query;
    },
    async rpc(name, params) {
      state.calls.push({ name, params });
      return {
        data: { registrationCode: 'NEW-TICKET', paymentMethod: 'gcash' },
        error: state.rpcError,
      };
    },
  };
  const mocks = {
    'server-only': {},
    '@/lib/supabase/server': {
      getUser: async () => state.user,
      createClient: async () => null,
    },
    '@/lib/supabase/admin': { getAdminClient: () => client },
    '@/lib/storage/proofs': { paymentProofUrl: async () => null },
    '@/lib/data/admin/errors': {
      missingServiceRoleMessage: () => 'Not configured',
      toFriendlyDbError: (error) => error.message,
    },
    '@/lib/event-registration-window': registrationWindow,
  };
  return { state, api: compile('lib/data/customer/events.ts', mocks) };
}

const input = {
  eventId: 'event',
  riderName: 'Rider',
  emergencyContactName: 'Contact Person',
  emergencyContactPhone: '09171234567',
  category: 'General Admission',
};

test('registration remains open through end_date even after event_date', () => {
  const now = Date.now();
  assert.equal(registrationWindow.isEventRegistrationOpen({
    event_date: new Date(now - 24 * 60 * 60 * 1000).toISOString(),
    end_date: new Date(now + 24 * 60 * 60 * 1000).toISOString(),
  }, now), true);
});

test('registration closes at end_date and falls back to event_date', () => {
  const now = Date.now();
  assert.equal(registrationWindow.isEventRegistrationOpen({
    event_date: new Date(now - 48 * 60 * 60 * 1000).toISOString(),
    end_date: new Date(now - 1).toISOString(),
  }, now), false);
  assert.equal(registrationWindow.isEventRegistrationOpen({
    event_date: new Date(now - 1).toISOString(),
    end_date: null,
  }, now), false);
});

test('invalid event dates fail closed', () => {
  assert.equal(registrationWindow.isEventRegistrationOpen({
    event_date: 'not-a-date',
    end_date: null,
  }), false);
});

test('an existing active ticket blocks signup before RPC', async () => {
  const { state, api } = setup();
  state.active = { registration_code: 'EXISTING', payment_status: 'paid' };
  const result = await api.createEventRegistration(input);
  assert.match(result.error, /already have an active registration/);
  assert.equal(result.data, null);
  assert.equal(state.calls.length, 0);
  assert.ok(state.filters.some((filter) => filter.table === 'events' && filter.key === 'id'));
  assert.ok(state.filters.some((filter) => filter.table === 'customers' && filter.key === 'auth_user_id' && filter.value === 'session-user'));
  assert.ok(state.filters.some((filter) => filter.table === 'event_registrations' && filter.key === 'customer_id' && filter.value === 'own-customer'));
});

test('an ended event is rejected in the trusted data layer before RPC', async () => {
  const { state, api } = setup();
  state.event.event_date = new Date(Date.now() - 60_000).toISOString();
  const result = await api.createEventRegistration(input);
  assert.match(result.error, /registration.*closed/i);
  assert.equal(result.data, null);
  assert.equal(state.calls.length, 0);
  assert.ok(!state.filters.some((filter) => filter.table === 'customers'));
});

test('a multi-day event with a future end_date remains open', async () => {
  const { state, api } = setup();
  state.event.event_date = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  state.event.end_date = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  const result = await api.createEventRegistration(input);
  assert.equal(result.error, null);
  assert.equal(result.data.registrationCode, 'NEW-TICKET');
  assert.equal(state.calls.length, 1);
});

test('event lookup failure fails closed', async () => {
  const { state, api } = setup();
  state.eventLookupError = { message: 'Unavailable' };
  const result = await api.createEventRegistration(input);
  assert.match(result.error, /window could not be checked/i);
  assert.equal(state.calls.length, 0);
});

test('active-registration lookup failure and signed-out users fail closed', async () => {
  const { state, api } = setup();
  state.lookupError = { message: 'Unavailable' };
  assert.match((await api.createEventRegistration(input)).error, /could not be checked/i);
  assert.equal(state.calls.length, 0);

  state.user = null;
  state.calls = [];
  assert.match((await api.createEventRegistration(input)).error, /Sign in/);
  assert.equal(state.calls.length, 0);
});

test('database migration uses end_date with event_date fallback', () => {
  const migration = readFileSync(sourceUrl('supabase/migrations/0040_event_registration_window.sql'), 'utf8');
  assert.match(migration, /coalesce\(e\.end_date,\s*e\.event_date\)\s*<=\s*now\(\)/i);
});
