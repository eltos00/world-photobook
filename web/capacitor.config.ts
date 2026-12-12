import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  appId: 'com.eltos00.worldphotobook',
  appName: '世界寫真館',
  webDir: 'dist',
  server: { hostname: 'localhost', androidScheme: 'https', allowNavigation: [] },
  android: { allowMixedContent: false, webContentsDebuggingEnabled: false },
}

export default config
