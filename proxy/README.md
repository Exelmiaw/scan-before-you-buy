# seeker-scan proxy

Tiny zero-dependency Node (>=18) proxy so the CoinGecko Demo key never
ships in the app bundle. App calls this proxy; proxy adds the key header
server-side. CORS is open, GET-only, path-allowlisted (Solana onchain +
simple price only), per-IP rate limit (default 30/min), 60s response cache.

## Run locally

```bash
# set COINGECKO_API_KEY in shell/host env first (never commit it)
node server.js   # or: npm start
curl localhost:8787/health
curl "localhost:8787/onchain/networks/solana/tokens/DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263"
```

No key set = keyless mode: keyless-allowed routes still work, token-specific
onchain routes return CoinGecko's 401 verbatim and the app must fall back
(see ../README.md — GeckoTerminal keyless + Solana RPC covers the full scan).

## Deploy (any free host, pick one)

- **Render** (free web service): New → Web Service → this folder,
  build command: *(none)*, start: `node server.js`, add env
  `COINGECKO_API_KEY`. Free tier sleeps when idle — first demo call may
  take ~30-60s, so pre-warm `/health` before presenting.
- **Railway / Fly.io**: `railway up` / `fly launch` in this folder,
  set the same env var. No Dockerfile needed for Railway (Nixpacks
  detects Node); Fly needs one or use its Node builder.
- **Cloudflare Workers / Vercel functions**: would need a small rewrite
  of server.js to fetch-handler style; do this only if Render sleep
  is a problem.
- **A VPS / home box**: set `COINGECKO_API_KEY` in the environment, run
  `PORT=8787 node server.js` behind any HTTPS reverse proxy.

Then set the app's `EXPO_PUBLIC_PROXY_URL` to the deployed origin, e.g.
`https://seeker-scan-proxy.onrender.com`. If `EXPO_PUBLIC_PROXY_URL` is empty or
the proxy errors/times out (>4s), the app uses the keyless fallback path.
Never put the CoinGecko key in the app, in git, or in this README.

## Env

| Var | Default | Meaning |
|---|---|---|
| `COINGECKO_API_KEY` | *(empty)* | Demo (or Pro) key, server-side only |
| `COINGECKO_PLAN` | `demo` | `demo` → api.coingecko.com + x-cg-demo-api-key; `pro` → pro-api + x-cg-pro-api-key |
| `PORT` | `8787` | listen port (hosts usually inject this) |
| `RATE_LIMIT_PER_MIN` | `30` | per-IP requests/minute |
| `CACHE_TTL_MS` | `60000` | upstream response cache |
