export type VapeSettings = {
  flavor: string
  device: number | null
  smoke: number | 'rainbow' | null
  isHidden: boolean
}

export type NicMeter = { level: number; hits: number }

declare module 'claude-code' {
  interface PluginState {
    'vape-buddy': { settings: Shaped<VapeSettings>; nic: Shaped<NicMeter> }
  }
}
