# Vinq relay (Cloudflare Worker)

Several Indian ISPs (Jio, Airtel, ACT) block `*.supabase.co`, so the app shows
"Unable to resolve host". The app talks to this relay instead and the relay forwards to
Supabase. It costs nothing (Cloudflare Workers free tier: 100,000 requests/day), stores nothing,
and only forwards Supabase's API paths (`/rest/v1`, `/auth/v1`, `/storage/v1`, `/realtime/v1`,
`/functions/v1`, `/graphql/v1`).

## Deploy: no command line (dashboard)

1. Sign up free at https://dash.cloudflare.com/sign-up.
2. **Workers & Pages → Create → Create Worker** → name it `vinq-relay` → **Deploy**.
3. **Edit code** → delete everything → paste the whole of `relay/worker.js` → **Deploy**.
4. Worker → **Settings → Variables and Secrets → Add** → Type *Text*, name `SUPABASE_URL`,
   value `https://swjjkryldavijgohiphy.supabase.co` → **Deploy**.
5. Copy the Worker address, e.g. `https://vinq-relay.<your-name>.workers.dev`, and open
   `<that address>/health` on your phone **with Wi-Fi/mobile data you normally use**: it should say `ok`.

## Deploy: command line

```
cd relay
npx wrangler login
npx wrangler deploy
```

## Point the app at it

In `.env`:

```
EXPO_PUBLIC_SUPABASE_URL=https://vinq-relay.<your-name>.workers.dev
```

(keep the same `EXPO_PUBLIC_SUPABASE_ANON_KEY`), then `npx expo start --clear`. For store builds,
set the same value as an EAS environment variable. Everyone is signed out once after the switch.

Steam linking: in Supabase → Edge Functions → Secrets add `VINQ_PUBLIC_API_URL` = the relay address,
so Steam sends the browser back through the relay.

## Known limits

- **workers.dev** may itself be blocked by some ISPs. A cheap custom domain (Worker → Settings →
  Domains & Routes) is the most reliable option for launch.
- **Discord/Google sign-in** finishes on `*.supabase.co/auth/v1/callback` in the browser, which the
  relay can't change on the free Supabase plan; players on blocking ISPs should use email sign-in
  until the block lifts (or Supabase's paid custom domain is added).
- Supabase sees Cloudflare's address, so its per-IP sign-in limits apply to the relay as a whole.

Tests: `node --test relay/worker.test.mjs`
