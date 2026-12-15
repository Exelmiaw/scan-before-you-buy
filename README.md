# Scan Before You Buy

Paste a Solana mint. Get a plain-language risk verdict from live
CoinGecko onchain data — before you trade, on your Seeker.

A Solana Seeker app that checks a token's liquidity, mint/freeze
authorities, holder concentration and sell pressure using live CoinGecko
onchain data plus Solana RPC, then explains the risk in plain language
with a traffic-light verdict. Every check is shown with its **raw value
and threshold**, so the verdict is auditable, not a black-box score.
Heuristic, not financial advice, not a safety guarantee.

![Home](screenshots/01-home.png) ![BONK result](screenshots/02-bonk-result.png) ![New token](screenshots/03-new-token-danger.png)

> Screenshots are **design mockups** rendered at 390×844 (real bundled
> logos, sample values from live-tested data) — not device screenshots.
> `demo.mp4` in this repo is a labelled mockup walkthrough, not a device
> recording.
>
> **APK:** https://github.com/Exelmiaw/scan-before-you-buy/releases
> (v1.0.0, arm64, debug-keystore signed). Build verified as a signed
> release APK; on-device verification on Seeker/Saga hardware is
> pending — not yet device-tested.

Built phone-first for the moment a mint address arrives in chat/X/
Telegram: paste or QR-scan it, get a verdict in seconds without opening
a desktop charting site. Liquid-glass black UI, bundled PNG logos for
SOL/BONK/WIF/JUP/USDC, remote `image_url` + initial-letter fallback for
everything else.

## Template origin

Built on the official Solana Mobile template **`expo-web3js-wallet`**
(`gh:solana-mobile/templates/mobile/expo-web3js-wallet`), scaffolded with:

```bash
npx -y solana-mobile@latest create template-app -t expo-web3js-wallet --pm npm --skip-git --skip-install
```

Template versions kept: **Expo ~58.0.20, React Native 0.88.0, React
19.3.0, @solana/web3.js ^1.99.0**. This repo root is the merged app
source adapted to those versions.

Known upstream issue: the template install pins `@babel/helpers@^7.29.20`,
which does not exist (latest 7.x is 7.29.19) and breaks `npm install`.
`package.json` carries `"overrides": { "@babel/helpers": "7.29.19" }`.

## Setup

```bash
npm install --ignore-scripts
# Pin native Expo modules to SDK-58-compatible versions:
npx expo install expo-blur expo-camera expo-linear-gradient expo-status-bar react-native-get-random-values
cp .env.example .env        # optional, see below — app works keyless
npx expo prebuild --platform android   # MWA + camera need a dev build, not Expo Go
npm run android             # expo run:android (Seeker / Saga / Android device)
npm run typecheck           # tsc --noEmit
```

### .env.example

No API key is needed, and **no key may ever be put in the app**. The
only optional settings (see `.env.example`, all commented out by
default):

```bash
# EXPO_PUBLIC_PROXY_URL=https://your-proxy.example.com/geckoterminal
# EXPO_PUBLIC_SOLANA_RPC=https://api.mainnet-beta.solana.com
```

Leave them unset to use the keyless public GeckoTerminal API
(CoinGecko onchain) + Solana public RPC — the full scan works keyless.
Point `EXPO_PUBLIC_PROXY_URL` only at your own server that holds a
CoinGecko key server-side (see `proxy/`).

Optional proxy (only if you have a CoinGecko Demo key): set
`COINGECKO_API_KEY` in the proxy host's environment (server-side only,
never in this repo), then `cd proxy && node server.js`. See
`proxy/README.md`.

## How CoinGecko is used

CoinGecko onchain data drives every scan. Attribution is shown in-app
on every result: "Data: CoinGecko onchain (GeckoTerminal) + Solana RPC ·
fetched {time} · Not financial advice." Footer: "Data by CoinGecko
onchain."

Tested live 2026-12-15 (keyless): CoinGecko's token-specific onchain
endpoints return **401 without an API key**, so the app never calls them
directly. Instead:

