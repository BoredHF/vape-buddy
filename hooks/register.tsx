import { atom, read, update } from 'claude-code'
import type { Register, Timer } from 'claude-code'

import type { NicMeter, VapeSettings } from '../types'
import { DEFAULT_SETTINGS, flavorOf, hex, lookOf, parseSettings, runCommand } from './flavors'
import { CRITTER_COLS, IDLE, ROWS, TICK_MS, frame, hit, isQuiet, mix, pack, step } from './sprite'
import type { Anim, Look } from './sprite'

const STORE_KEY = 'settings'
const RASTER_KEY = 'buddy'
const PER_HIT = 7
const DECAY_PER_SEC = 2
const QUIET_SECS = 4
const INFO_COLS = 20
const MAX_RASTER_COLS = 40

const settingsAtom = atom({ plugin: 'vape-buddy', key: 'settings' } as const, DEFAULT_SETTINGS, {
  shape: 'settings-1',
})
const nicAtom = atom({ plugin: 'vape-buddy', key: 'nic' } as const, { level: 0, hits: 0 }, { shape: 'nic-1' })

const SEGMENTS = 10
const LOW = 0x7bd88f
const MID = 0xffd166
const HIGH = 0xff5c5c

function meterColor(t: number): string {
  return hex(t < 0.5 ? mix(LOW, MID, t * 2) : mix(MID, HIGH, (t - 0.5) * 2))
}

function mood(level: number): string {
  if (level <= 0) return 'fresh lungs'
  if (level < 25) return "chillin'"
  if (level < 50) return "buzzin'"
  if (level < 75) return 'head rush'
  if (level < 100) return 'nic sick'
  return 'send help'
}

type Mount = { readonly requestId: string; readonly cols: number }
type Controls = { readonly kick: () => void }

