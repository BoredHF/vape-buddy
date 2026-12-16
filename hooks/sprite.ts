// Pure drawing: the critter, its vape and the smoke, packed as Raster cells.
// One `frame(...)` feeds both the render hook and every blit, so a redraw
// mid-puff shows the same picture the timer would.

export type Rgb = number // 0xRRGGBB
export const DEFAULT = 0x01000000 // the terminal's own color

export type Phase = 'idle' | 'raise' | 'inhale' | 'lower' | 'exhale'

export type Puff = {
  readonly x: number
  readonly y: number
  readonly vx: number
  readonly vy: number
  readonly r: number
  readonly age: number
  readonly life: number
  readonly hue: number
}

export type Anim = {
  readonly tick: number
  readonly phase: Phase
  readonly phaseTick: number
  readonly queued: number
  readonly puffs: readonly Puff[]
  readonly isBlinking: boolean
}

export type Look = {
  readonly device: Rgb
  readonly smoke: Rgb | 'rainbow'
  readonly led: Rgb
}

export type Cell = readonly [codePoint: number, fg: number, bg: number]

export const ROWS = 4
export const TICK_MS = 80
export const CRITTER_COLS = 15 // device + arm + body + arm + margin
const PX_ROWS = ROWS * 2
const MAX_QUEUED = 3
const MAX_PUFFS = 90

export const IDLE: Anim = {
  tick: 0,
  phase: 'idle',
  phaseTick: 0,
  queued: 0,
  puffs: [],
  isBlinking: false,
}

// ---- animation -----------------------------------------------------------

export function hit(anim: Anim): Anim {
  if (anim.phase === 'idle') return { ...anim, phase: 'raise', phaseTick: 0 }

  return { ...anim, queued: Math.min(MAX_QUEUED, anim.queued + 1) }
}

export function isQuiet(anim: Anim): boolean {
  return anim.phase === 'idle' && anim.puffs.length === 0
}

function nextPhase(anim: Anim): Pick<Anim, 'phase' | 'phaseTick' | 'queued'> {
  const { phase, phaseTick: t, queued } = anim
  const stay = { phase, phaseTick: t + 1, queued }
  const go = (to: Phase, q = queued) => ({ phase: to, phaseTick: 0, queued: q })

  if (phase === 'raise') return t >= 1 ? go('inhale') : stay
  if (phase === 'inhale') return t >= (queued > 0 ? 5 : 10) ? go('lower') : stay
  if (phase === 'lower') return t >= 1 ? go('exhale') : stay
  if (phase === 'exhale') {
    if (queued > 0 && t >= 6) return go('raise', queued - 1)

    return t >= 12 ? go('idle') : stay
  }

  return stay
}

function drift(p: Puff): Puff {
  return {
    ...p,
    x: p.x + p.vx,
    y: p.y + p.vy,
    vx: p.vx * 0.92,
    vy: p.vy * 0.93 - 0.018,
    r: p.r + 0.1,
    age: p.age + 1,
  }
}

function spawn(mouth: Mouth, tick: number, rand: () => number): Puff {
  return {
    x: mouth.x - 1 - rand() * 0.8,
    y: mouth.y + (rand() - 0.5) * 1.2,
    vx: -(1.1 + rand() * 1.1),
    vy: (rand() - 0.62) * 0.7,
    r: 0.9 + rand() * 0.9,
    age: 0,
    life: 26 + rand() * 18,
    hue: (tick * 23) % 360,
  }
}

export function step(anim: Anim, cols: number, rand: () => number): Anim {
  const tick = anim.tick + 1
  const alive = anim.puffs.map(drift).filter(p => p.age < p.life && p.x > -4)
  const isBlowing = anim.phase === 'exhale' && anim.phaseTick < 8
  const born = isBlowing
    ? [spawn(mouthOf(cols, 0), tick, rand), spawn(mouthOf(cols, 0), tick, rand)]
    : []
  const puffs = [...alive, ...born].slice(-MAX_PUFFS)

  return { ...anim, ...nextPhase(anim), tick, puffs }
}

// ---- the critter -------------------------------------------------------------

type Mouth = { x: number; y: number }
type Px = (Rgb | null)[][]

const BODY = 0x5bc0eb // sky blue: the buddy's own colour
const EYE = 0x14213d
const CHEEK = 0xff8fab
const MOUTH = 0x3a1430
const MOUTHPIECE = 0x5b6270
const SICK = 0x6fcf4a

