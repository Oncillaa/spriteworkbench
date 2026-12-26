import http from 'node:http';
import {readFile} from 'node:fs/promises';

const port = Number(process.env.PORT ?? 8789);
if (!Number.isSafeInteger(port) || port < 0 || port > 65535) throw new RangeError('Invalid PORT.');
const base = process.env.BASE_PATH ?? '/';
if (!/^\/(?:[a-zA-Z0-9_-]+\/)*$/.test(base)) throw new Error('BASE_PATH must start and end with /.');
const assets = new Map([
  ['index.html', 'text/html; charset=utf-8'],
  ['style.css', 'text/css; charset=utf-8'],
  ['assets/rainline-hero.jpg', 'image/jpeg; charset=utf-8'],
  ['assets/rainline-loop.webp', 'image/webp; charset=utf-8'],
  ...['app.mjs', 'core.mjs', 'demo.mjs', 'locale.mjs'].map(name => [name, 'text/javascript; charset=utf-8']),
  ['assets/icon.svg', 'image/svg+xml'],
  ['assets/install-192.png', 'image/png'], ['assets/install-512.png', 'image/png'],
  ['manifest.webmanifest', 'application/manifest+json'], ['sw.js', 'text/javascript; charset=utf-8'],
]);

const server = http.createServer(async (req, res) => {
  const path = req.url?.split('?')[0] ?? '';
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, {allow: 'GET, HEAD'}).end();
    return;
  }
  if (base !== '/' && path === base.slice(0, -1)) {
    res.writeHead(302, {location: base}).end();
    return;
  }
  const key = path.startsWith(base) ? (path.slice(base.length) || 'index.html') : null;
  if (!assets.has(key)) {
    res.writeHead(404, {'content-type': 'text/plain; charset=utf-8'}).end('Not found.');
    return;
  }
  try {
    const bytes = await readFile(new URL(key, import.meta.url));
    res.writeHead(200, {
      'content-type': assets.get(key),
      'content-length': bytes.length,
      'cache-control': 'no-store',
      'referrer-policy': 'no-referrer',
      'x-content-type-options': 'nosniff',
    });
    res.end(req.method === 'HEAD' ? undefined : bytes);
  } catch {
    res.writeHead(500).end();
  }
});
server.listen(port, '127.0.0.1', () => {
  process.stdout.write(`SpriteWorkbench · http://127.0.0.1:${server.address().port}${base}\n`);
});
