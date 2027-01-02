# Putting the game on Cloudflare

Cloudflare serves the page and the sounds. The game server from the `Dockerfile` runs beside it as a
[Container](https://developers.cloudflare.com/containers/), which stops 15 minutes after the last person has left and
starts again when somebody goes online.

The game is on <https://carpocalypse.gamedog.dev>. To put a copy on your own account, change `routes` in `wrangler.jsonc` to your own domain,
or take it out.

## In the browser

1. Containers need the **Workers Paid** plan, which is $5 a month. Turn it on in the
   [Cloudflare dashboard](https://dash.cloudflare.com) under Workers & Pages, Plans.
2. In Workers & Pages choose **Create application**, then **GitHub**, and pick this repository.
3. Type `carpocalypse` as the project name. It has to match the name in `wrangler.jsonc`, or the build fails. Leave the build
   command empty, and the deploy command at `npx wrangler deploy`.
4. Press **Save and Deploy**. When it has finished, the game is on `https://carpocalypse.<your name>.workers.dev`.

The page works at once. Playing online can take a few more minutes the first time, while Cloudflare prepares the server.

From then on every change to `main` goes online by itself. That restarts the server. A race that is on goes on for each person
alone, and everybody meets in the same party and match again afterwards.

## From a computer

With Docker running, `npm ci`, `npx wrangler login` and `npx wrangler deploy` do the same.

## By itself, from GitHub

Every merge into `main` of this repository goes live by itself. GitHub runs the tests, and when they pass it sends the page and the
server to Cloudflare, as `.github/workflows/release.yml` says. Pull requests are only tested. How it went is under Actions on
GitHub, and "Run workflow" there, on `main`, sends it again. So a change that people should try first stays on its branch until then.

It needs two secrets in the repository, under Settings, Secrets and variables, Actions. Until both are there nothing goes out.

- `CLOUDFLARE_API_TOKEN` is a token made from Cloudflare's template "Edit Cloudflare Workers", with the permission to edit
  Containers added, for your account and the zone of your domain.
- `CLOUDFLARE_ACCOUNT_ID` is the number of the account, on the page Workers & Pages.

Use this or the steps in the browser above, and not both, or every change is sent twice. If something is wrong, revert the merge on
GitHub and merge that, and the version before goes live again.

## The leaderboards

`Book` in `worker.ts` keeps how every race has ended, in the [SQLite database](https://developers.cloudflare.com/durable-objects/best-practices/access-durable-objects-storage/) of a Durable Object. The first release with it creates
that by itself. The game server sends the end of a race to `http://scores.game/`, which exists only inside its container, so nobody else can write anything there. Pages read from `/api/scores`, and everybody who asks the same within
half a minute gets the same answer.

Do not take `Book` out of `worker.ts` or its line out of `migrations` in `wrangler.jsonc`. Cloudflare refuses a release without them, because all the races would be lost. Keep both also when you revert the rest.

## What it costs

These are the [prices](https://developers.cloudflare.com/containers/pricing/) of December 2026. The $5 include about 4 hours of
the running server each month. After that an hour costs about 6 cents, and up to 7 cents more when several races are on. The page itself is free. A room that
nobody touches for 30 minutes is closed, so that a forgotten tab does not keep the server awake.

The leaderboards cost nothing extra at first. The $5 include [50 million rows written, 25 billion read and 5 GB](https://developers.cloudflare.com/durable-objects/platform/pricing/) a month, and a race writes fewer than 100 rows.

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
