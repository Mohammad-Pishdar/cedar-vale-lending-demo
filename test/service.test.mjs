import assert from 'node:assert/strict';
import test from 'node:test';
import worker from '../service/worker.mjs';
import { prune } from '../service/quotes.mjs';
import { database } from '../scripts/database.mjs';
import { assets } from '../scripts/assets.mjs';

const origin = 'https://cedar.example.test';
const sample = {
  profile: 'salaried',
  amount: 12000,
  months: 24,
  purpose: 'renovation',
  disclosure: true,
};
const decision = { revision: 1, accept: true, consent: true, request_id: 'attempt-1' };
const limiter = {
  async limit() {
    return { success: true };
  },
};
const xml =
  '<s:Envelope xmlns:s="http://www.w3.org/2003/05/soap-envelope"><s:Body><CheckIncome xmlns="urn:cedar:training"><Profile>salaried</Profile></CheckIncome></s:Body></s:Envelope>';
function fixture(t) {
  const DB = database();
  t.after(() => DB.close());
  const env = { DB, LAB_LIMIT: limiter };
  function client() {
    let cookie;
    return async (path, body = null, options = {}) => {
      const method = options.method ?? (body === null ? 'GET' : 'POST');
      const headers = new Headers(options.headers);
      if (!headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
      if (cookie && !headers.has('Cookie')) headers.set('Cookie', cookie);
      const url = path.startsWith('http') ? path : origin + '/api/v1' + path;
      const response = await worker.fetch(
        new Request(url, {
          method,
          headers,
          body: body === null ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
        }),
        env
      );
      assert.match(response.headers.get('cache-control'), /no-store/);
      assert.equal(response.headers.has('access-control-allow-origin'), false);
      const issued = response.headers.get('set-cookie');
      if (issued) cookie = issued.split(';')[0];
      const data = response.headers.get('content-type').startsWith('application/json')
        ? await response.json()
        : await response.text();
      return { status: response.status, data, issued, headers: response.headers };
    };
  }
  return { DB, env, client, send: client() };
}
test('connected build has a closed asset list and the browser model is absent', () => {
  const files = assets();
  assert.equal(files.size, 11);
  assert.doesNotMatch(
    files.get('index.html'),
    /model\.js|Browser simulation|no-referrer|session ends when you reload/
  );
  assert.match(files.get('index.html'), /Connected simulation/);
  assert.match(files.get('index.html'), /connect-src 'self'/);
  assert.equal(files.has('local-api.cjs'), false);
  assert.doesNotMatch(files.get('index.html'), /<iframe\b/i);
  assert.match(files.get('income-check.html'), /<html lang="en-AU">/);
  assert.match(files.get('income-check.html'), /<title>Income verification/);
});
test('quote, amortisation and independent read-back omit applicant data', async t => {
  const { send, DB } = fixture(t);
  assert.equal((await send('/health')).data.ready, true);
  const { status, data: q, issued } = await send('/quotes', sample);
  assert.equal(status, 201);
  assert.match(
    issued,
    /^__Host-cedar=[a-f\d]{64}; Path=\/; HttpOnly; SameSite=Strict; Max-Age=1800; Secure$/
  );
  assert.match(q.id, /^Q-[A-F0-9]{12}$/);
  assert.equal(q.regular_cents, 53185);
  assert.equal(q.last_cents, 53182);
  assert.equal(q.repayable_cents, 1286337);
  const path = '/quotes/' + q.id;
  const {
    data: { rows },
  } = await send(path + '/schedule');
  assert.equal(rows.length, 24);
  assert.equal(rows.at(-1).balance_cents, 0);
  assert.equal(rows.reduce((a, r) => a + r.payment_cents, 0) + q.fee_cents, q.repayable_cents);
  const result = await send(path + '/apply', decision);
  assert.equal(result.status, 201);
  assert.equal(result.data.state, 'conditional');
  assert.deepEqual((await send(path)).data, result.data);
  const stored = await DB.prepare('SELECT * FROM quotes').first();
  assert.doesNotMatch(
    JSON.stringify(stored),
    /Avery|applicant|@|income":|living|commitments|attempt-1/
  );
  assert.notEqual(stored.owner, issued.split(';')[0].split('=')[1]);
});
test('session ownership covers every read and write, including duplicate cookie names', async t => {
  const { send, client } = fixture(t);
  const other = client();
  const { data: q, issued } = await send('/quotes', sample);
  const path = '/quotes/' + q.id;
  for (const own of [false, true]) {
    if (own) await other('/quotes', sample);
    for (const [suffix, body] of [
      ['', null],
      ['/schedule', null],
      ['/apply', decision],
      ['/revise', { revision: 1, details: sample }],
      ['/withdraw', { revision: 1, confirm: true }],
    ]) {
      const result = await other(path + suffix, body);
      assert.equal(result.status, 404);
      assert.deepEqual(result.data, { error: 'not_found' });
    }
  }
  const key = issued.split(';')[0];
  assert.equal((await send(path, null, { headers: { cookie: key + '; ' + key } })).status, 404);
  assert.equal((await send(path)).data.revision, 1);
});
test('parallel retries commit a single outcome and reject conflicting use on another quote', async t => {
  const { send, client } = fixture(t);
  const q = await send('/quotes', sample);
  const action = '/quotes/' + q.data.id + '/apply';
  const responses = await Promise.all(Array.from({ length: 6 }, () => send(action, decision)));
  assert.deepEqual(responses.map(r => r.status).sort(), [200, 200, 200, 200, 200, 201]);
  assert.equal(new Set(responses.map(r => r.data.application)).size, 1);
  assert.equal((await send(action, decision)).status, 200);
  assert.equal((await send(action, { ...decision, consent: false })).status, 422);
  const second = await send('/quotes', sample);
  assert.equal(
    (await send('/quotes/' + second.data.id + '/apply', decision)).data.error,
    'request_conflict'
  );
  const other = client();
  const third = await other('/quotes', sample);
  assert.equal((await other('/quotes/' + third.data.id + '/apply', decision)).status, 201);
});
test('revisions are atomic and reject stale acceptance and withdrawal', async t => {
  const { send } = fixture(t);
  const path = '/quotes/' + (await send('/quotes', sample)).data.id;
  const revise = () => send(path + '/revise', { revision: 1, details: { ...sample, months: 36 } });
  const changes = await Promise.all([revise(), revise()]);
  assert.deepEqual(changes.map(r => r.status).sort(), [200, 409]);
  assert.equal((await send(path)).data.regular_cents, 36506);
  assert.equal((await send(path + '/apply', decision)).data.error, 'stale');
  assert.equal((await send(path + '/apply', { ...decision, revision: 2 })).status, 201);
  assert.equal((await send(path + '/withdraw', { revision: 2, confirm: true })).status, 409);
  assert.equal(
    (await send(path + '/withdraw', { revision: 3, confirm: true })).data.state,
    'withdrawn'
  );
  assert.equal((await send(path + '/apply', { ...decision, revision: 2 })).status, 409);
});
test('fixed training cases follow distinct decision branches', async t => {
  const { send } = fixture(t);
  for (const [profile, state, reason] of [
    ['limited', 'declined', 'outside_budget'],
    ['self-employed', 'review', 'income_check'],
    ['review', 'review', 'budget_check'],
  ]) {
    const {
      data: { id },
    } = await send('/quotes', { ...sample, profile });
    const { data } = await send('/quotes/' + id + '/apply', {
      ...decision,
      request_id: 'decision-' + profile,
    });
    assert.deepEqual([data.state, data.reason], [state, reason]);
  }
  const {
    data: { id },
  } = await send('/quotes', { ...sample, profile: 'expired' });
  assert.equal((await send('/quotes/' + id)).data.state, 'expired');
  assert.equal((await send('/quotes/' + id + '/apply', decision)).status, 410);
  assert.equal((await send('/clock', { days: 14 })).status, 404);
});
test('absolute session expiry applies before scheduled deletion and cannot be extended', async t => {
  const { send, DB } = fixture(t);
  const { data: q } = await send('/quotes', sample);
  const first = await DB.prepare('SELECT expires_at FROM quotes').first();
  await DB.prepare('UPDATE quotes SET expires_at=expires_at-120').run();
  for (let i = 1; i < 8; i++) assert.equal((await send('/quotes', sample)).issued, null);
  assert.equal((await send('/quotes', sample)).status, 409);
  const latest = await DB.prepare('SELECT max(expires_at) AS expiry FROM quotes').first();
  assert.equal(latest.expiry, first.expires_at - 120);
  await DB.prepare('UPDATE quotes SET expires_at=0').run();
  assert.equal((await send('/quotes/' + q.id)).status, 404);
  assert.ok((await send('/quotes', sample)).issued);
  assert.equal((await prune(DB)).meta.changes, 8);
  assert.equal((await DB.prepare('SELECT COUNT(*) AS n FROM quotes').first()).n, 1);
});
test('rejects raw profiles, invalid primitives and unexpected properties before storage', async t => {
  const { send, DB } = fixture(t);
  for (const changes of [
    { given: 'Alex' },
    { email: 'a@example.test' },
    { income: 5600 },
    { profile: 'other' },
    { amount: '12000' },
    { amount: 2101 },
    { purpose: 'other' },
    { months: 25 },
    { disclosure: false },
    { months: [] },
  ]) {
    const result = await send('/quotes', { ...sample, ...changes });
    assert.equal(result.status, 422);
    assert.equal(result.issued, null);
    assert.doesNotMatch(JSON.stringify(result.data), /Alex|example\.test/);
  }
  assert.equal(await DB.prepare('SELECT 1 FROM quotes').first(), null);
});
test('HTTP boundary enforces method, media, origin, size, route and availability', async t => {
  const { send, env } = fixture(t);
  assert.equal((await send('/quotes')).status, 405);
  assert.equal((await send('/health?debug=1')).status, 404);
  assert.equal((await send('/missing')).status, 404);
  assert.equal((await send('http://cedar.example.test/api/v1/health')).status, 403);
  assert.equal((await send('/quotes', sample, { headers: { origin: 'null' } })).status, 403);
  assert.equal(
    (await send('/quotes', sample, { headers: { 'sec-fetch-site': 'cross-site' } })).status,
    403
  );
  assert.equal(
    (await send('/quotes', sample, { headers: { 'Content-Type': 'text/plain' } })).status,
    415
  );
  assert.equal((await send('/quotes', 'a'.repeat(4097))).status, 413);
  assert.equal((await send('/quotes', '{')).status, 400);
  assert.equal((await send('/quotes', [])).status, 400);
  env.DB = null;
  assert.equal((await send('/health')).status, 503);
  assert.equal((await send('/quotes', sample)).status, 503);
  env.LAB_LIMIT = { limit: async () => ({ success: false }) };
  const limited = await send('/products');
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get('retry-after'), '60');
  env.LAB_LIMIT = null;
  assert.equal((await send('/products')).status, 503);
});
test('catalogue, form and fixed SOAP 1.2 examples accept only their training contracts', async t => {
  const { send } = fixture(t);
  const form = { headers: { 'content-type': 'application/x-www-form-urlencoded' } };
  const soap = { headers: { 'content-type': 'application/soap+xml' } };
  assert.equal((await send('/products')).data.count, 4);
  assert.deepEqual((await send('/preferences', 'format=digital', form)).data, {
    received: true,
    format: 'digital',
  });
  assert.equal((await send('/preferences', 'format=digital&format=print', form)).status, 422);
  assert.match((await send('/verification', xml, soap)).data, /<Status>Verified<\/Status>/);
  assert.equal((await send('/verification', xml + ' ', soap)).status, 422);
  assert.equal((await send('/verification', '<bad/>', soap)).status, 422);
});

test('the API description matches the service and product response keys', async t => {
  const contract = JSON.parse(assets().get('openapi.json'));
  assert.equal(contract.openapi, '3.0.3');
  const { send } = fixture(t);
  const routes = Object.keys(contract.paths);
  assert.equal(routes.length, 10);
  const schema = contract.components.schemas;
  const q = await send('/quotes', sample);
  const decisionResult = await send('/quotes/' + q.data.id + '/apply', decision);
  const productResult = await send('/products');
  for (const [record, key] of [
    [q.data, 'Quote'],
    [sample, 'QuoteInput'],
    [decisionResult.data, 'Quote'],
    [productResult.data, 'Products'],
  ]) {
    assert.deepEqual(
      schema[key].required.filter(k => !Object.hasOwn(record, k)),
      []
    );
    assert.deepEqual(
      Object.keys(record).filter(k => !Object.hasOwn(schema[key].properties, k)),
      []
    );
  }
  assert.deepEqual(contract.paths['/api/v1/quotes/{id}'].get.security, [{ OwnerSession: [] }]);
  assert.equal(
    routes.some(p => p.includes('clock')),
    false
  );
});