| App action | Endpoint | Key? | Feeds | Fallback |
|---|---|---|---|---|
| Token lookup | GeckoTerminal `GET /networks/solana/tokens/{mint}` | keyless | name, symbol, image, price, FDV, market cap | warning shown, verdict degrades |
| Top pools | GeckoTerminal `GET /networks/solana/tokens/{mint}/pools` | keyless | liquidity (`reserve_in_usd`, summed over top-3 pools), top-pool age, 24h buys/sells, volume, price change | warning shown, verdict degrades |
| Security / holders | GeckoTerminal `GET /networks/solana/tokens/{mint}/info` | keyless | holder count + distribution (top-10 %), `gt_score`, `gt_verified`, `is_honeypot`, dev holding, launchpad graduation | warning shown, verdict degrades |
| Price cross-check | CoinGecko `GET /simple/token_price/solana?…` | keyless | listed price / market cap / 24h change | skipped if unlisted |
| Via proxy (optional) | CoinGecko `GET /onchain/networks/solana/tokens/{mint}` etc. through own proxy (`proxy/`) | Demo key server-side only | same fields, higher limits | any proxy error/401/timeout → keyless GeckoTerminal path |

GeckoTerminal is CoinGecko's onchain product with the same field names,
so public copy says "CoinGecko / GeckoTerminal" — the keyless path is
GeckoTerminal. The optional proxy (`proxy/`, zero-dependency Node,
allowlisted GETs, 30/min/IP, 60s cache) holds the Demo key server-side;
the key never ships in the app bundle or this repo, and a scan never
hard-fails because a proxy is down.

Solana RPC (public mainnet, keyless) is the authority source of truth:
`getAccountInfo` (jsonParsed) on the mint account → mint/freeze
authority revoked or active. Holder concentration comes from
GeckoTerminal `/info` distribution — `getTokenLargestAccounts` is
deliberately not used (it 429s under public rate limits, observed
live). Results are cached per mint for the session, with one 429
backoff retry.

### Scoring (transparent, in `src/lib/api.ts` `judge()`)

| Signal | Points |
|---|---|
| Mint authority active | +3 |
| Freeze authority active | +2 |
| Liquidity < $10k / < $100k | +3 / +1 |
| Pool age < 1 day / < 7 days | +2 / +1 |
| Top-10 holders > 50% / > 30% | +2 / +1 |
| Sell share > 65% of 24h trades (>20 trades) | +1 |
| **Verdict** | score ≥5 DANGER · ≥2 CAUTION · else LOWER RISK · no known signals = UNKNOWN |

Every point comes with a plain-language reason line and the raw number.
Missing data renders "Unavailable" and never counts as safe; the lowest
verdict is labelled **LOWER RISK**, never "safe". Calibration example
from live-tested data: BONK has authorities revoked and ~$171k in its
top pool (~$512K summed over the top-3 pools shown in the mockup), but
top-10 holders are 40.3% (+1) with `gt_score` ~50.3 — so BONK honestly
comes back **CAUTION**, not green. A brand-new launchpad token (thin
liquidity, pool <1 day, holders unknown) can never score green.

### Honesty rules (enforced in `judge()`)

- Authority unknown is **never green** — RPC null = revoked, non-null =
  active, RPC failure = amber "unknown". GeckoTerminal `/info` `null`
  means unknown, not revoked.
- `is_honeypot: "unknown"` renders grey "unknown — never safe", never
  "not a honeypot". We do **not** claim honeypot detection; the flow
  check is labelled "sell-pressure heuristic".
- "Insufficient data" is a first-class amber state, never green.

## How Solana Mobile is used

- **Official template**: `solana-mobile` CLI, `expo-web3js-wallet`
  template (see Template origin above).
