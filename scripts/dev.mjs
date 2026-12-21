// Máy chủ chạy thử ở máy: phục vụ public/ và /api/room giống trên Vercel.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import handler from '../api/room.js';

const root = fileURLToPath(new URL('../public', import.meta.url));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.mp3': 'audio/mpeg' };
const port = process.env.PORT || 3000;

createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/api/room') {
    let raw = '';
    for await (const c of req) raw += c;
    req.query = Object.fromEntries(url.searchParams);
    try { req.body = raw ? JSON.parse(raw) : {}; } catch { req.body = {}; }
    res.status = s => { res.statusCode = s; return res; };
    res.json = o => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(o)); };
    return handler(req, res);
  }
  try {
    const file = join(root, normalize(url.pathname === '/' ? '/index.html' : url.pathname));
    if (!file.startsWith(root)) throw new Error('ngoài public');
    const data = await readFile(file);
    res.setHeader('content-type', (TYPES[extname(file)] || 'application/octet-stream') + '; charset=utf-8');
    res.end(data);
  } catch {
    res.statusCode = 404;
    res.end('404');
  }
}).listen(port, () => console.log('http://localhost:' + port));
