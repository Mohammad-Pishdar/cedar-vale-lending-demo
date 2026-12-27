// Run the same Worker fetch handler in a loopback-only process with disposable SQLite.
import http from 'node:http';
import worker from '../service/worker.mjs';
import { database } from './database.mjs';
import { assets, headers as security } from './assets.mjs';

const files = assets();
const DB = database();
const mime = {
  html: 'text/html',
  css: 'text/css',
  js: 'text/javascript',
  json: 'application/json',
  jpg: 'image/jpeg',
};
let host;
const server = http.createServer(
  { maxHeaderSize: 8192, requestTimeout: 6000, headersTimeout: 5000, keepAliveTimeout: 1500 },
  async (req, res) => {
    const { url, method, headers, headersDistinct: fields } = req;
    const problem = status => {
      if (res.headersSent || res.destroyed) return;
      res.writeHead(status, {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      });
      res.end('{"error":"request"}');
    };
    try {
      if (
        headers.host !== host ||
        fields.host?.length !== 1 ||
        !/^\/[a-zA-Z0-9./_-]*$/.test(url) ||
        url.includes('..') ||
        url.includes('//')
      )
        return problem(400);
      if (headers.origin && headers.origin !== 'http://' + host) return problem(403);
      if (!['GET', 'POST'].includes(method)) return problem(405);
      if (
        headers['transfer-encoding'] ||
        fields['content-type']?.length > 1 ||
        fields['cookie']?.length > 1
      )
        return problem(400);
      if (!url.startsWith('/api/')) {
        const name =
          url === '/' ? 'index.html' : url === '/income-check' ? 'income-check.html' : url.slice(1);
        if (!files.has(name) || method !== 'GET') return problem(404);
        res.writeHead(200, {
          ...security,
          'Content-Type': name.endsWith('.jpg')
            ? mime.jpg
            : mime[name.split('.').at(-1)] + '; charset=utf-8',
        });
        res.end(files.get(name));
        return;
      }
      const length = Number(headers['content-length'] || 0);
      if (length > 4096) {
        req.resume();
        return problem(413);
      }
      if (method === 'GET' && length) return problem(400);
      const chunks = [];
      if (method === 'POST') for await (const chunk of req) chunks.push(chunk);
      const request = new Request('http://' + host + url, {
        method,
        headers,
        body: method === 'POST' ? Buffer.concat(chunks) : undefined,
      });
      const reply = await worker.fetch(request, { DB });
      const body = Buffer.from(await reply.arrayBuffer());
      res.writeHead(reply.status, {
        ...Object.fromEntries(reply.headers),
        'Content-Length': body.length,
      });
      res.end(body);
    } catch {
      problem(400);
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
  server.close(() => {
    DB.close();
    process.exit(0);
  });
  server.closeAllConnections();
}
process.stdin.on('end', close);
process.stdin.resume();
process.on('SIGTERM', close);
process.on('SIGINT', close);
