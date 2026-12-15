import 'react-native-get-random-values';
import { Buffer } from 'buffer';
// Polyfill for web3.js / MWA. Must run before App imports wallet code.
// (globalThis, not the removed-in-strict-mode bare `global` reference.)
(globalThis as any).Buffer = (globalThis as any).Buffer || Buffer;
import { registerRootComponent } from 'expo';
import App from './App';
registerRootComponent(App);
