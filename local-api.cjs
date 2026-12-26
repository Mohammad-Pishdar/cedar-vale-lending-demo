'use strict';
// Optional test adapter. The static page never executes this file.
// Run locally with a recent Node runtime. No package installation or database is required.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { TextDecoder } = require('node:util');
const transaction = require('./model.js')();
const load = name => fs.readFileSync(path.join(__dirname, name), 'utf8');
// Preserve the browser's same-origin POST signal without sending referrers elsewhere.
const document = load('index.html')
  .replace("connect-src 'none'", "connect-src 'self'")
  .replace('content="no-referrer"', 'content="same-origin"');
const adapter = `'use strict';
function createLendingLab() {
  return async (method, path, body) => {
    if(!/^\\/training\\/quotes(?:\\/|$)/.test(path)) throw new Error('Unexpected path');
    const response = await fetch(path, {
      method, mode: 'same-origin', referrerPolicy: 'same-origin', credentials:'omit', cache:'no-store', redirect:'error',
      headers: body ? {'Content-Type':'application/json'} : {},
      body: body ? JSON.stringify(body) : undefined
    });
    return {status:response.status, data:await response.json()};
  };
}`;
const pages = new Map([
  ['/training/loans', ['text/html', document]],
  ['/training/style.css', ['text/css', load('style.css')]],
  ['/training/app.js', ['text/javascript', load('app.js')]],
  ['/training/model.js', ['text/javascript', adapter]],
]);
let host;
const maximum = 4096;
function answer(res, status, data, type = 'application/json') {
  if (res.destroyed || res.headersSent) return;
  const payload = type === 'application/json' ? JSON.stringify(data) : data;
  res.writeHead(status, {
    'Content-Type': type + '; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
    'Cache-Control': 'no-store',
    'Content-Security-Policy':
      type === 'text/html'
        ? "default-src 'none'; connect-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
        : "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
    'X-Content-Type-Options': 'nosniff',
    'Cross-Origin-Resource-Policy': 'same-origin',
    'Referrer-Policy': 'same-origin',
    'X-Frame-Options': 'DENY',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  });
  res.end(payload);
}
const server = http.createServer(
  { maxHeaderSize: 8192, requestTimeout: 6000, headersTimeout: 5000, keepAliveTimeout: 2000 },
  async (req, res) => {
    const { url, method, headers, headersDistinct: fields } = req;
    const stop = (status, error) => answer(res, status, { error });
    try {
      if (
        fields.host?.length !== 1 ||
        headers.host !== host ||
        fields.origin?.length > 1 ||
        (headers.origin !== undefined && headers.origin !== 'http://' + host) ||
        !['none', 'same-origin'].includes(headers['sec-fetch-site'] ?? 'none')
      ) {
        req.resume();
        return stop(403, 'origin');
      }
      if (!['GET', 'POST'].includes(method)) return stop(405, 'method');
      if (
        headers['transfer-encoding'] !== undefined ||
        headers['content-encoding'] !== undefined ||
        fields['content-length']?.length > 1
      ) {
        req.resume();
        return stop(400, 'framing');
      }
      if (method === 'GET' && Number(headers['content-length'] || 0) !== 0) {
        req.resume();
        return stop(400, 'payload');
      }
      if (method === 'GET' && pages.has(url)) {
        const [type, page] = pages.get(url);
        return answer(res, 200, page, type);
      }
      if (!/^\/training\/(?:clock|quotes(?:\/[A-Za-z0-9-]{1,32}(?:\/[a-z]{1,16})?)?)$/.test(url)) {
        req.resume();
        return stop(404, 'not_found');
      }
      let body;
      if (method === 'POST') {
        const length = Number(headers['content-length']);
        if (!Number.isInteger(length) || length < 1) {
          req.resume();
          return stop(400, 'payload');
        }
        if (length > maximum) {
          req.resume();
          return stop(413, 'size');
        }
        if (
          fields['content-type']?.length !== 1 ||
          !/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(headers['content-type'])
        ) {
          req.resume();
          return stop(415, 'media');
        }
        const chunks = [];
        let bytes = 0;
        for await (const chunk of req) {
          bytes += chunk.length;
          if (bytes > maximum) return stop(413, 'size');
          chunks.push(chunk);
        }
        if (bytes !== length) return stop(400, 'payload');
        try {
          const text = new TextDecoder('utf8', { fatal: true }).decode(Buffer.concat(chunks));
          body = JSON.parse(text);
        } catch {
          return stop(400, 'json');
        }
      }
      const { status, data } = transaction(method, url, body);
      return answer(res, status, data);
    } catch {
      return stop(400, 'request');
    }
  }
);
server.maxConnections = 32;
server.setTimeout(8000);
server.listen(0, '127.0.0.1', () => {
  host = '127.0.0.1:' + server.address().port;
  process.stdout.write('http://' + host + '/\n');
});
function close() {
  server.close(() => process.exit(0));
  server.closeAllConnections();
}
process.stdin.on('end', close);
process.stdin.resume();
process.on('SIGTERM', close);
process.on('SIGINT', close);