/** Where the body's left column sits, for a raster `cols` wide. */
function bodyX(cols: number, sway: number): number {
  return cols - 12 - sway
}

function mouthOf(cols: number, sway: number): Mouth {
  return { x: bodyX(cols, sway) + 4.5, y: 4.5 }
}

export function mix(a: Rgb, b: Rgb, t: number): Rgb {
  const ch = (shift: number) => {
    const x = (a >> shift) & 0xff
    const y = (b >> shift) & 0xff
    return Math.round(x + (y - x) * t) & 0xff
  }

  return (ch(16) << 16) | (ch(8) << 8) | ch(0)
}

function put(px: Px, x: number, y: number, c: Rgb): void {
  const row = px[y]
  if (row === undefined || x < 0 || x >= row.length) return
  row[x] = c
}

type Eyes = 'open' | 'heavy' | 'shut'

function eyesOf(anim: Anim, nic: number): Eyes {
  if (anim.phase === 'inhale' || anim.isBlinking) return 'shut'

  return nic >= 50 ? 'heavy' : 'open'
}

/** A round blob: dome top (rows 0-1), body (2-6), two wide feet (7). */
const BLOB: readonly (readonly [y: number, x0: number, x1: number])[] = [
  [0, 3, 6],
  [1, 1, 8],
  [2, 0, 9],
  [3, 0, 9],
  [4, 0, 9],
  [5, 0, 9],
  [6, 1, 8],
]

function drawCritter(px: Px, bx: number, anim: Anim, nic: number): void {
  const sick = nic >= 75 ? ((nic - 75) / 25) * 0.7 : 0
  const main = mix(BODY, SICK, sick)
  const light = mix(main, 0xffffff, 0.28)
  const shade = mix(main, 0x000000, 0.22)

  for (const [y, x0, x1] of BLOB) {
    const c = y === 0 ? light : y === 6 ? shade : main
    for (let x = x0; x <= x1; x++) put(px, bx + x, y, c)
  }
  put(px, bx + 2, 1, light) // shine on the dome
  put(px, bx + 3, 1, light)
  for (const x of [1, 2, 7, 8]) put(px, bx + x, 7, mix(shade, 0x000000, 0.15)) // feet

  put(px, bx + 10, 4, main) // right arm
  const arm = anim.phase === 'inhale' ? null : anim.phase === 'idle' || anim.phase === 'exhale' ? 4 : 5
  if (arm !== null) put(px, bx - 1, arm, main)

  const cheek = mix(CHEEK, main, 0.25 + sick * 0.5)
  if (anim.phase === 'inhale') {
    for (const x of [0, 1, 8, 9]) put(px, bx + x, 4, cheek) // puffed cheeks
  } else {
    put(px, bx + 1, 4, cheek)
    put(px, bx + 8, 4, cheek)
  }

  const eyes = eyesOf(anim, nic)
  for (const x of [2, 7]) {
    if (eyes === 'open') {
      put(px, bx + x, 2, EYE)
      put(px, bx + x, 3, EYE)
    } else if (eyes === 'heavy') {
      put(px, bx + x, 2, shade)
      put(px, bx + x, 3, EYE)
    } else {
      put(px, bx + x, 3, mix(shade, EYE, 0.45))
    }
  }

  if (anim.phase === 'exhale' && anim.phaseTick < 9) {
    put(px, bx + 4, 4, MOUTH)
    put(px, bx + 5, 4, MOUTH)
  }
}

function drawDevice(px: Px, x: number, y: number, look: Look, glow: boolean): void {
  const gloss = mix(look.device, 0xffffff, 0.3)
  const base = mix(look.device, 0x000000, 0.25)

  put(px, x, y, MOUTHPIECE)
  put(px, x + 1, y, MOUTHPIECE)
  put(px, x, y + 1, gloss)
  put(px, x + 1, y + 1, look.device)
  put(px, x, y + 2, gloss)
  put(px, x + 1, y + 2, look.device)
  put(px, x, y + 3, base)
  put(px, x + 1, y + 3, glow ? mix(look.led, 0xffffff, 0.5) : mix(look.led, 0x000000, 0.45))
}

function devicePlace(anim: Anim, bx: number): { x: number; y: number } {
  if (anim.phase === 'inhale') return { x: bx + 4, y: 4 }
  if (anim.phase === 'raise' || anim.phase === 'lower') return { x: bx - 2, y: 3 }

  return { x: bx - 3, y: 2 }
}

