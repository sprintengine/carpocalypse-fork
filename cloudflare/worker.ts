import { Container, getContainer } from '@cloudflare/containers';

interface Env {
  GAME: DurableObjectNamespace<Game>;
}

/** The game server from the Dockerfile. It stops after everybody has left, and starts again for the next person. */
export class Game extends Container<Env> {
  defaultPort = 8080;
  sleepAfter = '15m';
  enableInternet = false;
  // Cloudflare writes the real address of the caller into this header. One race needs about a tenth of a processor core.
  envVars = { ROOMS: '5', PROXY_HEADER: 'cf-connecting-ip' };
}

/** Cloudflare serves the page and the sounds by itself. Only the connections of a race come here. */
export default {
  fetch(request, env) {
    if (new URL(request.url).pathname !== '/ws') return new Response(null, { status: 404 });
    if (request.headers.get('upgrade') !== 'websocket') return new Response(null, { status: 426 });
    // The rooms are in the memory of one server, so everybody has to reach the same one.
    return getContainer(env.GAME).fetch(request);
  },
} satisfies ExportedHandler<Env>;
