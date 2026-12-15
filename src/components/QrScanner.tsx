import React, { useEffect, useRef, useState } from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
// QR scan via expo-camera, fully guarded: if the native module or permission
// is unavailable we show an honest placeholder instead of crashing.
export function QrScanner({ onCode, onClose }: { onCode: (v: string) => void; onClose: () => void }) {
  const [mod, setMod] = useState<any>(null); const [denied, setDenied] = useState(false);
  const scanned = useRef(false);
  useEffect(() => { let live = true; (async () => {
    try {
      const cam = require('expo-camera');
      const perm = await cam.Camera.requestCameraPermissionsAsync();
      if (!live) return;
      if (!perm.granted) { setDenied(true); return; }
      setMod(cam);
    } catch { if (live) setDenied(true); }
  })(); return () => { live = false; }; }, []);
  const extract = (raw: string) => {
    if (scanned.current) return; // CameraView fires repeatedly; take first hit only
    const m = raw.match(/[1-9A-HJ-NP-Za-km-z]{32,44}/); // solana: URI or bare mint
    if (m) { scanned.current = true; onCode(m[0]); }
  };
  return (<View style={styles.wrap}>
    {mod?.CameraView && !denied
      ? <mod.CameraView style={StyleSheet.absoluteFill} facing="back"
          barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
          onBarcodeScanned={({ data }: any) => extract(String(data))} />
      : <View style={styles.placeholder}><Text style={styles.title}>Camera unavailable</Text>
          <Text style={styles.sub}>{denied
            ? 'Camera permission was not granted, or expo-camera is not in this build. Paste the mint address instead.'
            : 'Starting camera…'}</Text></View>}
    <Pressable onPress={onClose} style={styles.close}><Text style={styles.closeText}>Close scanner</Text></Pressable>
  </View>);
}
const styles = StyleSheet.create({
  wrap: { height: 320, borderRadius: 26, overflow: 'hidden', backgroundColor: '#0B0B10',
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.18)' },
  placeholder: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  title: { color: '#fff', fontSize: 17, fontWeight: '700', marginBottom: 8 },
  sub: { color: 'rgba(255,255,255,0.65)', textAlign: 'center', lineHeight: 20 },
  close: { position: 'absolute', bottom: 14, alignSelf: 'center', paddingHorizontal: 18, paddingVertical: 10,
    borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.12)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.22)' },
  closeText: { color: '#fff', fontWeight: '600' },
});
