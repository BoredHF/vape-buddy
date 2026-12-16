import { describe, expect, mock, test } from 'claude-code/testing'
import type { CommandRunInput, On } from 'claude-code'

import { parseColor, parseSettings, runCommand, DEFAULT_SETTINGS } from '../hooks/flavors'
import { IDLE, ROWS, frame, hit, isQuiet, pack, step } from '../hooks/sprite'

const BAND = {
  plugin: 'vape-buddy',
  component: 'AbovePrompt',
  requestId: 'band',
  props: {
    hasSurvey: false,
    isCollapsed: false,
    isWorking: true,
    maxRows: 12,
    bodyColumns: 100,
    scroll: { offset: 0, bodyRows: 11 },
    view: {},
  },
} as const

/** Stand-ins for the engine beneath the mod; returns the blits it was sent. */
function engine(on: On, store: Record<string, unknown> = {}) {
  const blits: string[] = []
  mock.store(on, store)
  const clock = mock.clock(on)
  on('command.register', () => ({ value: { command: 'vape' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('tool.call', () => ({ result: {} }))
  on('ui.blit', (_, e) => {
    if ('cells' in e) blits.push(e.cells)
    return { value: {} }
  })

  return { blits, clock }
}

const START = { cwd: '/', surface: 'terminal', isInteractive: true } as const

// The kit fills in where a run came from; the test names only the line.
const vape = (args: string) => ({ command: 'vape', args }) as CommandRunInput

function decodedBytes(b64: string): number {
  const pad = b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0
  return (b64.length / 4) * 3 - pad
}

describe('the band', () => {
  test('draws the critter right-aligned, with the meter beside it', async ($, on) => {
    engine(on)
    await $.session.start(START)
    const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })

    const tree = await ui.drawn()
    expect(tree).toMatchObject({ type: 'Box', props: { justifyContent: 'flex-end', width: 100 } })
    const raster = await ui.find({ type: 'Raster' })
    expect(raster?.props.rows).toBe(ROWS)
    const cols = raster?.props.columns as number
    expect(decodedBytes(raster?.props.cells as string)).toBe(cols * ROWS * 12)
    expect((await ui.find({ type: 'Text', text: /fresh lungs/ }))?.text).toBe('fresh lungs')
    await ui.unmount()
  })

  test('each tool call raises the nicotine meter and animates a puff', async ($, on) => {
    const { blits, clock } = engine(on)
    await $.session.start(START)
    const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })

    for (let i = 0; i < 3; i++) await $.tool.call({ tool: 'Bash', command: 'ls' })
    await clock.advance(400)

    expect((await ui.find({ type: 'Text', text: /%/ }))?.text).toBe(' 21%')
    expect((await ui.find({ type: 'Text', text: /in a row/ }))?.text).toContain('3 in a row')
    expect(blits.length).toBeGreaterThan(2)
    await ui.unmount()
  })

  test('the meter holds through a slow turn and wears off once it ends', async ($, on) => {
    const { clock } = engine(on)
    on('session.state', (_, e) => ({ status: e.status }))
    await $.session.start(START)
    const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
    const pct = async () => (await ui.find({ type: 'Text', text: /%/ }))?.text

    await $.session.state({ status: 'busy' })
    for (let i = 0; i < 5; i++) {
      await $.tool.call({ tool: 'Bash', command: 'ls' })
      await clock.advance(10_000)
    }
    expect(await pct()).toBe(' 35%')

    await $.session.state({ status: 'idle' })
    await clock.advance(10_000)
    expect(await pct()).toBe(' 15%') // quiet since the last call: 2 a second from the turn's end
    await clock.advance(30_000)
    expect(await pct()).toBe(' 0%')
    await ui.unmount()
  })

  test('/vape picks a flavor and colors', async ($, on) => {
    engine(on)
    await $.session.start(START)

    const picked = await $.command.run(vape('blue razz'))
    expect(picked.text).toBe('now vaping blue razz')
    await $.command.run(vape('smoke rainbow'))
    await $.command.run(vape('color pink'))
    const bad = await $.command.run(vape('smoke plaid'))
    expect(bad.text).toContain('unknown smoke color')

    const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
    const name = await ui.find({ type: 'Text', text: /blue razz/ })
    expect(name?.props.color).toBe('#ff8fd8')
    await ui.unmount()
  })

  test('saved settings come back next session', async ($, on) => {
    engine(on, { settings: { flavor: 'mint ice', device: null, smoke: null, isHidden: false } })
    await $.session.start(START)
    const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })

    expect(await ui.find({ type: 'Text', text: /mint ice/ })).toBeDefined()
    await ui.unmount()
  })

  test('off hides the band; other surfaces get the meter without the raster', async ($, on) => {
    engine(on)
    await $.session.start(START)

    for (const surface of ['desktop', 'vscode', 'mobile'] as const) {
      const ui = await $.ui.mount({ ...BAND, surface })
      expect(await ui.find({ type: 'Raster' })).toBeUndefined()
      expect(await ui.find({ type: 'Text', text: /%/ })).toBeDefined()
      await ui.unmount()
    }

    await $.command.run(vape('off'))
    const hidden = await $.ui.mount({ ...BAND, surface: 'terminal' })
    expect(await hidden.find({ type: 'Raster' })).toBeUndefined()
    await hidden.unmount()
  })
})

