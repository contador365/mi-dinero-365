import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';

const files = new Set(['index.html', 'styles.css', 'app.js', 'finance.js', 'data.js', 'supabase.js', 'screens.js',
  'planning.js', 'manifest.json', 'sw.js', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-180.png']);
const mime = {html: 'text/html; charset=utf-8', css: 'text/css; charset=utf-8',
  js: 'text/javascript; charset=utf-8', json: 'application/manifest+json', png: 'image/png'};
const prefix = '/mi-dinero-365/';
const server = createServer(async (request, response) => {
  const path = new URL(request.url, 'http://localhost').pathname;
  if (path === '/') {
    response.writeHead(302, {Location: prefix}).end();
    return;
  }
  const name = path.slice(prefix.length) || 'index.html';
  if (!path.startsWith(prefix) || !files.has(name)) {
    response.writeHead(404).end();
    return;
  }
  try {
    const body = await readFile(new URL('../' + name, import.meta.url));
    response.writeHead(200, {'Content-Type': mime[name.split('.').at(-1)], 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store'});
    response.end(body);
  } catch {
    response.writeHead(500).end();
  }
});
const port = Number(process.env.MD365_PORT || 4173);
server.listen(port, '127.0.0.1', () => console.log('http://127.0.0.1:' + server.address().port + prefix));