export const register: Register = on => {
  // The animation lives here, not in $.state: a reload should start it clean.
  let ctl: Controls | null = null
  let anim: Anim = IDLE
  let look: Look = lookOf(DEFAULT_SETTINGS)
  let level = 0
  let hits = 0
  let quietSecs = 0
  let beat = 0
  let mount: Mount | null = null
  let isBusy = false
  let lastDeny: string | null = null

  const sway = (): number => {
    if (level < 75) return 0
    return (isQuiet(anim) ? beat : Math.floor(anim.tick / 5)) % 2
  }

  const cellsFor = (cols: number): string => pack(frame({ anim, look, nic: level, cols, sway: sway() }))

  /** Counts a hit; the caller saves the meter and kicks the animation. */
  const takeHit = (): NicMeter => {
    isBusy = true
    level = Math.min(100, level + PER_HIT)
    hits += 1
    quietSecs = 0
    anim = hit(anim)
    return { level, hits }
  }

  on('session.start', async ($, e, next) => {
    let ticker: Timer | null = null

    const draw = (): void => {
      const m = mount
      if (!m) return
      void $.ui.blit({ requestId: m.requestId, key: RASTER_KEY, cells: cellsFor(m.cols) }).then(
        r => {
          if (!r.deny) return
          lastDeny = r.deny
          if (mount === m) mount = null // off screen: the next render mounts again
        },
        () => undefined,
      )
    }

    const kick = (): void => {
      if (ticker) return
      ticker = $.clock.every(TICK_MS, () => {
        anim = step(anim, mount?.cols ?? MAX_RASTER_COLS, Math.random)
        draw()
        if (isQuiet(anim)) {
          ticker?.cancel()
          ticker = null
        }
      })
    }

    const blinkLoop = (): void => {
      $.clock.after(2500 + Math.random() * 4500, () => {
        if (isQuiet(anim) && !anim.isBlinking) {
          anim = { ...anim, isBlinking: true }
          draw()
          $.clock.after(150, () => {
            anim = { ...anim, isBlinking: false }
            draw()
          })
        }
        blinkLoop()
      })
    }

    await $.command.register({
      name: 'vape',
      description: 'Vape buddy: pick a flavor, device or smoke color, or take a hit',
      argumentHint: '[flavor | color <c> | smoke <c|rainbow> | hit | reset | off | on]',
    })
    const settings = parseSettings(await $.store.get(STORE_KEY))
    look = lookOf(settings)
    await update($, settingsAtom, () => settings)
    const nic = await read($, nicAtom)
    level = nic.level
    hits = nic.hits

    $.clock.every(1000, () => {
      beat += 1
      quietSecs += 1
      if (!isBusy && quietSecs >= QUIET_SECS && level > 0) {
        level = Math.max(0, level - DECAY_PER_SEC)
        if (level === 0) hits = 0
        void update($, nicAtom, (): NicMeter => ({ level, hits }))
      }
      if (level >= 75 && isQuiet(anim)) draw()
    })
    blinkLoop()
    ctl = { kick }

    return next(e)
  })

  on('prompt.submit', async ($, e, next) => {
    if (!e.command && !e.isMeta) {
      const nic = takeHit()
      ctl?.kick()
      await update($, nicAtom, () => nic)
    }

    return next(e)
  })

  on('session.state', ($, e, next) => {
    isBusy = e.status === 'busy'

    return next(e)
  })

  on('tool.call', ($, e, next) => {
    const nic = takeHit()
    ctl?.kick()
    void update($, nicAtom, () => nic).catch(() => undefined) // no tool waits on the meter

    return next(e)
  })

  on('command.run', { command: 'vape' }, async ($, e) => {
    const out = runCommand(await read($, settingsAtom), e.args, level)
    const settings = out.settings
    if (settings) {
      await $.store.set(STORE_KEY, settings)
      await update($, settingsAtom, (): VapeSettings => settings)
      look = lookOf(settings)
    }
    if (out.action === 'hit') {
      const nic = takeHit()
      ctl?.kick()
      await update($, nicAtom, () => nic)
    }
    if (out.action === 'reset') {
      level = 0
      hits = 0
      await update($, nicAtom, (): NicMeter => ({ level: 0, hits: 0 }))
    }

    const why = e.args.trim() === '' && lastDeny ? `\nlast frame refused: ${lastDeny}` : ''

    return { text: out.text + why, isTextDisplayOnly: true }
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const settings = await read($, settingsAtom)
    const nic = await read($, nicAtom)
    const isTerminal = e.surface === 'terminal'
    if (e.props.hasSurvey || settings.isHidden) {
      if (isTerminal) mount = null
      return next(e)
    }
    look = lookOf(settings)

    const pct = Math.round(nic.level)
    const lit = Math.round((nic.level / 100) * SEGMENTS)
    const flavor = flavorOf(settings.flavor)
    const width = e.props.bodyColumns
    const { Box, Text } = $.ui.resolve(e)

    const meter = (
      <Box>
        <Text dimColor>nic </Text>
        {Array.from({ length: SEGMENTS }, (_, i) =>
          i < lit ? <Text color={meterColor(i / (SEGMENTS - 1))}>▰</Text> : <Text dimColor>▱</Text>,
        )}
        <Text> {pct}%</Text>
      </Box>
    )
    const info = (
      <Box flexDirection="column" width={INFO_COLS} marginRight={2}>
        <Text bold color={hex(look.device)} wrap="truncate-end">
          {flavor.name}
        </Text>
        {meter}
        <Text dimColor wrap="truncate-end">
          {mood(nic.level)}
          {nic.hits > 0 ? ` · ${nic.hits} in a row` : ''}
        </Text>
      </Box>
    )

    if (e.surface !== 'terminal' || width < CRITTER_COLS + 6) {
      if (isTerminal) mount = null // another surface's drawing leaves the terminal's alone
      return (
        <Box width={width} justifyContent="flex-end">
          {info}
        </Box>
      )
    }

    const { Raster } = $.ui.resolve(e)
    const hasInfo = width >= INFO_COLS + 2 + CRITTER_COLS + 10
    const cols = Math.min(MAX_RASTER_COLS, width - (hasInfo ? INFO_COLS + 2 : 0))
    mount = e.props.isCollapsed ? null : { requestId: e.requestId, cols }

    return (
      <Box width={width} justifyContent="flex-end" alignItems="center">
        {hasInfo && info}
        <Raster key={RASTER_KEY} columns={cols} rows={ROWS} cells={cellsFor(cols)} />
      </Box>
    )
  })
}
