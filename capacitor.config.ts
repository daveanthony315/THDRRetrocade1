import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.classicarcade.retrocade',
  appName: 'CLASSIC ARCADE',
  webDir: 'dist',
  server: {
    // Serve bundled web assets over https://localhost inside Android WebView
    // so Web Crypto (SHA-256), IndexedDB, and Web Audio work offline natively.
    androidScheme: 'https',
    cleartext: false,
  },
  android: {
    backgroundColor: '#080412',
    allowMixedContent: false,
    captureInput: true,
    webContentsDebuggingEnabled: false,
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 900,
      launchAutoHide: true,
      backgroundColor: '#080412',
      androidScaleType: 'CENTER_CROP',
      showSpinner: false,
      splashFullScreen: false,
      splashImmersive: false,
    },
    StatusBar: {
      style: 'DARK',
      backgroundColor: '#080412',
    },
  },
};

export default config;
