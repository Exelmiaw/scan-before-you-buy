export type SampleToken = { symbol: string; name: string; mint: string; logo: any; accent: string };
export const SAMPLE_TOKENS: SampleToken[] = [
  { symbol: 'SOL', name: 'Wrapped SOL', mint: 'So11111111111111111111111111111111111111112', logo: require('../../assets/logos/sol.png'), accent: '#9945FF' },
  { symbol: 'BONK', name: 'Bonk', mint: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263', logo: require('../../assets/logos/bonk.png'), accent: '#F5A623' },
  { symbol: 'WIF', name: 'dogwifhat', mint: 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm', logo: require('../../assets/logos/wif.png'), accent: '#FF8FAB' },
  { symbol: 'JUP', name: 'Jupiter', mint: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN', logo: require('../../assets/logos/jup.png'), accent: '#C7F284' },
  { symbol: 'USDC', name: 'USD Coin', mint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', logo: require('../../assets/logos/usdc.png'), accent: '#2775CA' },
];
export const isLikelyMint = (s: string) => /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s.trim());
export const shortAddr = (s: string) => s.length > 14 ? `${s.slice(0,6)}…${s.slice(-6)}` : s;
