// Scan Before You Buy — CoinGecko proxy (Node >=18, zero dependencies)
// Reads COINGECKO_API_KEY from env only. Never commit a real key.
// If the key is absent the proxy still forwards keyless-allowed endpoints
// (trending/new pools, simple price) and returns upstream 401s verbatim,
// so the app can fall back to its keyless path (GeckoTerminal + Solana RPC).
import http from "node:http";

const PORT = process.env.PORT || 8787;
const API_KEY = process.env.COINGECKO_API_KEY || "";
// Demo keys use x-cg-demo-api-key on api.coingecko.com; Pro keys use
// x-cg-pro-api-key on pro-api.coingecko.com. Set COINGECKO_PLAN=pro if needed.
const PLAN = (process.env.COINGECKO_PLAN || "demo").toLowerCase();
const UPSTREAM =
  PLAN === "pro"
    ? "https://pro-api.coingecko.com/api/v3"
    : "https://api.coingecko.com/api/v3";
const KEY_HEADER = PLAN === "pro" ? "x-cg-pro-api-key" : "x-cg-demo-api-key";

// Allowlist: only the onchain + simple-price routes the app needs.
// Anything else is 403 — this proxy must never become an open relay
// that burns the owner's quota.
const ALLOWED = [
  /^\/onchain\/networks\/solana\/tokens\/[A-Za-z0-9]{32,44}(\/pools|\/info|\/top_holders)?$/,
  /^\/onchain\/networks\/solana\/pools\/[A-Za-z0-9]{32,44}(\/trades|\/ohlcv\/(minute|hour|day))?$/,
  /^\/onchain\/networks\/solana\/(trending_pools|new_pools)$/,
  /^\/onchain\/search\/pools$/,
  /^\/simple\/token_price\/solana$/,
  /^\/ping$/,
];

// Simple per-IP rate limit + tiny in-memory cache (protects Demo quota,
// makes demo repeats instant). Cache is per-instance, best-effort only.
const RATE_LIMIT = Number(process.env.RATE_LIMIT_PER_MIN || 30);
const CACHE_TTL_MS = Number(process.env.CACHE_TTL_MS || 60_000);
const hits = new Map(); // ip -> [timestamps]
const cache = new Map(); // url -> {at, status, body}

function rateLimited(ip) {
  const now = Date.now();
  const arr = (hits.get(ip) || []).filter((t) => now - t < 60_000);
  arr.push(now);
  hits.set(ip, arr);
  return arr.length > RATE_LIMIT;
}

function send(res, status, body, extra = {}) {
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    ...extra,
  });
  res.end(body);
}

const server = http.createServer(async (req, res) => {
  if (req.method === "OPTIONS") return send(res, 204, "");
  const url = new URL(req.url, "http://localhost");

  if (url.pathname === "/" || url.pathname === "/health") {
    return send(
      res,
      200,
      JSON.stringify({ ok: true, keyConfigured: Boolean(API_KEY), plan: PLAN })
    );
  }
  if (req.method !== "GET")
    return send(res, 405, JSON.stringify({ error: "GET only" }));
  if (!ALLOWED.some((re) => re.test(url.pathname)))
    return send(res, 403, JSON.stringify({ error: "path not allowed" }));

  const ip = req.headers["x-forwarded-for"]?.split(",")[0]?.trim() || req.socket.remoteAddress;
  if (rateLimited(ip))
    return send(res, 429, JSON.stringify({ error: "rate limit, retry in a minute" }));

  const cacheKey = url.pathname + url.search;
  const cached = cache.get(cacheKey);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS)
    return send(res, cached.status, cached.body, { "X-Cache": "HIT" });

  try {
    const upstream = await fetch(UPSTREAM + url.pathname + url.search, {
      headers: {
        Accept: "application/json",
        ...(API_KEY ? { [KEY_HEADER]: API_KEY } : {}),
      },
      signal: AbortSignal.timeout(15_000),
    });
    const body = await upstream.text();
    if (upstream.ok) cache.set(cacheKey, { at: Date.now(), status: upstream.status, body });
    return send(res, upstream.status, body, { "X-Cache": "MISS" });
  } catch (e) {
    return send(res, 502, JSON.stringify({ error: "upstream unreachable", detail: String(e?.message || e) }));
  }
});

server.listen(PORT, () =>
  console.log(`seeker-scan proxy on :${PORT} plan=${PLAN} key=${API_KEY ? "set" : "NOT SET (keyless mode)"}`)
);
