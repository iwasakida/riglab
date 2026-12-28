import {timingInputs} from '../machine.js'
import readline from 'node:readline'
import {ready, Simulation, defaults, dt, travel} from '../physics.js'
import {presets} from '../presets.js'

await ready

const DIVERSE_PRESETS = [
 'single',
 'reverse',
 'narrow',
 'thick',
 'long',
 'triple',
 'd-ring-slope',
 'triangle-ring',
 'oval-narrow',
 'produce-offset',
 'laggy-cabinet',
 'tilted-triple'
]

// Hard-focus weighted mix: keeps all 12 diverse presets while giving extra samples
// to the tightest-tolerance presets so fine-tuning boosts weak spots without forgetting.
const HARD_FOCUS_PRESETS = [
 'single', 'single',
 'reverse',
 'narrow',
 'thick', 'thick', 'thick',
 'long', 'long',
 'triple',
 'd-ring-slope', 'd-ring-slope', 'd-ring-slope',
 'triangle-ring', 'triangle-ring',
 'oval-narrow', 'oval-narrow', 'oval-narrow',
 'produce-offset', 'produce-offset',
 'laggy-cabinet',
 'tilted-triple'
]

function mulberry32(seed) {
 let a = seed >>> 0
 return () => {
  a |= 0
  a = (a + 0x6d2b79f5) | 0
  let t = Math.imul(a ^ (a >>> 15), 1 | a)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
 }
}

function resolvePresetList(spec) {
 if (!spec) return ['single']
 if (spec === 'all') return presets.map(p => p.id)
 if (spec === 'diverse') return DIVERSE_PRESETS.filter(id => presets.some(p => p.id === id))
 if (spec === 'hard_focus') return HARD_FOCUS_PRESETS.filter(id => presets.some(p => p.id === id))
 if (spec === 'procedural_mix') return ['__procedural_mix__']
 if (Array.isArray(spec)) return spec
 return String(spec).split(',').map(s => s.trim()).filter(Boolean)
}

function buildObs(config, hook) {
 const yaw2 = (((config.ringYaw ?? 0) * Math.PI) / 180) * 2
 return [
  hook.apex.x / travel.right,
  hook.apex.z / travel.front,
  Math.sin(hook.yaw),
  Math.cos(hook.yaw),
  hook.opening,
  (config.hook ?? 48) / 80,
  (config.hookTilt ?? 0) / 30,
  (config.boardSlope ?? 0) / 20,
  (config.boardWidth ?? 180) / 250,
  (config.boardDepth ?? 140) / 200,
  (config.diameter ?? 100) / 150,
  (config.thickness ?? 8) / 16,
  (config.ringShape ?? 0) / 3,
  Math.sin(yaw2),
  Math.cos(yaw2),
  (config.ringSpin ?? 0) / 20,
  (config.chain ?? 155) / 300,
  config.damping ?? 0.35,
  (config.speed ?? 165) / 250,
  (config.stopLag ?? 0) / 150,
  config.friction ?? 0.5,
  (config.loadOffsetX ?? 0) / 60,
  (config.stroke ?? 255) / 350,
  config.winchMode ?? 1,
  Math.min(1, (config.bottomWait ?? 0) / 3500)
 ]
}

