import { quoteRequest, prune } from './quotes.mjs';

const base = '/api/v1';
const products = [
  { name: 'Home improvements', code: 'renovation', available: true },
  { name: 'Vehicle finance', code: 'vehicle', available: true },
  { name: 'Study loan', code: 'study', available: true },
  { name: 'Travel loan', code: 'travel', available: true },
];
const rates = [
  ['GET', /^\/(health|products)$/],
  ['GET', /^\/quotes\/Q-[A-F0-9]{12}(?:\/schedule)?$/],
  ['POST', /^\/quotes(?:\/Q-[A-F0-9]{12}\/(?:apply|withdraw|revise))?$/],
  ['POST', /^\/(preferences|verification)$/],
];
const maxBytes = 4096;
const invalid = { error: 'invalid_request' };
const soapType = 'application/soap+xml';
const envelope = body =>
  '<s:Envelope xmlns:s="http://www.w3.org/2003/05/soap-envelope"><s:Body>' +
  body +
  '</s:Body></s:Envelope>';
const requestXml = envelope(
  '<CheckIncome xmlns="urn:cedar:training"><Profile>salaried</Profile></CheckIncome>'
);
const responseXml = envelope(
  '<IncomeResult xmlns="urn:cedar:training"><Status>Verified</Status></IncomeResult>'
);

function reply(status, data, cookie, xml = false, more = {}) {
  const headers = new Headers({
    'Cache-Control': 'no-store, no-transform',
    'Content-Type': (xml ? soapType : 'application/json') + '; charset=utf-8',
    'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
    'Cross-Origin-Resource-Policy': 'same-origin',
    ...more,
  });
  if (cookie) headers.set('Set-Cookie', cookie);
  return new Response(xml ? data : JSON.stringify(data), { status, headers });
}

async function input(req) {
  if (Number(req.headers.get('Content-Length')) > maxBytes) throw new RangeError();
  const reader = req.body?.getReader();
  if (!reader) throw new SyntaxError();
  const bytes = new Uint8Array(maxBytes);
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (size + value.byteLength > maxBytes) {
        await reader.cancel();
        throw new RangeError();
      }
      bytes.set(value, size);
      size += value.byteLength;
    }
  } finally {
    reader.releaseLock();
  }
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, size));
}

// Only this handler owns public HTTP policy. No user-defined upstreams or clock controls.
async function handle(req, env) {
  const url = new URL(req.url);
  const local = url.protocol === 'http:' && url.hostname === '127.0.0.1';
  if (!local && url.protocol !== 'https:') return reply(403, invalid);
  if (!url.pathname.startsWith(base + '/') || url.search) return reply(404, { error: 'not_found' });
  const path = url.pathname.slice(base.length);
  const rule = rates.find(([, test]) => test.test(path));
  if (!rule) return reply(404, { error: 'not_found' });
  if (req.method !== rule[0])
    return reply(405, { error: 'method' }, null, false, { Allow: rule[0] });
  const origin = req.headers.get('Origin');
  const source = req.headers.get('Sec-Fetch-Site');
  if (
    (origin !== null && origin !== url.origin) ||
    (source && !['same-origin', 'none'].includes(source))
  )
    return reply(403, invalid);
  if (!env.LAB_LIMIT && !local) return reply(503, { error: 'unavailable' });
  if (
    env.LAB_LIMIT &&
    !(await env.LAB_LIMIT.limit({ key: req.headers.get('CF-Connecting-IP') || 'local' })).success
  ) {
    return reply(429, { error: 'rate_limit' }, null, false, { 'Retry-After': '60' });
  }
  if (path === '/health') {
    await env.DB.prepare('SELECT 1 FROM quotes LIMIT 1').first();
    return reply(200, { ready: true, training: true, version: 1 });
  }
  if (path === '/products') return reply(200, { count: products.length, products });
  let body;
  if (req.method === 'POST') {
    const type = (req.headers.get('Content-Type') || '').split(';')[0].trim().toLowerCase();
    const required =
      path === '/verification'
        ? soapType
        : path === '/preferences'
          ? 'application/x-www-form-urlencoded'
          : 'application/json';
    if (type !== required || req.headers.has('Content-Encoding'))
      return reply(415, { error: 'content_type' });
    try {
      const text = await input(req);
      if (path === '/preferences') {
        const form = new URLSearchParams(text);
        const format = form.get('format');
        if (form.size !== 1 || !['digital', 'print'].includes(format)) return reply(422, invalid);
        return reply(200, { received: true, format });
      }
      if (path === '/verification') {
        // A single fixed SOAP 1.2 training envelope. Never parse arbitrary XML or resolve entities.
        return text === requestXml ? reply(200, responseXml, null, true) : reply(422, invalid);
      }
      body = JSON.parse(text);
      if (!body || Array.isArray(body) || typeof body !== 'object') return reply(400, invalid);
    } catch (error) {
      return reply(error instanceof RangeError ? 413 : 400, invalid);
    }
  }
  const { status, data, cookie } = await quoteRequest(
    env.DB,
    req,
    path,
    body,
    Math.floor(Date.now() / 1000),
    local
  );
  return reply(status, data, cookie);
}

export default {
  async fetch(req, env) {
    try {
      return await handle(req, env);
    } catch {
      return reply(503, { error: 'unavailable' });
    }
  },
  async scheduled(_event, env) {
    await prune(env.DB);
  },
};
