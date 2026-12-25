# Putting the game on Cloudflare

Cloudflare serves the page and the sounds. The game server from the `Dockerfile` runs beside it as a
[Container](https://developers.cloudflare.com/containers/), which stops 15 minutes after the last person has left and
starts again when somebody presses Play online.

The game is on <https://carpocalypse.gamedog.dev>. To put a copy on your own account, change `routes` in `wrangler.jsonc` to your own domain,
or take it out.

## In the browser

1. Containers need the **Workers Paid** plan, which is $5 a month. Turn it on in the
   [Cloudflare dashboard](https://dash.cloudflare.com) under Workers & Pages, Plans.
2. In Workers & Pages choose **Create application**, then **GitHub**, and pick this repository.
3. Type `carpocalypse` as the project name. It has to match the name in `wrangler.jsonc`, or the build fails. Leave the build
   command empty, and the deploy command at `npx wrangler deploy`.
4. Press **Save and Deploy**. When it has finished, the game is on `https://carpocalypse.<your name>.workers.dev`.

The page works at once. Play online can take a few more minutes the first time, while Cloudflare prepares the server.

From then on every change to `main` goes online by itself. That restarts the server. A race that is on goes on for each person
alone, and everybody meets in the same party and match again afterwards.

## From a computer

With Docker running, `npm ci`, `npx wrangler login` and `npx wrangler deploy` do the same.

## What it costs

These are the [prices](https://developers.cloudflare.com/containers/pricing/) of December 2026. The $5 include about 4 hours of
the running server each month. After that an hour costs about 6 cents, and up to 7 cents more when several races are on. The page itself is free. A room that
nobody touches for 30 minutes is closed, so that a forgotten tab does not keep the server awake.

`instance_type` in `wrangler.jsonc` is the size of the server, and `ROOMS` in `worker.ts` is how many races may run at once. Parties without a race cost nearly nothing and do not count.

## Without paying

Any computer that stays on can be the server, and a
[quick tunnel](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/) gives it an address without an account.
Install `cloudflared`, then:

```bash
npm ci && npm run build
PROXY_HEADER=cf-connecting-ip npm start
cloudflared tunnel --url http://127.0.0.1:8792   # in a second window
```

The address changes each time, and Cloudflare promises nothing about how long it stays up.
