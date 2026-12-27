// Keep validation and calculations in the same module as the static simulator.
// No request, mutable state or applicant survives outside its individual session.
import createLendingLab from '../model.js';

const profiles = new Map([
  ['salaried', [5600, 'employee']],
  ['self-employed', [5600, 'independent']],
  ['review', [3600, 'employee']],
  ['limited', [3000, 'employee']],
  ['expired', [5600, 'employee']],
]);
const missing = { status: 404, data: { error: 'not_found' } };
const conflict = { status: 409, data: { error: 'stale' } };
const invalid = { status: 422, data: { error: 'validation', field: 'request', rule: 'shape' } };
const lifetime = 1800;
const maxQuotes = 8;
const hex = bytes => Array.from(bytes, n => n.toString(16).padStart(2, '0')).join('');
async function digest(text) {
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))));
}
function object(o, fields) {
  return (
    !!o &&
    typeof o === 'object' &&
    !Array.isArray(o) &&
    Object.keys(o).length === fields.length &&
    fields.every(k => Object.hasOwn(o, k))
  );
}
function details(body, revision = false) {
  if (!object(body, ['profile', 'purpose', 'amount', 'months', 'disclosure'])) return null;
  const sample = profiles.get(body.profile);
  if (!sample || (revision && body.profile === 'expired')) return null;
  return {
    applicant: { given: 'Avery', family: 'Parker', email: 'avery.parker@example.test' },
    employment: sample[1],
    income: sample[0],
    living: 2450,
    commitments: 350,
    purpose: body.purpose,
    amount: body.amount,
    months: body.months,
    disclosure: body.disclosure,
  };
}

async function find(db, owner, ref, now) {
  return db
    .prepare(
      'SELECT payload, revision, attempt FROM quotes WHERE owner=? AND ref=? AND expires_at>?'
    )
    .bind(owner, ref, now)
    .first();
}

async function create(db, owner, body, now, local) {
  const spec = details(body);
  if (!spec) return invalid;
  const entries = new Map();
  const issue = createLendingLab({ quotes: entries })('POST', '/training/quotes', spec);
  if (issue.status !== 201) return issue;
  const ref = issue.data.id;
  // A caller-supplied cookie never establishes a new session.
  const active =
    owner &&
    (await db
      .prepare('SELECT expires_at FROM quotes WHERE owner=? AND expires_at>? LIMIT 1')
      .bind(owner, now)
      .first());
  let cookie;
  if (!active) {
    const raw = hex(crypto.getRandomValues(new Uint8Array(32)));
    owner = await digest(raw);
    cookie =
      (local ? 'cv-preview=' : '__Host-cedar=') +
      raw +
      '; Path=/; HttpOnly; SameSite=Strict; Max-Age=' +
      lifetime +
      (local ? '' : '; Secure');
  }
  const record = JSON.stringify({ entry: entries.get(ref), expired: body.profile === 'expired' });
  const result = await db
    .prepare(
      'INSERT OR IGNORE INTO quotes(owner,ref,revision,payload,expires_at) SELECT ?,?,1,?,? WHERE (SELECT count(*) FROM quotes WHERE owner=? AND expires_at>?)<?'
    )
    .bind(owner, ref, record, active ? active.expires_at : now + lifetime, owner, now, maxQuotes)
    .run();
  if (result.meta.changes !== 1) return { status: 409, data: { error: 'capacity' } };
  return { ...issue, cookie };
}

export async function quoteRequest(db, req, route, body, now, local) {
  const cookieName = local ? 'cv-preview' : '__Host-cedar';
  const candidates = (req.headers.get('Cookie') || '')
    .split(';')
    .map(s => s.trim())
    .filter(s => s.startsWith(cookieName + '='));
  const raw = candidates.length === 1 ? candidates[0].slice(cookieName.length + 1) : '';
  const owner = /^[a-f0-9]{64}$/.test(raw) ? await digest(raw) : null;
  if (route === '/quotes') return create(db, owner, body, now, local);
  if (!owner) return missing;
  const [, , ref, action] = route.split('/');
  const row = await find(db, owner, ref, now);
  if (!row) return missing;
  const { entry, expired } = JSON.parse(row.payload);
  const entries = new Map([[ref, entry]]);
  const attempts = new Map();
  const service = createLendingLab({ quotes: entries, decisions: attempts, day: expired ? 14 : 0 });
  const path = '/training' + route;
  if (req.method === 'GET') return service('GET', path);
  if (action === 'revise') {
    if (!object(body, ['revision', 'details'])) return invalid;
    const spec = details(body.details, true);
    if (!spec) return invalid;
    body = { revision: body.revision, details: spec };
  }
  let attempt = row.attempt;
  if (
    action === 'apply' &&
    typeof body?.request_id === 'string' &&
    /^[A-Za-z0-9-]{4,48}$/.test(body.request_id)
  ) {
    attempt = await digest(body.request_id);
    if (attempt === row.attempt)
      attempts.set(body.request_id, { id: ref, revision: row.revision - 1 });
  }
  const result = service('POST', path, body);
  if (result.status >= 400 || (action === 'apply' && result.status === 200)) return result;
  // Compare and update atomically. A second simultaneous request may already have won.
  const record = JSON.stringify({ entry: entries.get(ref), expired });
  const update = await db
    .prepare(
      'UPDATE OR IGNORE quotes SET revision=?, payload=?, attempt=? WHERE owner=? AND ref=? AND revision=? AND expires_at>?'
    )
    .bind(result.data.revision, record, attempt, owner, ref, row.revision, now)
    .run();
  if (update.meta.changes === 1) return result;
  const current = await find(db, owner, ref, now);
  if (!current) return missing;
  if (action === 'apply' && current.attempt === attempt && current.revision === body.revision + 1) {
    return { status: 200, data: JSON.parse(current.payload).entry.summary };
  }
  if (action === 'apply' && current.revision === row.revision) {
    return { status: 409, data: { error: 'request_conflict' } };
  }
  return conflict;
}

export async function prune(db, now = Math.floor(Date.now() / 1000)) {
  // Bound maintenance work even after a long outage.
  return db
    .prepare(
      'DELETE FROM quotes WHERE (owner,ref) IN (SELECT owner,ref FROM quotes WHERE expires_at<=? ORDER BY expires_at LIMIT 1000)'
    )
    .bind(now)
    .run();
}
