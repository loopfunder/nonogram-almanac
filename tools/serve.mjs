// Serve the Pages assets locally, including its freshly built picture index.
import { createServer } from 'node:http';
import { readFile, readdir } from 'node:fs/promises';
import { extname } from 'node:path';

const root = new URL('../', import.meta.url);
const paths = new Set(['index.html', 'LICENSE', 'LICENSE-PICTURES', 'NOTICE']);
for (const dir of ['src', 'pictures', 'thumbs', 'shots']) {
  for (const file of await readdir(new URL(dir + '/', root), { withFileTypes: true })) {
    if (file.isFile() && !file.name.startsWith('.')) paths.add(dir + '/' + file.name);
  }
}
const mime = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.jpg': 'image/jpeg' };
createServer(async (req, res) => {
  const path = req.url.split('?')[0].slice(1) || 'index.html';
  if (paths.has(path)) {
    try {
      const bytes = await readFile(new URL(path, root));
      res.writeHead(200, { 'Content-Type': mime[extname(path)] ?? 'text/plain' });
      res.end(bytes);
      return;
    } catch { /* The file may have been removed since startup. */ }
  }
  res.writeHead(404).end();
}).listen(8080, '127.0.0.1', () => console.log('Serving the almanac at http://127.0.0.1:8080/'));