describe('the pure parts', () => {
  test('a puff runs through its phases and its smoke clears', () => {
    let a = hit(IDLE)
    const seen = new Set<string>()
    for (let i = 0; i < 120; i++) {
      a = step(a, 34, () => 0.5)
      seen.add(a.phase)
    }
    expect([...seen].sort()).toEqual(['exhale', 'idle', 'inhale', 'lower', 'raise'])
    expect(isQuiet(a)).toBe(true)
  })

  test('every frame packs to whole cells', () => {
    const look = { device: 0x3a86ff, smoke: 'rainbow' as const, led: 0xffffff }
    let a = hit(IDLE)
    for (let i = 0; i < 30; i++) {
      a = step(a, 30, Math.random)
      const cells = frame({ anim: a, look, nic: 80, cols: 30, sway: i % 2 })
      expect(cells.length).toBe(30 * ROWS)
      expect(decodedBytes(pack(cells))).toBe(30 * ROWS * 12)
    }
  })

  test('colors and stored settings parse safely', () => {
    expect(parseColor('pink')).toBe(0xff8fd8)
    expect(parseColor('#0f0')).toBe(0x00ff00)
    expect(parseColor('nope')).toBeNull()
    expect(parseSettings('garbage')).toEqual(DEFAULT_SETTINGS)
    expect(parseSettings({ flavor: 'grape', device: -4, smoke: 'rainbow' })).toEqual({
      flavor: 'grape',
      device: null,
      smoke: 'rainbow',
      isHidden: false,
    })
    expect(runCommand(DEFAULT_SETTINGS, 'mango', 0).settings?.flavor).toBe('mango ice')
    expect(runCommand(DEFAULT_SETTINGS, 'ice', 0).text).toContain('no flavor')
  })

  test('shorthands: c, s, f and smoke r', () => {
    expect(runCommand(DEFAULT_SETTINGS, 'c orange', 0).settings?.device).toBe(0xff9f1c)
    expect(runCommand(DEFAULT_SETTINGS, 's pink', 0).settings?.smoke).toBe(0xff8fd8)
    expect(runCommand(DEFAULT_SETTINGS, 'smoke r', 0).settings?.smoke).toBe('rainbow')
    expect(runCommand(DEFAULT_SETTINGS, 'f pineapple', 0).settings?.flavor).toBe('pineapple')
    expect(runCommand(DEFAULT_SETTINGS, 'flavor pineapple', 0).settings?.flavor).toBe('pineapple')
  })
})
