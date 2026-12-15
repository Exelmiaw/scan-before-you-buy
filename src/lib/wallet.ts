// Mobile Wallet Adapter (Seeker / Saga) via @solana-mobile transact().
// The official expo-web3js-wallet template instead exposes
// @wallet-ui/react-native-web3js (React provider/hooks); switching to it
// means wrapping App in its provider — not done here, see README.
// Guarded: the app runs fine without
// a wallet installed (e.g. in Expo Go / emulator) — errors surface as text.
import { Buffer } from 'buffer';
export type WalletState = { address?: string; label?: string; signature?: string; error?: string };
const APP_IDENTITY = { name: 'Scan Before You Buy', uri: 'https://scanbeforeyoubuy.fun', icon: 'favicon.ico' };

export async function connectAndSign(message: string): Promise<WalletState> {
  let transact: any;
  try {
    // Dynamic require so a missing native module never crashes the bundle.
    transact = require('@solana-mobile/mobile-wallet-adapter-protocol-web3js').transact;
  } catch { return { error: 'Wallet adapter unavailable in this build. Use a Seeker/Saga dev build with a wallet installed.' }; }
  try {
    return await transact(async (wallet: any) => {
      const auth = await wallet.authorize({ cluster: 'devnet', identity: APP_IDENTITY });
      const account = auth.accounts?.[0];
      if (!account) return { error: 'Wallet returned no account.' };
      const encoded = new TextEncoder().encode(message);
      const signed = await wallet.signMessages({ addresses: [account.address], payloads: [encoded] });
      const sig = signed?.[0];
      const sigB64 = sig ? Buffer.from(sig).toString('base64') : undefined;
      return { address: account.address, label: account.label, signature: sigB64 };
    });
  } catch (e: any) {
    return { error: e?.message || 'Wallet connection was cancelled or failed.' };
  }
}
