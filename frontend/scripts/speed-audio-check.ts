// Dev-only checks for the Mochi Speed soundscape logic, against a fake AudioContext:
// true-zero pause/menu bed, persisted mute, music ducking, scene layers, cue rate
// limits and context resume. What it sounds like still needs ears.
// Run with: bun scripts/speed-audio-check.ts
import { MUSIC_LAYERS, SpeedAudio, engineFrequency, loadMuted } from '../src/games/speed/engine/audio'

let failures = 0
function check(name: string, ok: boolean, detail = ''): void {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`)
  if (!ok) failures += 1
}

class FakeParam {
  value: number
  targets: number[] = []
  constructor(value = 0) {
    this.value = value
  }
  setValueAtTime(v: number): void {
    this.value = v
    this.targets.push(v)
  }
  setTargetAtTime(v: number): void {
    this.value = v
    this.targets.push(v)
  }
  linearRampToValueAtTime(v: number): void {
    this.value = v
    this.targets.push(v)
  }
  exponentialRampToValueAtTime(v: number): void {
    this.value = v
    this.targets.push(v)
  }
  cancelScheduledValues(): void {}
}

class FakeNode {
  connect<T>(dest: T): T {
    return dest
  }
}
class FakeGain extends FakeNode {
  gain = new FakeParam(1)
}
class FakeOsc extends FakeNode {
  type = 'sine'
  frequency = new FakeParam(440)
  started = 0
  start(): void {
    this.started += 1
  }
  stop(): void {}
}
class FakeFilter extends FakeNode {
  type = 'lowpass'
  frequency = new FakeParam(1000)
  Q = new FakeParam(1)
}
class FakeComp extends FakeNode {
  threshold = new FakeParam(0)
  knee = new FakeParam(0)
  ratio = new FakeParam(1)
  attack = new FakeParam(0)
  release = new FakeParam(0)
}
class FakeSource extends FakeNode {
  buffer: unknown = null
  loop = false
  start(): void {}
  stop(): void {}
}

class FakeContext {
  currentTime = 0
  sampleRate = 48000
  state = 'suspended'
  destination = new FakeNode()
  gains: FakeGain[] = []
  oscs: FakeOsc[] = []
  resumes = 0
  createGain(): FakeGain {
    const g = new FakeGain()
    this.gains.push(g)
    return g
  }
  createOscillator(): FakeOsc {
    const o = new FakeOsc()
    this.oscs.push(o)
    return o
  }
  createBiquadFilter(): FakeFilter {
    return new FakeFilter()
  }
  createDynamicsCompressor(): FakeComp {
    return new FakeComp()
  }
  createBuffer(_ch: number, length: number): { getChannelData: () => Float32Array } {
    return { getChannelData: () => new Float32Array(length) }
  }
  createBufferSource(): FakeSource {
    return new FakeSource()
  }
  resume(): Promise<void> {
    this.resumes += 1
    this.state = 'running'
    return Promise.resolve()
  }
  close(): Promise<void> {
    return Promise.resolve()
  }
}

function makeAudio(store = new Map<string, string>()) {
  const ctx = new FakeContext()
  const storage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
  }
  const audio = new SpeedAudio({
    createContext: () => ctx as unknown as AudioContext,
    storage,
    reducedMotion: false,
  })
  return { audio, ctx, store, storage }
}

// --- Scene table: pause is the only zero, intensity rises menu < race < final. ---
check('paused music level is a true zero', MUSIC_LAYERS.paused.level === 0)
check(
  'music intensity rises menu < countdown < race < final',
  MUSIC_LAYERS.menu.level < MUSIC_LAYERS.countdown.level &&
    MUSIC_LAYERS.countdown.level < MUSIC_LAYERS.race.level &&
    MUSIC_LAYERS.race.level < MUSIC_LAYERS.final.level,
)
check('menu has no drums/bass/arp', !MUSIC_LAYERS.menu.drums && !MUSIC_LAYERS.menu.bass && !MUSIC_LAYERS.menu.arp)
check('engine pitch rises with speed and boost', engineFrequency(0, false) < engineFrequency(0.5, false) && engineFrequency(0.5, false) < engineFrequency(0.5, true) && engineFrequency(1, true) < 300)

// --- Unlock creates + resumes (the invite-link / hidden-tab path). ---
{
  const { audio, ctx } = makeAudio()
  audio.unlock()
  check('unlock resumes a suspended context', ctx.resumes === 1 && ctx.state === 'running')
  ctx.state = 'suspended'
  audio.unlock()
  check('unlock resumes again after the tab hid', ctx.resumes === 2)
  audio.dispose()
}

// --- Menu bed is a true zero; racing bed is alive; pause silences everything. ---
{
  const { audio, ctx } = makeAudio()
  audio.unlock()
  // Build order: master, hidden, duck, music, sfx, ui, engine, sub, tyre, wind.
  const bedGains = () => [ctx.gains[6], ctx.gains[8], ctx.gains[9]]
  audio.setScene('menu')
  audio.update(null)
  check('menu: engine/tyre/wind gains reach 0', bedGains().every((g) => g.gain.value === 0))
  audio.setScene('race')
  for (let i = 0; i < 30; i += 1) audio.update({ speed01: 0.8, slide: 1, tier: 2, boosting: false, nitro: false })
  check('race: engine and tyre gains are up', bedGains()[0].gain.value > 0.05 && bedGains()[1].gain.value > 0.05,
    `engine=${bedGains()[0].gain.value.toFixed(3)} tyre=${bedGains()[1].gain.value.toFixed(3)}`)
  const musicGain = ctx.gains[3] // master, hidden, duck, music
  check('race: music bus at race level', Math.abs(musicGain.gain.value - MUSIC_LAYERS.race.level) < 0.001)
  audio.setScene('paused')
  check('pause: music bus target is 0', musicGain.gain.value === 0)
  check('pause: bed gains reach 0', bedGains().every((g) => g.gain.value === 0))
  audio.dispose()
}

// --- Scheduler: notes in race, none while paused or muted; final lap is denser. ---
{
  const { audio, ctx } = makeAudio()
  audio.unlock()
  audio.setScene('race')
  ctx.currentTime = 0.1
  audio.scheduleAhead()
  const raceNotes = ctx.oscs.length
  check('race: scheduler writes notes', raceNotes > 10, `${raceNotes} oscs`)
  audio.setScene('paused')
  ctx.currentTime = 2
  audio.scheduleAhead()
  check('paused: scheduler writes nothing', ctx.oscs.length === raceNotes)
  audio.setScene('race')
  audio.setMuted(true)
  ctx.currentTime = 4
  audio.scheduleAhead()
  check('muted: scheduler writes nothing', ctx.oscs.length === raceNotes)
  audio.dispose()
}
{
  const count = (scene: 'menu' | 'race' | 'final'): number => {
    const { audio, ctx } = makeAudio()
    audio.unlock()
    audio.setScene(scene)
    // Walk a full 4-bar loop in scheduler slices.
    for (let t = 0; t < 8; t += 0.25) {
      ctx.currentTime = t
      audio.scheduleAhead()
    }
    const n = ctx.oscs.length
    audio.dispose()
    return n
  }
  const menu = count('menu')
  const race = count('race')
  const final = count('final')
  check('loop density menu < race < final', menu < race && race < final, `menu=${menu} race=${race} final=${final}`)
}

// --- A mid-race gesture must not restart the music schedule (touch buttons). ---
{
  const { audio, ctx } = makeAudio()
  audio.unlock()
  audio.setScene('race')
  ctx.currentTime = 0.1
  audio.scheduleAhead()
  const scheduled = ctx.oscs.length
  audio.unlock() // pointerdown on a touch button: context already running
  audio.scheduleAhead()
  check('gesture while running schedules no duplicate notes', ctx.oscs.length === scheduled)
  audio.dispose()
}

// --- Ducking: an important cue dips the music and lets it back. ---
{
  const { audio, ctx } = makeAudio()
  audio.unlock()
  audio.setScene('race')
  const duck = ctx.gains[2]
  audio.cue('finalLap')
  check('final-lap cue ducks the music then releases', duck.gain.targets.includes(0.38) && duck.gain.targets[duck.gain.targets.length - 1] === 1,
    `targets=${duck.gain.targets.join(',')}`)
  audio.dispose()
}

// --- Cue rate limits + muted cues are silent. ---
{
  const { audio, ctx } = makeAudio()
  audio.unlock()
  audio.setScene('race')
  const before = ctx.oscs.length
  audio.cue('wrongWay')
  audio.cue('wrongWay')
  audio.cue('wrongWay')
  check('wrong-way warning does not machine-gun', ctx.oscs.length - before === 2, `${ctx.oscs.length - before} tones for 3 calls`)
  audio.setMuted(true)
  const mutedAt = ctx.oscs.length
  audio.cue('pickup')
  audio.cue('go')
  check('muted: cues make no voices', ctx.oscs.length === mutedAt)
  audio.dispose()
}

// --- Mute persists and is read back on the next visit. ---
{
  const store = new Map<string, string>()
  const first = makeAudio(store)
  first.audio.unlock()
  first.audio.setMuted(true)
  check('mute is persisted', store.get('mochiro.speed.muted') === '1' && loadMuted(first.storage))
  const master = first.ctx.gains[0]
  check('muted master reaches 0', master.gain.value === 0)
  first.audio.dispose()
  const second = makeAudio(store)
  check('next visit starts muted', second.audio.isMuted)
  second.audio.unlock()
  check('next visit master starts at 0', second.ctx.gains[0].gain.value === 0)
  second.audio.setMuted(false)
  check('unmute persists too', store.get('mochiro.speed.muted') === '0' && second.ctx.gains[0].gain.value > 0)
  second.audio.dispose()
}

console.log(failures === 0 ? '\nall audio checks passed' : `\n${failures} audio check(s) FAILED`)
process.exit(failures === 0 ? 0 : 1)