- **Mobile Wallet Adapter** (`@solana-mobile/mobile-wallet-adapter-protocol-web3js`
  `transact`): "Connect & sign message" authorizes on **devnet** and
  `signMessages` over "Scan Before You Buy — I checked {mint} before
  buying. {timestamp}". The returned base64 signature is displayed
  in-app. No transaction, no funds move, and the app works fully
  without a wallet. Signing happens through the phone's wallet (Seed
  Vault path on Seeker), not a browser extension.
  _Wallet flow verification on real Seeker/Saga hardware is pending.
  The honest claim is "MWA authorize + sign implemented, devnet,
  guarded"._
- **Guarded native modules**: MWA and QR camera (`expo-camera`) need a
  dev build, not Expo Go. The wallet path is a dynamic require, so a
  missing native module shows an explanatory error instead of crashing;
  QR shows an honest placeholder without permission/module. Paste-mint
  always works.
- **Seeker-native UX**: portrait, dark, paste-first flow for addresses
  shared from other apps. Android package `fun.scanbeforeyoubuy.app`,
  camera permission string in `app.json`, New Architecture enabled
  (RN 0.88).

## Structure

```
App.tsx                    Main screen: paste/scan, verdict + checks, metrics, wallet
index.ts                   Entry + Buffer/getRandomValues polyfills (before App)
app.json / babel.config.js Expo config / preset
.env.example               Optional proxy / RPC overrides (no secrets)
assets/logos/              Bundled PNGs: sol, bonk, wif, jup, usdc
screenshots/               390×844 design mockups (labelled as such)
demo.mp4                   2:52 labelled mockup walkthrough (not a device recording)
proxy/                     Optional zero-dep CoinGecko key-holding proxy
src/lib/api.ts             CoinGecko onchain + RPC data layer + judge()
src/lib/tokens.ts          Sample tokens (real mints) + helpers
src/lib/wallet.ts          MWA connect + sign (guarded)
src/components/Glass.tsx        Liquid-glass card (BlurView w/ fallback)
src/components/TokenAvatar.tsx  Logo w/ initial-letter fallback
src/components/QrScanner.tsx    expo-camera QR scan (guarded)
```

Sample mints (real, for live judging): SOL `So111…11112`,
BONK `DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263`,
WIF `EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm`,
JUP `JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN`,
USDC `EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v`.
Note: wrapped SOL is a special case (supply 0) and is not scored like a
normal token.

## Limitations

- Heuristic risk summary, not a security audit, not financial advice,
  not a safety guarantee. A lower-risk verdict can still rug.
- No honeypot detection claim: sell-pressure is a heuristic; upstream
  honeypot flags are often literally "unknown" and are never shown as
  safe. No LP-lock/burn check, no holder-wallet labelling yet.
- Mint/freeze authority revoked is necessary, not sufficient —
  launchpad tokens revoke by default and still rug.
- Holder data lags or is unavailable for brand-new tokens; unknown is
  shown as insufficient data, never as safe. Public RPC and keyless
  APIs are rate-limited and can make holder/authority rows unavailable
  live; the optional proxy raises limits.
- Pool age is the top pool's age, not the token's age. Liquidity is the
  summed reserve of the top-3 pools, not total across all pools/DEXes.
  Liquidity/FDV ratio is not scored (it flags blue-chips); volume/mcap
  and FDV/mcap are shown as sanity checks only.
- Coverage is tokens indexed by CoinGecko onchain/GeckoTerminal with a
  Solana pool; unindexed mints degrade to UNKNOWN.
- Wallet flow is devnet authorize + message signing only; no mainnet
  transaction, no funds move.
  _Real Seeker/Saga hardware verification: pending._
- _APK v1.0.0 (arm64, debug-keystore signed) is on the GitHub
  Releases page; on-device verification pending. MWA + QR camera
  require a dev build, not Expo Go. `expo-*` deps are unpinned (`*`)
  until `npx expo install` pins them (see Setup)._
- No official CoinGecko/Solana Mobile partnership; public APIs +
  optional self-hosted proxy with a Demo key held server-side.

## License

MIT — see `LICENSE`.
