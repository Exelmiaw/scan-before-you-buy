import React from 'react';
import { View, StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
let BlurView: any = null;
try { BlurView = require('expo-blur').BlurView; } catch {}
// Liquid-glass card: translucent fill, 1px specular border, inner highlight.
// BlurView is used sparingly (hero cards only, via `blur`) for performance.
export function Glass({ children, style, blur = false }: { children: React.ReactNode; style?: StyleProp<ViewStyle>; blur?: boolean }) {
  const inner = <><View style={styles.highlight} />{children}</>;
  if (blur && BlurView) return (
    <BlurView intensity={28} tint="dark" style={[styles.card, style]}>{inner}</BlurView>);
  return <View style={[styles.card, styles.fallback, style]}>{inner}</View>;
}
const styles = StyleSheet.create({
  card: { borderRadius: 26, borderWidth: 1, borderColor: 'rgba(255,255,255,0.18)',
    backgroundColor: 'rgba(255,255,255,0.07)', padding: 18, overflow: 'hidden',
    shadowColor: '#000', shadowOpacity: 0.35, shadowRadius: 24, shadowOffset: { width: 0, height: 12 } },
  fallback: { backgroundColor: 'rgba(255,255,255,0.08)' },
  highlight: { pointerEvents: 'none', position: 'absolute', top: 0, left: 16, right: 16, height: 1,
    backgroundColor: 'rgba(255,255,255,0.35)' },
});
