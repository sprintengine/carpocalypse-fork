import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { networkInterfaces } from 'node:os';
import { extname, join, normalize, sep } from 'node:path';
import { promisify } from 'node:util';
import { gzip } from 'node:zlib';
import { initPhysics, Race } from '../src/sim/race';
import { MAP_IDS, trackOf } from '../src/sim/maps';
import { FRESH, SCORES } from '../src/net/score';
import { openBook } from './book';
import { teach } from './brains';
import { Door } from './door';

const PORT = Number(process.env.PORT ?? 8792);
/** Lets everybody on the same network in. */
const LAN = process.argv.includes('--lan');
const HOST = process.env.HOST ?? (LAN ? '0.0.0.0' : '127.0.0.1');
const FILES = join(process.cwd(), 'dist');
/** How many races may run at once. */
const ROOMS = Number(process.env.ROOMS ?? 20);

/** Where the ends of all races are kept: a file, or the address of whoever does that. */
const book = openBook(process.env.SCORES ?? 'scores.db');

await initPhysics();

// The game itself is a few plain files.
const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.woff2': 'font/woff2', '.mp3': 'audio/mpeg', '.webp': 'image/webp', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const packed = new Map<string, Buffer>();
const web = createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? '/', 'http://x');
    if (url.pathname === SCORES && book.answer && req.method === 'GET') {
      // When this fails nothing has been sent yet, and it can still say so.
      const body = JSON.stringify(book.answer(url.searchParams));
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': `max-age=${FRESH}`, 'x-content-type-options': 'nosniff' });
      return void res.end(body);
    }
    const path = normalize(decodeURIComponent(url.pathname));
    const file = join(FILES, path === sep ? 'index.html' : path);
    if (!file.startsWith(FILES + sep)) throw new Error('outside');
    const type = TYPES[extname(file)];
    if (!type) throw new Error('unknown');
    // Only the files in `assets` have names that change with their contents.
    const page = !file.startsWith(join(FILES, 'assets') + sep);
    // Sounds and fonts are packed already.
    const small = /\.(html|js|css|wasm)$/.test(file) && /\bgzip\b/.test(String(req.headers['accept-encoding']));
    let body = small && !page ? packed.get(file) : undefined;
    if (!body) {
      body = await readFile(file);
      if (small) body = await promisify(gzip)(body);
      if (small && !page) packed.set(file, body);
    }
    res.writeHead(200, {
      'content-type': type, 'cache-control': page ? 'no-cache' : 'public, max-age=31536000, immutable', 'x-content-type-options': 'nosniff',
      vary: 'accept-encoding', ...(small ? { 'content-encoding': 'gzip' } : {}),
    });
    res.end(req.method === 'HEAD' ? undefined : body);
  } catch {
    res.writeHead(404).end();
  }
});

const door = new Door(web, { races: ROOMS, teach, score: book.save, proxy: process.env.PROXY_HEADER?.toLowerCase() });
setInterval(() => door.tick(), 8);

web.listen(PORT, HOST, () => {
  const near = LAN ? Object.values(networkInterfaces()).flatMap((all) => all ?? []).filter((a) => a.family === 'IPv4' && !a.internal && /^(10|172|192)\./.test(a.address)) : [];
  if (near.length) console.log(`Everybody on this network can play at\n${near.map((a) => `  http://${a.address}:${PORT}`).join('\n')}`);
  else console.log(`Carpocalypse is on http://${HOST}:${PORT}`);
  // The maps take a moment to build. People can come in and pick a vehicle while that happens, one map at a time.
  const ids = [...MAP_IDS];
  const next = (): void => {
    const id = ids.shift();
    if (!id) return;
    new Race(trackOf(id), []).dispose();
    setTimeout(next, 50);
  };
  setTimeout(next, 50);
});
for (const s of ['SIGINT', 'SIGTERM'] as const) {
  process.on(s, () => {
    door.close();
    setTimeout(() => process.exit(0), 300);
  });
}