// ---- smoke -----------------------------------------------------------------

type Smoke = { density: number; hue: number }

function smokeAt(puffs: readonly Puff[], cx: number, cy: number): Smoke {
  let density = 0
  let best = 0
  let hue = 0
  for (const p of puffs) {
    const d = Math.hypot(cx - p.x, cy - p.y)
    if (d >= p.r) continue
    const fade = 1 - p.age / p.life
    const v = (1 - d / p.r) * fade * fade
    density += v
    if (v > best) {
      best = v
      hue = p.hue
    }
  }

  return { density: Math.min(1, density), hue }
}

const SHADES: readonly (readonly [number, number])[] = [
  [0.7, 0x2593], // ▓
  [0.45, 0x2592], // ▒
  [0.22, 0x2591], // ░
  [0.1, 0x00b7], // ·
]

function shadeOf(density: number): number | null {
  const hit = SHADES.find(([min]) => density >= min)
  return hit ? hit[1] : null
}

export function hueRgb(hue: number): Rgb {
  const s = 0.75
  const l = 0.72
  const k = (n: number) => (n + hue / 30) % 12
  const a = s * Math.min(l, 1 - l)
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1))
  const to = (v: number) => Math.round(v * 255)

  return (to(f(0)) << 16) | (to(f(8)) << 8) | to(f(4))
}

// ---- the frame -------------------------------------------------------------

const UPPER = 0x2580 // ▀
const LOWER = 0x2584 // ▄
const FULL = 0x2588 // █
const SPACE = 0x20

function critterCell(top: Rgb | null, bot: Rgb | null): Cell {
  if (top !== null && bot !== null) {
    return top === bot ? [FULL, top, DEFAULT] : [UPPER, top, bot]
  }
  if (top !== null) return [UPPER, top, DEFAULT]
  if (bot !== null) return [LOWER, bot, DEFAULT]

  return [SPACE, DEFAULT, DEFAULT]
}

export type FrameInput = {
  readonly anim: Anim
  readonly look: Look
  readonly nic: number
  readonly cols: number
  readonly sway: number
}

export function frame({ anim, look, nic, cols, sway }: FrameInput): Cell[] {
  const px: Px = Array.from({ length: PX_ROWS }, () => Array<Rgb | null>(cols).fill(null))
  const bx = bodyX(cols, sway)
  drawCritter(px, bx, anim, nic)
  const dev = devicePlace(anim, bx)
  drawDevice(px, dev.x, dev.y, look, anim.phase === 'inhale' && anim.phaseTick % 4 < 2)

  const cells: Cell[] = []
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < cols; c++) {
      const top = px[r * 2]?.[c] ?? null
      const bot = px[r * 2 + 1]?.[c] ?? null
      const smoke = smokeAt(anim.puffs, c + 0.5, r * 2 + 1)
      const glyph = shadeOf(smoke.density)
      const ink = look.smoke === 'rainbow' ? hueRgb(smoke.hue) : look.smoke
      const isBody = top !== null || bot !== null

      if (!isBody) {
        cells.push(glyph === null ? [SPACE, DEFAULT, DEFAULT] : [glyph, ink, DEFAULT])
      } else if (glyph !== null && smoke.density >= 0.35) {
        cells.push([glyph, ink, top ?? bot ?? DEFAULT])
      } else {
        cells.push(critterCell(top, bot))
      }
    }
  }

  return cells
}

// ---- packing ---------------------------------------------------------------

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

function base64(bytes: Uint8Array): string {
  let out = ''
  for (let i = 0; i < bytes.length; i += 3) {
    const n = ((bytes[i] ?? 0) << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0)
    const left = bytes.length - i
    const at = (k: number) => B64.charAt(k & 63)
    out += at(n >> 18) + at(n >> 12)
    out += left > 1 ? at(n >> 6) : '='
    out += left > 2 ? at(n) : '='
  }

  return out
}

/** Cells as RasterProps wants them: little-endian u32 triplets, base64. */
export function pack(cells: readonly Cell[]): string {
  const bytes = new Uint8Array(cells.length * 12)
  const view = new DataView(bytes.buffer)
  cells.forEach(([cp, fg, bg], i) => {
    view.setUint32(i * 12, cp, true)
    view.setUint32(i * 12 + 4, fg, true)
    view.setUint32(i * 12 + 8, bg, true)
  })

  return base64(bytes)
}
