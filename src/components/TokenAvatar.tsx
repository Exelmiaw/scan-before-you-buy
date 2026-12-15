import React, { useEffect, useState } from 'react';
import { Image, View, Text, StyleSheet } from 'react-native';
import { SAMPLE_TOKENS } from '../lib/tokens';
// Every coin gets a logo: bundled PNG for known samples, remote image_url
// from CoinGecko onchain for others, initial-letter avatar as final fallback.
export function TokenAvatar({ mint, symbol, imageUrl, size = 44 }: {
  mint?: string; symbol?: string; imageUrl?: string; size?: number }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => { setFailed(false); }, [imageUrl, mint]);
  const sample = SAMPLE_TOKENS.find(t => t.mint === mint);
  const source = sample?.logo ? sample.logo : (imageUrl && !failed ? { uri: imageUrl } : null);
  if (source) return <Image source={source} onError={() => setFailed(true)}
    style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: 'rgba(255,255,255,0.08)' }} />;
  const letter = (symbol || '?').slice(0, 1).toUpperCase();
  return (<View style={[styles.fallback, { width: size, height: size, borderRadius: size / 2 }]}>
    <Text style={[styles.letter, { fontSize: size * 0.42 }]}>{letter}</Text></View>);
}
const styles = StyleSheet.create({
  fallback: { alignItems: 'center', justifyContent: 'center',
    backgroundColor: 'rgba(153,69,255,0.25)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.18)' },
  letter: { color: '#fff', fontWeight: '700' },
});
