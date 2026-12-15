// Data layer. NEVER embed an API key in the app bundle.
//
// Source order (see DATA.md, live-tested 2026-12-15, keyless):
//   1. Optional proxy (EXPO_PUBLIC_PROXY_URL / EXPO_PUBLIC_PROXY_BASE_URL):
//      your own server that holds the CoinGecko key server-side and mirrors
//      the GeckoTerminal/CoinGecko-onchain paths, e.g.
//        EXPO_PUBLIC_PROXY_URL=https://your-proxy.example.com/geckoterminal
//        -> GET {proxy}/networks/solana/tokens/{mint}
//   2. Keyless fallback: GeckoTerminal public API (CoinGecko's onchain
//      product, same JSON:API field names) + Solana public RPC.
// Any proxy error/timeout/401 falls back to (2) — a scan never hard-fails
// because the proxy is absent. CoinGecko token-specific onchain endpoints
// are NOT keyless (401), so they are only ever reached through the proxy;
// the keyless CoinGecko extra used here is simple/token_price only.
//
// Honesty rules enforced in judge():
//   - authority null/unknown is NEVER green (RPC is source of truth;
//     GeckoTerminal /info null means "unknown", not "revoked")
//   - is_honeypot "unknown" is grey "unknown", never "not a honeypot"
//   - a brand-new token can never score green ("insufficient data" is a
//     first-class amber state)
//   - every check shows its raw value + threshold; the verdict is a risk
//     summary, not financial advice and not a safety guarantee.
const PROXY = (
  process.env.EXPO_PUBLIC_PROXY_URL ||
  process.env.EXPO_PUBLIC_PROXY_BASE_URL ||
  ''
).replace(/\/$/, '');
const GT = 'https://api.geckoterminal.com/api/v2';
const CG = 'https://api.coingecko.com/api/v3';
const RPC = process.env.EXPO_PUBLIC_SOLANA_RPC || 'https://api.mainnet-beta.solana.com';
const TIMEOUT_MS = 12000;

export type Authority = 'revoked' | 'active' | 'unknown';
export type CheckStatus = 'green' | 'amber' | 'red' | 'grey';
export type Check = {
  id: string;
  label: string;
  status: CheckStatus;
  /** Raw observed value, exactly as shown to the user. */
  raw: string;
  /** Threshold the raw value was judged against. */
  threshold: string;
  detail: string;
};

export type ScanResult = {
  mint: string; name?: string; symbol?: string; imageUrl?: string;
  coingeckoCoinId?: string; coingeckoListed?: boolean; coingeckoPriceUsd?: number;
  priceUsd?: number;
  /** Sum of reserve_in_usd across the top-3 pools (top pool alone understates blue-chips). */
  liquidityUsd?: number; topPoolLiquidityUsd?: number;
  fdvUsd?: number; marketCapUsd?: number;
  poolAddress?: string; poolName?: string; poolCreatedAt?: string; poolAgeDays?: number;
  buys24h?: number; sells24h?: number; uniqueTraders24h?: number;
  volume24hUsd?: number; priceChange24h?: number;
  mintAuthority: Authority; freezeAuthority: Authority;
  /** What GeckoTerminal /info reported ("no" | "yes" | null=unknown). Display only; RPC decides. */
  gtMintAuthority?: string | null; gtFreezeAuthority?: string | null;
  holderCount?: number;
  top10Pct?: number; holders11to20Pct?: number; holders21to40Pct?: number; holdersRestPct?: number;
  holdersUpdatedAt?: string;
  gtScore?: number; gtScoreDetails?: Record<string, number>; gtVerified?: boolean;
  isHoneypot?: string; // "yes" | "no" | "unknown" | undefined
  developerHoldingPct?: number;
  launchpadGraduationPct?: number; launchpadCompleted?: boolean;
  isNewToken: boolean;
  checks: Check[];
  verdict: 'Safe' | 'Caution' | 'Danger' | 'Unknown';
  reasons: string[]; warnings: string[]; fetchedAt: string; source: string;
};

// ---- small helpers -------------------------------------------------------
const num = (v: unknown): number | undefined => {
  if (v === null || v === undefined || v === '') return undefined;
  const n = typeof v === 'number' ? v : parseFloat(String(v));
  return Number.isFinite(n) ? n : undefined;
};
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

