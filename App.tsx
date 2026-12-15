import React, { useState } from 'react';
import { View, Text, TextInput, Pressable, ScrollView, StyleSheet, ActivityIndicator, Image } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { LinearGradient } from 'expo-linear-gradient';
import { Glass } from './src/components/Glass';
import { TokenAvatar } from './src/components/TokenAvatar';
import { QrScanner } from './src/components/QrScanner';
import { SAMPLE_TOKENS, isLikelyMint, shortAddr } from './src/lib/tokens';
import { scanToken, fmtUsd, type ScanResult, type CheckStatus } from './src/lib/api';
import { connectAndSign, WalletState } from './src/lib/wallet';

const VERDICT = {
  Safe: { color: '#34D399', label: 'LOWER RISK', sub: 'No major red flags in live data. Risk summary only — not a safety guarantee.' },
  Caution: { color: '#FBBF24', label: 'CAUTION', sub: 'Some risk signals — read every check below before buying.' },
  Danger: { color: '#F87171', label: 'DANGER', sub: 'Serious red flags. High risk of loss.' },
  Unknown: { color: '#9CA3AF', label: 'UNKNOWN', sub: 'Not enough live data to judge this token.' },
} as const;

export default function App() {
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ScanResult | null>(null);
  const [scanning, setScanning] = useState(false);
  const [wallet, setWallet] = useState<WalletState>({});
  const [walletBusy, setWalletBusy] = useState(false);

  async function runScan(mint: string) {
    const m = mint.trim();
    if (!isLikelyMint(m)) { setError('That does not look like a Solana mint address (32–44 base58 characters).'); return; }
    setLoading(true); setError(null); setResult(null);
    try { setResult(await scanToken(m)); }
    catch (e: any) { setError(e?.message || 'Scan failed. Check your connection and try again.'); }
    finally { setLoading(false); }
  }
  async function onWallet() {
    setWalletBusy(true);
    const msg = `Scan Before You Buy — I checked ${result ? shortAddr(result.mint) : 'a token'} before buying. ${new Date().toISOString()}`;
    setWallet(await connectAndSign(msg));
    setWalletBusy(false);
  }
  const v = result ? VERDICT[result.verdict] : null;
  const sellShare = result?.buys24h !== undefined && result?.sells24h !== undefined && (result.buys24h + result.sells24h) > 0
    ? result.sells24h / (result.buys24h + result.sells24h) : undefined;

  return (
    <View style={styles.root}>
      <StatusBar style="light" />
      <LinearGradient colors={['#050507', '#0B0714', '#050A0A']} style={StyleSheet.absoluteFill} />
      <View style={[styles.glow, { backgroundColor: 'rgba(153,69,255,0.28)', top: -120, left: -80 }]} />
      <View style={[styles.glow, { backgroundColor: 'rgba(20,241,149,0.16)', top: 260, right: -120 }]} />
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <Text style={styles.eyebrow}>SOLANA SEEKER · TOKEN SAFETY</Text>
        <Text style={styles.h1}>Scan Before{'\n'}You Buy</Text>
        <Text style={styles.lede}>Paste any Solana mint. We check live liquidity, authorities, holders and sell pressure — then give a plain-language verdict.</Text>

        <Glass blur style={{ marginTop: 22 }}>
          <Text style={styles.label}>TOKEN MINT ADDRESS</Text>
          <TextInput value={input} onChangeText={setInput} placeholder="Paste mint address…"
            placeholderTextColor="rgba(255,255,255,0.35)" autoCapitalize="none" autoCorrect={false}
            returnKeyType="search" onSubmitEditing={() => runScan(input)} accessibilityLabel="Token mint address"
            style={styles.input} />
          <View style={styles.row}>
            <Pressable accessibilityRole="button" style={({ pressed }) => [styles.primary, (loading || pressed) && { opacity: 0.6 }]} disabled={loading}
              onPress={() => runScan(input)}>
              {loading ? <ActivityIndicator color="#050507" /> : <Text style={styles.primaryText}>Scan token</Text>}
            </Pressable>
            <Pressable style={styles.ghost} onPress={() => setScanning(s => !s)}>
              <Text style={styles.ghostText}>{scanning ? 'Hide QR' : 'Scan QR'}</Text>
            </Pressable>
          </View>
          {error ? <Text style={styles.error}>{error}</Text> : null}
        </Glass>

        {scanning ? <View style={{ marginTop: 14 }}>
          <QrScanner onClose={() => setScanning(false)}
            onCode={(code) => { setScanning(false); setInput(code); runScan(code); }} />
        </View> : null}

        <Text style={[styles.label, { marginTop: 22, marginBottom: 10 }]}>TRY A KNOWN TOKEN (LIVE DATA)</Text>
        <View style={styles.chips}>
          {SAMPLE_TOKENS.map(t => (
            <Pressable key={t.symbol} style={styles.chip}
              onPress={() => { setInput(t.mint); runScan(t.mint); }}>
              <Image source={t.logo} style={styles.chipLogo} />
              <Text style={styles.chipText}>{t.symbol}</Text>
            </Pressable>
          ))}
        </View>

        {loading ? <Glass style={{ marginTop: 18 }}><Text style={styles.muted}>Fetching live onchain data…</Text></Glass> : null}

        {result && v ? (
          <>
            <Glass blur style={{ marginTop: 18 }}>
              <View style={styles.rowBetween}>
                <View style={styles.row}>
                  <TokenAvatar mint={result.mint} symbol={result.symbol} imageUrl={result.imageUrl} size={52} />
                  <View style={{ marginLeft: 12 }}>
                    <Text style={styles.tokenName}>{result.name || 'Unknown token'}</Text>
                    <Text style={styles.muted}>{result.symbol || '—'} · {shortAddr(result.mint)}</Text>
                  </View>
                </View>
                <Text style={styles.price}>{fmtUsd(result.priceUsd)}</Text>
              </View>
              <View style={[styles.verdict, { borderColor: v.color }]}>
                <Text style={[styles.verdictLabel, { color: v.color }]}>{v.label}</Text>
                <Text style={styles.muted}>{v.sub}</Text>
              </View>
              {result.isNewToken ? <Text style={styles.warning}>⚠  Brand-new / insufficient-data token — it can never score green here.</Text> : null}
              <Text style={[styles.label, { marginTop: 8 }]}>CHECKS — RAW VALUE VS THRESHOLD</Text>
              {result.checks.map((c) => (
                <View key={c.id} style={styles.checkRow}>
                  <View style={[styles.dot, { backgroundColor: CHECK_COLOR[c.status] }]} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.checkLabel}>{c.label}: {c.raw}</Text>
                    <Text style={styles.checkMeta}>{c.detail}</Text>
                    <Text style={styles.checkMeta}>Threshold: {c.threshold}</Text>
                  </View>
                </View>
              ))}
              {result.warnings.map((w, i) => <Text key={`w${i}`} style={styles.warning}>⚠  {w}</Text>)}
            </Glass>

            <View style={styles.grid}>
              <Metric title="Liquidity (top-3 pools)" value={fmtUsd(result.liquidityUsd)} />
              <Metric title="Pool age" value={result.poolAgeDays === undefined ? 'Unavailable'
                : result.poolAgeDays < 1 ? `${(result.poolAgeDays * 24).toFixed(1)} hours` : `${Math.floor(result.poolAgeDays)} days`} />
              <Metric title="Mint authority" value={cap(result.mintAuthority)}
                good={result.mintAuthority === 'revoked'} bad={result.mintAuthority === 'active'} />
              <Metric title="Freeze authority" value={cap(result.freezeAuthority)}
                good={result.freezeAuthority === 'revoked'} bad={result.freezeAuthority === 'active'} />
              <Metric title="Top 10 holders" value={result.top10Pct === undefined ? 'Unavailable' : `${result.top10Pct.toFixed(1)}%`}
                bad={(result.top10Pct ?? 0) > 60} />
              <Metric title="Holders" value={result.holderCount === undefined ? 'Insufficient data' : result.holderCount.toLocaleString('en-US')} />
              <Metric title="GeckoTerminal score" value={result.gtScore === undefined ? 'Unavailable' : `${result.gtScore.toFixed(1)} / 100`} />
              <Metric title="Honeypot" value={result.isHoneypot === 'yes' ? 'YES — flagged' : result.isHoneypot === 'no' ? 'Reported no' : 'Unknown'}
                bad={result.isHoneypot === 'yes'} />
              <Metric title="Market cap" value={fmtUsd(result.marketCapUsd)} />
              <Metric title="24h buys / sells" value={result.buys24h === undefined ? 'Unavailable' : `${result.buys24h} / ${result.sells24h}`} />
              <Metric title="24h volume" value={fmtUsd(result.volume24hUsd)} />
            </View>

            {sellShare !== undefined ? (
              <Glass style={{ marginTop: 12 }}>
                <Text style={styles.label}>SELL PRESSURE (24H)</Text>
                <View style={styles.bar}>
                  <View style={{ flex: 1 - sellShare, backgroundColor: '#34D399' }} />
                  <View style={{ flex: sellShare, backgroundColor: '#F87171' }} />
                </View>
                <Text style={styles.muted}>{Math.round((1 - sellShare) * 100)}% buys · {Math.round(sellShare * 100)}% sells
                  {result.poolName ? ` · top pool ${result.poolName}` : ''}</Text>
              </Glass>
            ) : null}
            <Text style={styles.attrib}>Data: CoinGecko onchain (GeckoTerminal) + Solana RPC · {result.source} · fetched {new Date(result.fetchedAt).toLocaleTimeString()} · Risk summary, not financial advice / not a safety guarantee.</Text>
          </>
        ) : !loading ? (
          <Glass style={{ marginTop: 18 }}>
            <Text style={styles.tokenName}>No scan yet</Text>
            <Text style={styles.muted}>Paste a mint, scan a QR code, or tap a known token above. Results use live data only — if data is unavailable, we say so instead of guessing.</Text>
            <Text style={styles.attrib}>Market data powered by CoinGecko onchain.</Text>
          </Glass>
        ) : null}

        <Glass style={{ marginTop: 18 }}>
          <Text style={styles.tokenName}>Wallet (Mobile Wallet Adapter)</Text>
          <Text style={styles.muted}>Connect a Seeker/Saga wallet and sign a message proving you checked before buying. Devnet, no funds move. The app works without a wallet.</Text>
          <Pressable style={[styles.primary, { marginTop: 14 }, walletBusy && { opacity: 0.6 }]}
            disabled={walletBusy} onPress={onWallet}>
            {walletBusy ? <ActivityIndicator color="#050507" /> : <Text style={styles.primaryText}>Connect & sign message</Text>}
          </Pressable>
          {wallet.address ? <Text style={styles.reason}>Connected: {shortAddr(wallet.address)}{wallet.label ? ` (${wallet.label})` : ''}</Text> : null}
          {wallet.signature ? <Text style={styles.muted} numberOfLines={2}>Signature: {wallet.signature}</Text> : null}
          {wallet.error ? <Text style={styles.warning}>{wallet.error}</Text> : null}
        </Glass>

        <Text style={styles.footer}>Scan Before You Buy · Built for Solana Seeker · Data by CoinGecko onchain</Text>
      </ScrollView>
    </View>
  );
}
const CHECK_COLOR: Record<CheckStatus, string> = { green: '#34D399', amber: '#FBBF24', red: '#F87171', grey: '#9CA3AF' };
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
function Metric({ title, value, good, bad }: { title: string; value: string; good?: boolean; bad?: boolean }) {
  return (<Glass style={styles.metric}>
    <Text style={styles.label}>{title.toUpperCase()}</Text>
    <Text style={[styles.metricValue, good && { color: '#34D399' }, bad && { color: '#F87171' }]}>{value}</Text>
  </Glass>);
}
const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#050507' },
  glow: { position: 'absolute', width: 320, height: 320, borderRadius: 160, opacity: 0.55 },
  scroll: { padding: 20, paddingTop: 64, paddingBottom: 40 },
  eyebrow: { color: '#14F195', fontSize: 11, fontWeight: '700', letterSpacing: 2 },
  h1: { color: '#fff', fontSize: 44, fontWeight: '800', lineHeight: 48, marginTop: 10, letterSpacing: -0.5 },
  lede: { color: 'rgba(255,255,255,0.68)', fontSize: 15, lineHeight: 22, marginTop: 12 },
  label: { color: 'rgba(255,255,255,0.55)', fontSize: 11, fontWeight: '700', letterSpacing: 1.6 },
  input: { color: '#fff', fontSize: 15, marginTop: 10, padding: 14, borderRadius: 16,
    backgroundColor: 'rgba(0,0,0,0.35)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 14 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  primary: { flex: 1, alignItems: 'center', paddingVertical: 15, borderRadius: 999, backgroundColor: '#14F195' },
  primaryText: { color: '#050507', fontWeight: '800', fontSize: 15 },
  ghost: { paddingHorizontal: 18, paddingVertical: 15, borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.08)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.18)' },
  ghostText: { color: '#fff', fontWeight: '700' },
  error: { color: '#F87171', marginTop: 12, lineHeight: 20 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8, paddingLeft: 8, paddingRight: 16,
    borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.07)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.18)' },
  chipLogo: { width: 28, height: 28, borderRadius: 14 },
  chipText: { color: '#fff', fontWeight: '700' },
  muted: { color: 'rgba(255,255,255,0.65)', lineHeight: 20, marginTop: 4 },
  tokenName: { color: '#fff', fontSize: 19, fontWeight: '800' },
  price: { color: '#fff', fontSize: 20, fontWeight: '800' },
  verdict: { marginTop: 16, marginBottom: 12, padding: 14, borderRadius: 18, borderWidth: 1,
    backgroundColor: 'rgba(0,0,0,0.30)' },
  verdictLabel: { fontSize: 26, fontWeight: '900', letterSpacing: 1 },
  reason: { color: 'rgba(255,255,255,0.88)', lineHeight: 21, marginTop: 6 },
  checkRow: { flexDirection: 'row', gap: 10, marginTop: 12 },
  dot: { width: 10, height: 10, borderRadius: 5, marginTop: 5 },
  checkLabel: { color: 'rgba(255,255,255,0.92)', fontWeight: '700', lineHeight: 20 },
  checkMeta: { color: 'rgba(255,255,255,0.55)', fontSize: 12.5, lineHeight: 17, marginTop: 2 },
  warning: { color: '#FBBF24', lineHeight: 20, marginTop: 8 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginTop: 12 },
  metric: { width: '47.5%', flexGrow: 1, padding: 14 },
  metricValue: { color: '#fff', fontSize: 18, fontWeight: '800', marginTop: 6 },
  bar: { flexDirection: 'row', height: 10, borderRadius: 999, overflow: 'hidden', marginVertical: 12,
    backgroundColor: 'rgba(255,255,255,0.10)' },
  attrib: { color: 'rgba(255,255,255,0.45)', fontSize: 12, lineHeight: 17, marginTop: 14 },
  footer: { color: 'rgba(255,255,255,0.40)', textAlign: 'center', marginTop: 28, fontSize: 12 },
});
