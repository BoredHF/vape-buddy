// Flavors, colors and the /vape command's grammar. Pure: no `$` here.

import type { VapeSettings } from '../types'
import type { Look, Rgb } from './sprite'

export type Flavor = { readonly name: string; readonly device: Rgb; readonly smoke: Rgb; readonly led: Rgb }

export const FLAVORS: readonly Flavor[] = [
  { name: 'mango ice', device: 0xff9f1c, smoke: 0xffe3c4, led: 0xffd166 },
  { name: 'blue razz', device: 0x3a86ff, smoke: 0xbfe0ff, led: 0x8ecbff },
  { name: 'grape', device: 0x8e44ec, smoke: 0xe2ccff, led: 0xc9a2ff },
  { name: 'watermelon', device: 0xff4d6d, smoke: 0xffd0da, led: 0x7ae582 },
  { name: 'mint ice', device: 0x2ec4b6, smoke: 0xd2fff7, led: 0xa0fff0 },
  { name: 'cotton candy', device: 0xff8fd8, smoke: 0xffe0f5, led: 0x9ad0ff },
  { name: 'strawberry kiwi', device: 0xe63946, smoke: 0xffd6d6, led: 0x9be15d },
  { name: 'tobacco', device: 0x6b4f3a, smoke: 0xe6e1da, led: 0xffb347 },
  { name: 'pineapple', device: 0xffd60a, smoke: 0xfff6c2, led: 0x9be15d },
]

const GRAPE: Flavor = { name: 'grape', device: 0x8e44ec, smoke: 0xe2ccff, led: 0xc9a2ff }

export const COLORS: Readonly<Record<string, Rgb>> = {
  red: 0xe63946,
  orange: 0xff9f1c,
  yellow: 0xffd166,
  gold: 0xd4af37,
  green: 0x52b788,
  lime: 0x9be15d,
  mint: 0x98f5e1,
  teal: 0x2ec4b6,
  blue: 0x3a86ff,
  purple: 0x8e44ec,
  pink: 0xff8fd8,
  white: 0xf5f5f5,
  silver: 0xb8bec8,
  grey: 0x8a8f98,
  black: 0x2b2d31,
  brown: 0x6b4f3a,
}

export const DEFAULT_SETTINGS: VapeSettings = { flavor: 'grape', device: null, smoke: null, isHidden: false }

export function flavorOf(name: string): Flavor {
  return FLAVORS.find(f => f.name === name) ?? GRAPE
}

export function lookOf(s: VapeSettings): Look {
  const f = flavorOf(s.flavor)

  return { device: s.device ?? f.device, smoke: s.smoke ?? f.smoke, led: f.led }
}

export function hex(c: Rgb): string {
  return `#${c.toString(16).padStart(6, '0')}`
}

/** A color name or #hex, as typed; null when it is neither. */
export function parseColor(text: string): Rgb | null {
  const t = text.trim().toLowerCase()
  const named = COLORS[t]
  if (named !== undefined) return named
  const digits = /^#?([0-9a-f]{6}|[0-9a-f]{3})$/.exec(t)?.[1]
  if (digits === undefined) return null
  const h = digits.length === 3 ? [...digits].map(ch => ch + ch).join('') : digits

  return parseInt(h, 16)
}

/** The one flavor a name or a unique part of one names, else null. */
export function findFlavor(text: string): Flavor | null {
  const t = text.trim().toLowerCase()
  if (t === '') return null
  const exact = FLAVORS.find(f => f.name === t)
  if (exact) return exact
  const near = FLAVORS.filter(f => f.name.includes(t))

  return near.length === 1 ? (near[0] ?? null) : null
}

/** Whatever was stored, made into valid settings. */
export function parseSettings(raw: unknown): VapeSettings {
  if (typeof raw !== 'object' || raw === null) return DEFAULT_SETTINGS
  const r = raw as Record<string, unknown>
  const color = (v: unknown) => (typeof v === 'number' && v >= 0 && v <= 0xffffff ? v : null)

  return {
    flavor: typeof r.flavor === 'string' && findFlavor(r.flavor) ? r.flavor : DEFAULT_SETTINGS.flavor,
    device: color(r.device),
    smoke: r.smoke === 'rainbow' ? 'rainbow' : color(r.smoke),
    isHidden: r.isHidden === true,
  }
}

export type CommandOutcome = {
  readonly text: string
  readonly settings?: VapeSettings
  readonly action?: 'hit' | 'reset'
}

const USAGE = [
  `/vape <flavor>       ${FLAVORS.map(f => f.name).join(', ')}`,
  `/vape color <color>  the device: ${Object.keys(COLORS).join(', ')}, or #hex`,
  '/vape smoke <color>  the cloud: a color, #hex or rainbow (r)',
  '/vape hit · reset · off · on   (short: f, c, s)',
].join('\n')

export function describe(s: VapeSettings, nic: number): string {
  const look = lookOf(s)
  const smoke = look.smoke === 'rainbow' ? 'rainbow' : hex(look.smoke)

  return `${s.flavor} · device ${hex(look.device)} · smoke ${smoke} · nic ${Math.round(nic)}%${s.isHidden ? ' · hidden' : ''}`
}

const VERB_ALIASES: Readonly<Record<string, string>> = { c: 'color', d: 'device', s: 'smoke', f: 'flavor' }
const RAINBOW: readonly string[] = ['rainbow', 'rain', 'r']

export function runCommand(s: VapeSettings, args: string, nic: number): CommandOutcome {
  const [word = '', ...rest] = args.trim().split(/\s+/)
  const verb = VERB_ALIASES[word.toLowerCase()] ?? word.toLowerCase()
  const value = rest.join(' ')

  if (verb === '' || verb === 'help' || verb === 'list') {
    return { text: `${describe(s, nic)}\n${USAGE}` }
  }
  if (verb === 'hit') return { text: 'hit taken', action: 'hit' }
  if (verb === 'reset') return { text: 'nicotine meter back to 0', action: 'reset' }
  if (verb === 'off' || verb === 'on') {
    const settings = { ...s, isHidden: verb === 'off' }
    return { text: verb === 'off' ? 'vape put away (/vape on to bring it back)' : 'vape out', settings }
  }
  if (verb === 'color' || verb === 'device') {
    const c = parseColor(value)
    if (c === null) return { text: `unknown color "${value}"\n${USAGE}` }
    return { text: `device color ${hex(c)}`, settings: { ...s, device: c } }
  }
  if (verb === 'smoke') {
    if (RAINBOW.includes(value.toLowerCase())) return { text: 'rainbow smoke', settings: { ...s, smoke: 'rainbow' } }
    const c = parseColor(value)
    if (c === null) return { text: `unknown smoke color "${value}"\n${USAGE}` }
    return { text: `smoke color ${hex(c)}`, settings: { ...s, smoke: c } }
  }

  const flavor = findFlavor(verb === 'flavor' ? value : args)
  if (!flavor) return { text: `no flavor "${verb === 'flavor' ? value : args.trim()}"\n${USAGE}` }

  return { text: `now vaping ${flavor.name}`, settings: { ...s, flavor: flavor.name, device: null, smoke: null } }
}