function generateProceduralConfig() {
 const pick = arr => arr[Math.floor(rng() * arr.length)]
 const range = (lo, hi) => lo + rng() * (hi - lo)
 const diameter = Math.round(range(65, 152))
 const thickness = Math.round(range(4, 13))
 const ringShape = pick([0, 0, 0, 1, 2, 3])
 const hook = Math.round(range(30, 66))
 const count = pick([1, 1, 1, 2, 3])
 const angle = pick([0, 90, 180, 270, Math.round(range(0, 360))])
 const chain = Math.round(range(105, 270))
 const stroke = Math.round(range(248, 310))
 const winchMode = pick([0, 1, 1])
 const bottomWait = pick([0, 0, 0, 550, 1500, 3100])
 const boardSlope = pick([0, 0, 0, 0, 6, 10, -6])
 const stopLag = pick([0, 0, 0, 40, 85])
 return {
  ...defaults,
  bars: 1,
  diameter,
  thickness,
  ringShape,
  ringMass: Math.round(range(55, 115)),
  ringYaw: Math.floor(rng() * 36) * 5,
  ringSpin: Math.round((rng() * 2 - 1) * 10),
  hook,
  hookOpening: +range(0.8, 1.25).toFixed(2),
  hookTilt: pick([0, 0, 0, 10, -10]),
  count,
  angle,
  spread: count === 3 ? pick([0, 35]) : 0,
  boardWidth: Math.round(range(135, 255)),
  boardDepth: Math.round(range(100, 165)),
  boardSlope,
  chain,
  beadChain: pick([0, 1]),
  damping: +range(0.14, 0.5).toFixed(2),
  speed: Math.round(range(135, 200)),
  accel: Math.round(range(360, 640)),
  brakeAccel: Math.round(range(550, 920)),
  stopLag,
  stroke,
  bottomWait,
  winchMode,
  mass: Math.round(range(220, 400)),
  friction: +range(0.3, 0.7).toFixed(2),
  metalFriction: +range(0.22, 0.34).toFixed(2)
 }
}

let presetList = ['single']
let rng = mulberry32(1)
let randomizeYaw = true
let randomizePhysics = false
let currentState = null

function sampleEpisode(overridePreset = null, overrideConfig = null) {
 let presetId
 let cfg
 if (!overridePreset && presetList[0] === '__procedural_mix__') {
  if (rng() < 0.5) {
   presetId = 'procedural'
   cfg = generateProceduralConfig()
  } else {
   const allIds = presets.map(p => p.id)
   presetId = allIds[Math.floor(rng() * allIds.length)]
   cfg = {...defaults, ...presets.find(p => p.id === presetId).config}
  }
 } else {
  presetId = overridePreset ?? presetList[Math.floor(rng() * presetList.length)]
  const base = presets.find(p => p.id === presetId)?.config
  if (!base) throw new Error(`Unknown preset: ${presetId}`)
  cfg = {...defaults, ...base}
 }
 if (presetId !== 'procedural' && randomizeYaw) {
  cfg.ringYaw = Math.floor(rng() * 36) * 5
  cfg.ringSpin = Math.round((rng() * 2 - 1) * 10)
 }
 if (randomizePhysics) {
  const j = (val, frac) => val * (1 + (rng() * 2 - 1) * frac)
  cfg.damping = Math.max(0.06, j(cfg.damping, 0.12))
  cfg.friction = Math.max(0.1, Math.min(1.0, j(cfg.friction, 0.1)))
  cfg.metalFriction = Math.max(0.1, Math.min(0.5, j(cfg.metalFriction, 0.1)))
  cfg.speed = Math.max(70, j(cfg.speed, 0.05))
  cfg.mass = Math.max(150, j(cfg.mass, 0.06))
 }
 if (overrideConfig) Object.assign(cfg, overrideConfig)

 // Extract target hook geometry via a lightweight probe sim
 const probe = new Simulation(cfg)
 let hook
 try {
  const hooks = probe.getHookWorldPositions()
  // Choose primary hook (closest to board center) for consistent multi-hook targeting
  hook = hooks.reduce((best, h) => {
   const dBest = Math.hypot(best.apex.x - 0.42, best.apex.z + 0.16)
   const dCur = Math.hypot(h.apex.x - 0.42, h.apex.z + 0.16)
   return dCur < dBest ? h : best
  }, hooks[0])
 } finally {
  probe.dispose()
 }

 const obs = buildObs(probe.effectiveConfig, hook)
 currentState = {presetId, config: cfg, hook, obs}
 return {obs, info: {presetId, ringYaw: cfg.ringYaw, config: cfg}}
}

