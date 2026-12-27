import { readFileSync } from 'node:fs';
const read = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8');
const policy =
  "default-src 'none'; connect-src 'self'; frame-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'none'";
export const headers = {
  'Content-Security-Policy': policy + "; frame-ancestors 'self'",
  'Referrer-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'SAMEORIGIN',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
  'Cache-Control': 'no-cache, must-revalidate',
};
function replace(page, pattern, replacement) {
  if (page.split(pattern).length !== 2)
    throw Error('Training template changed. Review the integrated build.');
  return page.replace(pattern, () => replacement);
}
export function assets() {
  let page = read('index.html');
  const panels = read('web/panels.html');
  const boundary = panels.indexOf('</nav>') + 6;
  if (boundary <= 6) throw Error('Missing navigation');
  for (const [from, to] of [
    ["connect-src 'none'", "connect-src 'self'; frame-src 'self'"],
    ['content="no-referrer"', 'content="same-origin"'],
    ['Browser simulation', 'Connected simulation'],
    [
      '<script defer src="./model.js"></script>',
      '<link rel="stylesheet" href="./services.css" /><script defer src="./transport.js"></script><script defer src="./services.js"></script>',
    ],
    ['<!-- navigation -->', panels.slice(0, boundary)],
    [/<a\s+class="live-link"[\s\S]*?<\/a>/, ''],
    [
      /<div class="art" aria-hidden="true">[\s\S]*?<\/div>/,
      '<img class="portrait" width="1536" height="1024" src="./home.jpg" alt="" fetchpriority="high" />',
    ],
    ['<!-- services -->', panels.slice(boundary)],
    [
      '<!-- profiles -->',
      '<p class="profiles"><strong>Practice budgets</strong> · Use $2,450 for living costs and $350 for repayments. Enter $5,600 for salaried or self-employed income. Try $3,600 or $3,000 as a salaried applicant for alternative outcomes.</p>',
    ],
    [
      'Enter a fictional applicant or use the sample profile. All fields are required.',
      'Use the sample or enter fictional details. Names and email stay in your browser. All fields are required.',
    ],
    [
      /Your practice\s+session ends when you reload or close the page\./,
      'The service keeps up to eight practice quotes per session. Access ends 30 minutes after the first quote. Reloading clears the form.',
    ],
  ])
    page = replace(page, from, to);
  // A positive list prevents development files or untracked assets entering a deployment.
  const files = new Map([
    ['index.html', page],
    ['app.js', read('app.js')],
    ['openapi.json', read('openapi.json')],
    ['style.css', read('style.css')],
  ]);
  for (const name of [
    'services.css',
    'services.js',
    'transport.js',
    'income-check.html',
    'income-check.js',
  ])
    files.set(name, read('web/' + name));
  for (const file of ['home.jpg', 'coast.jpg'])
    files.set(file, readFileSync(new URL('../' + file, import.meta.url)));
  return files;
}
