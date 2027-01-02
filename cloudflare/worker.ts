import { DurableObject } from 'cloudflare:workers';
import { Container, getContainer } from '@cloudflare/containers';
import { Scores } from '../server/scores';
import { addressOf, FRESH, queryFrom, SCORES, type Outcome, type Query } from '../src/net/score';

// The game server reaches the scores through this.
export { ContainerProxy } from '@cloudflare/containers';

interface Env {
  GAME: DurableObjectNamespace<Game>;
  BOOK: DurableObjectNamespace<Book>;
}

/** The game server from the Dockerfile. It stops after everybody has left, and starts again for the next person. */
export class Game extends Container<Env> {
  defaultPort = 8080;
  sleepAfter = '15m';
  enableInternet = false;
  // Cloudflare writes the real address of the caller into this header. One race needs about a tenth of a processor core.
  envVars = { ROOMS: '5', PROXY_HEADER: 'cf-connecting-ip', SCORES: 'http://scores.game/' };
}
/** This address exists only inside the game server, so nobody else can write down a race. A field of the class would not get through to `Container`. */
Game.outboundByHost = {
  'scores.game': async (request, env) => {
    await (env as Env).BOOK.getByName('all').save((await request.json()) as Outcome);
    return new Response(null, { status: 204 });
  },
};

/** How every race has ended, in a database that Cloudflare keeps. There is one for the whole game. */
export class Book extends DurableObject<Env> {
  private readonly scores = new Scores((sql, ...values) => this.ctx.storage.sql.exec(sql, ...values).toArray());

  save(o: Outcome): void {
    this.scores.save(o, Date.now());
  }

  answer(q: Query): string {
    return JSON.stringify(this.scores.answer(q, Date.now()));
  }
}

/** Everybody who asks the same within half a minute gets the same answer, and the database does not notice. */
async function scores(request: Request, url: URL, env: Env, ctx: ExecutionContext): Promise<Response> {
  if (request.method !== 'GET') return new Response(null, { status: 405 });
  const q = queryFrom(url.searchParams);
  const key = new URL(addressOf(q), url).href;
  const had = await caches.default.match(key);
  if (had) return had;
  const fresh = new Response(await env.BOOK.getByName('all').answer(q), { headers: { 'content-type': 'application/json', 'cache-control': `public, max-age=${FRESH}`, 'x-content-type-options': 'nosniff' } });
  ctx.waitUntil(caches.default.put(key, fresh.clone()));
  return fresh;
}

/** Cloudflare serves the page and the sounds by itself. Only the connections of a race and the leaderboards come here. */
export default {
  fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname === SCORES) return scores(request, url, env, ctx);
    if (url.pathname !== '/ws') return new Response(null, { status: 404 });
    if (request.headers.get('upgrade') !== 'websocket') return new Response(null, { status: 426 });
    // The rooms are in the memory of one server, so everybody has to reach the same one.
    return getContainer(env.GAME).fetch(request);
  },
} satisfies ExportedHandler<Env>;