function evaluateContextualAction(action, recordInputs = false) {
 const {presetId, config, hook, obs} = currentState
 // action = [ax, az, aw] in [-1, 1]
 const offsetX = Math.max(-1, Math.min(1, action[0] ?? 0)) * 0.95 // ±95 mm
 const offsetZ = Math.max(-1, Math.min(1, action[1] ?? 0)) * 0.95 // ±95 mm
 const waitSec = ((Math.max(-1, Math.min(1, action[2] ?? 0)) + 1) * 0.5) * 1.1 // 0..1.1 s

 const targetX = Math.max(travel.left + 0.05, Math.min(travel.right - 0.05, hook.apex.x + offsetX))
 const targetZ = Math.max(travel.back + 0.05, Math.min(travel.front - 0.05, hook.apex.z + offsetZ))
 const sim = new Simulation(config)
 const v = sim.effectiveConfig.speed / 100
 const rightSec = Math.max(0, (targetX - travel.left) / v)
 const backSec = Math.max(0, (travel.front - targetZ) / (sim.effectiveConfig.speedZ/100 || v))

 const inputs = recordInputs ? [] : null
 try {
  let minHookDist = Infinity
  for(const input of timingInputs(rightSec,backSec,waitSec,config)){
   sim.step(...input)
   if(inputs)inputs.push(input)
  }
  for (let i = 0; i < 28 / dt && !['won', 'miss'].includes(sim.phase); i++) {
   sim.step(0, 0, false)
   if (inputs) inputs.push([0, 0, false])
   if (i % 6 === 0) {
    const d = sim.getTelemetry().minHookDist
    if (d < minHookDist) minHookDist = d
   }
  }
  const won = sim.phase === 'won' && sim.hooked
  const hookedPeak = sim.hooked ? Math.min(2.0, sim.peak) : 0
  const reward = (won ? 10.0 : 0.0) + hookedPeak * 2.5 + Math.exp(-minHookDist * 3.0) * 2.5
  return {
   obs,
   reward,
   terminated: true,
   truncated: false,
   info: {
    presetId,
    won,
    hooked: sim.hooked,
    is_success: won,
    phase: sim.phase,
    winReason: sim.winReason,
    peak: sim.peak,
    minHookDist,
    offsetMm: {x: Math.round(offsetX * 100), z: Math.round(offsetZ * 100)},
    timing: {rightSec: +rightSec.toFixed(3), backSec: +backSec.toFixed(3), waitSec: +waitSec.toFixed(3)},
    ringYaw: config.ringYaw,
    ...(recordInputs ? {config, inputs} : {})
   }
  }
 } finally {
  sim.dispose()
 }
}

function respond(obj) {
 process.stdout.write(JSON.stringify(obj) + '\n')
}

const rl = readline.createInterface({input: process.stdin, crlfDelay: Infinity})
rl.on('line', line => {
 if (!line.trim()) return
 try {
  const msg = JSON.parse(line)
  if (msg.cmd === 'init') {
   presetList = resolvePresetList(msg.presets ?? msg.preset ?? 'diverse')
   rng = mulberry32(msg.seed ?? 1)
   randomizeYaw = msg.randomizeYaw ?? true
   randomizePhysics = msg.randomizePhysics ?? false
   respond({ok: true, obsDim: 25, presetCount: presetList[0] === '__procedural_mix__' ? presets.length : presetList.length})
  } else if (msg.cmd === 'reset') {
   if (msg.seed !== undefined) rng = mulberry32(msg.seed)
   const res = sampleEpisode(msg.preset ?? null, msg.config ?? null)
   respond({ok: true, ...res})
  } else if (msg.cmd === 'step') {
   const res = evaluateContextualAction(msg.action, Boolean(msg.recordInputs))
   respond({ok: true, ...res})
  } else if (msg.cmd === 'close') {
   respond({ok: true})
   process.exit(0)
  } else {
   respond({ok: false, error: `Unknown cmd: ${msg.cmd}`})
  }
 } catch (err) {
  respond({ok: false, error: err?.message ?? String(err)})
 }
})