async function fetchJsonOnce(url: string, init?: RequestInit): Promise<any> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const r = await fetch(url, { ...init, signal: ctrl.signal, headers: { accept: 'application/json', ...(init?.headers || {}) } });
    if (!r.ok) { const e: any = new Error(`HTTP ${r.status}`); e.status = r.status; throw e; }
    return await r.json();
  } finally { clearTimeout(t); }
}
async function fetchJson(url: string, init?: RequestInit): Promise<any> {
  try { return await fetchJsonOnce(url, init); }
  catch (e: any) {
    if (e?.status === 429) { await sleep(1500); return fetchJsonOnce(url, init); } // one backoff retry
    throw e;
  }
}

/** Proxy first (if configured), keyless GeckoTerminal on any failure. */
async function gtGet(path: string, warnings: string[]): Promise<any> {
  if (PROXY) {
    try { return await fetchJson(`${PROXY}${path}`); }
    catch (e: any) { warnings.push(`Proxy unavailable (${e?.message || 'error'}) — used keyless GeckoTerminal fallback.`); }
  }
  return fetchJson(`${GT}${path}`);
}

async function rpc(method: string, params: unknown[]): Promise<any> {
  const j = await fetchJson(RPC, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  if (j?.error) throw new Error(j.error.message || 'RPC error');
  return j?.result;
}

// Session cache per mint: keyless rate limits are shared/IP-based.
const cache = new Map<string, ScanResult>();

export async function scanToken(rawMint: string, opts?: { force?: boolean }): Promise<ScanResult> {
  const mint = rawMint.trim();
  if (!opts?.force && cache.has(mint)) return cache.get(mint)!;
  const warnings: string[] = [];

  // 1) CoinGecko onchain (GeckoTerminal / proxy): token, pools, /info.
  //    /info carries holders distribution, gt_score, honeypot, dev holding.
  const [tokenR, poolsR, infoR] = await Promise.allSettled([
    gtGet(`/networks/solana/tokens/${mint}`, warnings),
    gtGet(`/networks/solana/tokens/${mint}/pools?page=1`, warnings),
    gtGet(`/networks/solana/tokens/${mint}/info`, warnings),
  ]);
  const token = tokenR.status === 'fulfilled' ? tokenR.value?.data?.attributes : undefined;
  if (tokenR.status === 'rejected') warnings.push(`CoinGecko onchain token lookup unavailable (${tokenR.reason?.message || 'error'}).`);
  const pools: any[] = poolsR.status === 'fulfilled' ? (poolsR.value?.data || []) : [];
  if (poolsR.status === 'rejected') warnings.push(`Pool data unavailable (${poolsR.reason?.message || 'error'}).`);
  const info = infoR.status === 'fulfilled' ? infoR.value?.data?.attributes : undefined;
  if (infoR.status === 'rejected') warnings.push(`Holder/score info unavailable (${infoR.reason?.message || 'error'}).`);

  const pool = pools[0]?.attributes; // highest-liquidity pool first
  const topPoolLiquidityUsd = num(pool?.reserve_in_usd);
  const liquidityUsd = pools.length
    ? pools.slice(0, 3).reduce((a, p) => a + (num(p?.attributes?.reserve_in_usd) ?? 0), 0) || undefined
    : undefined;

  // 2) Authorities: Solana RPC getAccountInfo jsonParsed is source of truth.
  //    null = revoked, non-null = still active, RPC failure = unknown (amber).
  //    NOTE: getTokenLargestAccounts is deliberately NOT used (429-prone on
  //    public RPC); holder concentration comes from /info distribution.
  let mintAuthority: Authority = 'unknown';
  let freezeAuthority: Authority = 'unknown';
  try {
    const acc = await rpc('getAccountInfo', [mint, { encoding: 'jsonParsed' }]);
    const parsed = acc?.value?.data?.parsed?.info;
    if (!acc?.value) warnings.push('Mint account not found on Solana mainnet — check the address.');
    else if (parsed && ('mintAuthority' in parsed || 'freezeAuthority' in parsed)) {
      mintAuthority = parsed.mintAuthority ? 'active' : 'revoked';
      freezeAuthority = parsed.freezeAuthority ? 'active' : 'revoked';
      if (mint === 'So11111111111111111111111111111111111111112')
        warnings.push('Wrapped SOL is a special case (supply 0) — authority checks do not score it like a normal token.');
    } else warnings.push('Mint account is not a parsed SPL mint — authority unknown.');
  } catch (e: any) {
    warnings.push(`Authority check unavailable (${e?.message || 'RPC error'}) — treated as unknown, not safe.`);
  }

  // 3) CoinGecko keyless extra: simple/token_price (listed tokens only).
  let coingeckoListed: boolean | undefined;
  let coingeckoPriceUsd: number | undefined;
  try {
    const cg = await fetchJson(
      `${CG}/simple/token_price/solana?contract_addresses=${mint}&vs_currencies=usd&include_market_cap=true&include_24hr_vol=true&include_24hr_change=true&include_last_updated_at=true`);
    const row = cg?.[mint];
    coingeckoListed = !!row;
    coingeckoPriceUsd = num(row?.usd);
  } catch { /* cross-check only; absence is not a warning */ }

  const created = pool?.pool_created_at as string | undefined;
  const poolAgeDays = created ? Math.max(0, (Date.now() - new Date(created).getTime()) / 86400000) : undefined;
  const tx = pool?.transactions?.h24;
  const dist = info?.holders?.distribution_percentage;
  const holderCount = num(info?.holders?.count);
  const gtScore = num(info?.gt_score);
  // Brand-new = young top pool, or no holder data yet, or still on a
  // bonding curve. Such a token must never score green.
  const isNewToken =
    (poolAgeDays !== undefined && poolAgeDays < 1) ||
    holderCount === undefined ||
    (info?.launchpad_details && info.launchpad_details.completed === false);

  const r: ScanResult = {
    mint, name: token?.name, symbol: token?.symbol, imageUrl: token?.image_url,
    coingeckoCoinId: token?.coingecko_coin_id || undefined,
    coingeckoListed, coingeckoPriceUsd,
    priceUsd: num(token?.price_usd ?? pool?.base_token_price_usd),
    liquidityUsd, topPoolLiquidityUsd,
    fdvUsd: num(token?.fdv_usd ?? pool?.fdv_usd),
    marketCapUsd: num(token?.market_cap_usd ?? pool?.market_cap_usd),
    poolAddress: pool?.address, poolName: pool?.name, poolCreatedAt: created, poolAgeDays,
    buys24h: num(tx?.buys), sells24h: num(tx?.sells), uniqueTraders24h: num(tx?.unique_traders),
    volume24hUsd: num(token?.volume_usd?.h24 ?? pool?.volume_usd?.h24),
    priceChange24h: num(pool?.price_change_percentage?.h24),
    mintAuthority, freezeAuthority,
    gtMintAuthority: info?.mint_authority ?? null,
    gtFreezeAuthority: info?.freeze_authority ?? null,
    holderCount,
    top10Pct: num(dist?.top_10),
    holders11to20Pct: num(dist?.['11_20']),
    holders21to40Pct: num(dist?.['21_40']),
    holdersRestPct: num(dist?.rest),
    holdersUpdatedAt: info?.holders?.last_updated,
    gtScore,
    gtScoreDetails: info?.gt_score_details || undefined,
    gtVerified: typeof info?.gt_verified === 'boolean' ? info.gt_verified : undefined,
    isHoneypot: typeof info?.is_honeypot === 'string' ? info.is_honeypot : undefined,
    developerHoldingPct: num(info?.developer_holding_percentage),
    launchpadGraduationPct: num(info?.launchpad_details?.graduation_percentage),
    launchpadCompleted: typeof info?.launchpad_details?.completed === 'boolean'
      ? info.launchpad_details.completed : undefined,
    isNewToken,
    checks: [], verdict: 'Unknown', reasons: [], warnings,
    fetchedAt: new Date().toISOString(),
    source: PROXY
      ? 'CoinGecko onchain via configured proxy (keyless GeckoTerminal fallback) + Solana RPC'
      : 'CoinGecko onchain (GeckoTerminal public API) + Solana RPC',
  };
  Object.assign(r, judge(r));
  cache.set(mint, r);
  return r;
}

// ---- judge: transparent checks, raw value + threshold on every line ------
type JudgeInput = Omit<ScanResult, 'verdict' | 'reasons' | 'checks'>;
export function judge(r: JudgeInput): { verdict: ScanResult['verdict']; reasons: string[]; checks: Check[] } {
  const checks: Check[] = [];
  const add = (c: Check) => { checks.push(c); };

  const authCheck = (id: string, label: string, a: Authority, gt: string | null | undefined, activeDetail: string) => {
    if (a === 'revoked') add({ id, label, status: 'green', raw: 'revoked (RPC null)', threshold: 'revoked', detail: `${label} revoked — verified on-chain via Solana RPC.` });
    else if (a === 'active') add({ id, label, status: 'red', raw: 'still active (RPC non-null)', threshold: 'revoked', detail: activeDetail });
    else add({ id, label, status: 'amber', raw: `unknown${gt ? ` (GeckoTerminal reports "${gt}", unverified)` : ' (GeckoTerminal: null = unknown)'}`,
      threshold: 'revoked, verified by RPC', detail: `${label} could not be verified — unknown is not safe.` });
  };
  authCheck('mint-authority', 'Mint authority', r.mintAuthority, r.gtMintAuthority,
    'Mint authority is still active — supply can be inflated.');
  authCheck('freeze-authority', 'Freeze authority', r.freezeAuthority, r.gtFreezeAuthority,
    'Freeze authority is active — your tokens could be frozen.');

  if (r.liquidityUsd !== undefined) {
    const s: CheckStatus = r.liquidityUsd > 100000 ? 'green' : r.liquidityUsd >= 10000 ? 'amber' : 'red';
    add({ id: 'liquidity', label: 'Liquidity (top-3 pools)', status: s, raw: fmtUsd(r.liquidityUsd),
      threshold: 'green > $100K · amber $10K–$100K · red < $10K',
      detail: s === 'red' ? 'Very thin liquidity — selling may be hard or impossible.'
        : s === 'amber' ? 'Modest liquidity — expect slippage on larger trades.' : 'Healthy liquidity across top pools.' });
  } else add({ id: 'liquidity', label: 'Liquidity (top-3 pools)', status: 'amber', raw: 'unavailable',
    threshold: 'green > $100K · amber $10K–$100K · red < $10K', detail: 'No pool reserve data — insufficient data, not safe.' });

  if (r.poolAgeDays !== undefined) {
    const s: CheckStatus = r.poolAgeDays > 30 ? 'green' : r.poolAgeDays >= 1 ? 'amber' : 'red';
    add({ id: 'pool-age', label: 'Top pool age', status: s,
      raw: r.poolAgeDays < 1 ? `${(r.poolAgeDays * 24).toFixed(1)} hours` : `${Math.floor(r.poolAgeDays)} days`,
      threshold: 'green > 30d · amber 1–30d · red < 24h',
      detail: s === 'red' ? 'Top pool is less than a day old — brand new, extra risk.'
        : s === 'amber' ? 'Top pool is still young.' : 'Top pool has existed for over a month. (Pool age ≠ token age.)' });
  } else add({ id: 'pool-age', label: 'Top pool age', status: 'amber', raw: 'unavailable',
    threshold: 'green > 30d · amber 1–30d · red < 24h', detail: 'No pool creation time — insufficient data.' });

  if (r.top10Pct !== undefined) {
    const s: CheckStatus = r.top10Pct < 30 ? 'green' : r.top10Pct <= 60 ? 'amber' : 'red';
    add({ id: 'holder-concentration', label: 'Top-10 holder concentration', status: s,
      raw: `${r.top10Pct.toFixed(1)}%${r.holdersRestPct !== undefined ? ` (rest ${r.holdersRestPct.toFixed(1)}%)` : ''}`,
      threshold: 'green < 30% · amber 30–60% · red > 60%',
      detail: s === 'red' ? 'Top 10 holders control most of the supply — a few wallets can crash the price.'
        : s === 'amber' ? 'Top 10 holders hold a large share.' : 'Holder distribution is reasonably spread.' });
  } else add({ id: 'holder-concentration', label: 'Top-10 holder concentration', status: 'amber', raw: 'insufficient data',
    threshold: 'green < 30% · amber 30–60% · red > 60%',
    detail: 'Holder distribution not available yet (common for new tokens) — insufficient data, not safe.' });

  if (r.holderCount !== undefined) {
    const s: CheckStatus = r.holderCount > 10000 ? 'green' : r.holderCount >= 1000 ? 'amber' : 'red';
    add({ id: 'holder-count', label: 'Holder count', status: s, raw: r.holderCount.toLocaleString('en-US'),
      threshold: 'green > 10,000 · amber 1,000–10,000 · red < 1,000',
      detail: s === 'green' ? 'Many holders.' : s === 'amber' ? 'Still a small holder base.' : 'Very few holders.' });
  } else add({ id: 'holder-count', label: 'Holder count', status: 'amber', raw: 'insufficient data',
    threshold: 'green > 10,000 · amber 1,000–10,000 · red < 1,000', detail: 'Holder count not available yet — insufficient data.' });

  if (r.gtScore !== undefined) {
    const s: CheckStatus = r.gtScore >= 70 ? 'green' : r.gtScore >= 40 ? 'amber' : 'red';
    const d = r.gtScoreDetails
      ? ` (pool ${fmtScore(r.gtScoreDetails.pool)} · tx ${fmtScore(r.gtScoreDetails.transaction)} · creation ${fmtScore(r.gtScoreDetails.creation)} · info ${fmtScore(r.gtScoreDetails.info)} · holders ${fmtScore(r.gtScoreDetails.holders)})` : '';
    add({ id: 'gt-score', label: 'GeckoTerminal score (gt_score)', status: s, raw: `${r.gtScore.toFixed(1)} / 100${d}`,
      threshold: 'green ≥ 70 · amber 40–70 · red < 40',
      detail: `GeckoTerminal trust score${r.gtVerified ? ', verified token' : ', not verified'}. A summary input, not a guarantee.` });
  } else add({ id: 'gt-score', label: 'GeckoTerminal score (gt_score)', status: 'amber', raw: 'unavailable',
    threshold: 'green ≥ 70 · amber 40–70 · red < 40', detail: 'No gt_score available — insufficient data.' });

  // Honeypot: only an explicit "yes" is red; "unknown" stays grey, never green.
  if (r.isHoneypot === 'yes') add({ id: 'honeypot', label: 'Honeypot', status: 'red', raw: 'yes',
    threshold: '"yes" = red · "unknown" = grey, never safe', detail: 'Flagged as a honeypot — you may be unable to sell.' });
  else if (r.isHoneypot === 'no') add({ id: 'honeypot', label: 'Honeypot', status: 'green', raw: 'reported "no"',
    threshold: '"yes" = red · "unknown" = grey, never safe', detail: 'Provider reports no honeypot flag. Still check sell pressure below.' });
  else add({ id: 'honeypot', label: 'Honeypot', status: 'grey', raw: 'unknown',
    threshold: '"yes" = red · "unknown" = grey, never safe',
    detail: 'Honeypot status unknown — this is NOT proof you can sell. We do not claim honeypot detection.' });

  if (r.developerHoldingPct !== undefined) {
    const s: CheckStatus = r.developerHoldingPct <= 0 ? 'green' : r.developerHoldingPct <= 20 ? 'amber' : 'red';
    add({ id: 'dev-holding', label: 'Developer holding', status: s, raw: `${r.developerHoldingPct.toFixed(2)}%`,
      threshold: 'green 0% · amber > 0–20% · red > 20%',
      detail: s === 'green' ? 'Developer holds none of the supply (per provider).'
        : s === 'red' ? 'Developer holds a large share of supply.' : 'Developer holds some supply.' });
  }

  if (r.launchpadCompleted === false) add({ id: 'launchpad', label: 'Launchpad', status: 'amber',
    raw: `not graduated${r.launchpadGraduationPct !== undefined ? ` (${r.launchpadGraduationPct.toFixed(1)}%)` : ''}`,
    threshold: 'graduated = normal pool · not graduated = amber',
    detail: 'Still on the bonding curve — price/liquidity behave differently and most such tokens never graduate.' });

  if (r.buys24h !== undefined && r.sells24h !== undefined) {
    const total = r.buys24h + r.sells24h;
    if (total === 0) add({ id: 'flow', label: '24h buy/sell flow', status: 'red', raw: '0 buys / 0 sells',
      threshold: 'near-zero trades = red · sells > 2× buys = amber',
      detail: 'No trades in 24h on the top pool — dead or illiquid.' });
    else {
      const s: CheckStatus = r.sells24h > 2 * Math.max(1, r.buys24h) ? 'amber' : 'green';
      add({ id: 'flow', label: '24h buy/sell flow (sell-pressure heuristic)', status: s,
        raw: `${r.buys24h} buys / ${r.sells24h} sells (${Math.round((r.sells24h / total) * 100)}% sells)`,
        threshold: 'sells > 2× buys = amber · near-zero trades = red',
        detail: s === 'amber' ? 'Sell pressure is high relative to buys.' : 'Buy/sell flow is not one-sided.' });
    }
  }

  if (r.volume24hUsd !== undefined && r.marketCapUsd) {
    const ratio = (r.volume24hUsd / r.marketCapUsd) * 100;
    const s: CheckStatus = ratio < 0.1 ? 'red' : ratio > 500 ? 'amber' : 'green';
    add({ id: 'volume', label: '24h volume vs market cap', status: s,
      raw: `${fmtUsd(r.volume24hUsd)} (${ratio.toFixed(1)}% of mcap)`,
      threshold: '0.1–500% normal · ~0% red (dead) · > 500% amber (wash-trade smell)',
      detail: s === 'red' ? 'Almost no volume relative to market cap.' : s === 'amber' ? 'Volume is extreme relative to market cap.' : 'Volume looks proportionate.' });
  }

  if (r.fdvUsd !== undefined && r.marketCapUsd && r.fdvUsd / r.marketCapUsd > 2) {
    const ratio = r.fdvUsd / r.marketCapUsd;
    add({ id: 'fdv', label: 'FDV vs market cap', status: 'amber',
      raw: `FDV ${fmtUsd(r.fdvUsd)} vs mcap ${fmtUsd(r.marketCapUsd)} (${ratio.toFixed(1)}×)`,
      threshold: 'FDV ≈ mcap green · FDV ≫ mcap amber',
      detail: 'Large unlock overhang: fully diluted value far exceeds current market cap.' });
  }

  if (r.coingeckoListed !== undefined) add({ id: 'coingecko', label: 'CoinGecko listing', status: r.coingeckoListed ? 'green' : 'amber',
    raw: r.coingeckoListed ? `listed${r.coingeckoPriceUsd !== undefined ? `, ${fmtUsd(r.coingeckoPriceUsd)}` : ''}` : 'not listed / no price',
    threshold: 'listed = green info · unlisted = amber (not red alone)',
    detail: r.coingeckoListed ? 'CoinGecko tracks this token (simple/token_price).' : 'Not tracked by CoinGecko yet — common for new tokens, extra caution.' });

  // ---- verdict: summary of checks, with hard floors ----------------------
  const reds = checks.filter((c) => c.status === 'red');
  const ambers = checks.filter((c) => c.status === 'amber');
  const greens = checks.filter((c) => c.status === 'green');
  const reasons = checks.map((c) => `${c.label}: ${c.raw} — ${c.detail}`);
  if (greens.length === 0 && reds.length === 0)
    return { verdict: 'Unknown', reasons: ['Not enough live data to judge — do not buy on this alone.', ...reasons], checks };
  let verdict: ScanResult['verdict'] =
    reds.length >= 2 || reds.some((c) => c.id === 'honeypot') ? 'Danger'
    : reds.length === 1 || ambers.length > 0 ? 'Caution'
    : 'Safe';
  // Hard floors: new token / unknown authority / unknown honeypot can
  // never be green. (Provider returns is_honeypot "unknown" for most
  // tokens incl. BONK, so "Lower risk" is intentionally hard to reach.)
  if (verdict === 'Safe' && (r.isNewToken || r.mintAuthority !== 'revoked' || r.freezeAuthority !== 'revoked' || r.isHoneypot !== 'no'))
    verdict = 'Caution';
  if (r.isNewToken) reasons.unshift('Brand-new / insufficient-data token — it can never score green here. Treat as high risk until holder and pool data exist.');
  return { verdict, reasons, checks };
}

const fmtScore = (n?: number) => (n === undefined ? '—' : n.toFixed(0));
export const fmtUsd = (n?: number) => n === undefined ? 'Unavailable'
  : n >= 1e9 ? `$${(n / 1e9).toFixed(2)}B` : n >= 1e6 ? `$${(n / 1e6).toFixed(2)}M`
  : n >= 1e3 ? `$${(n / 1e3).toFixed(1)}K` : n >= 0.01 ? `$${n.toFixed(2)}` : `$${n.toPrecision(3)}`;
