import readline from 'node:readline'
import {ready, defaults} from '../physics.js'
import {presets} from '../presets.js'
import {RingGameEnv} from '../rl-env.js'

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

let env = null
let fastForwardDrop = true
let presetList = []
let baseOverrides = {}
let currentPresetId = 'default'
let presetRng = mulberry32(1)

function resolvePresetList(spec) {
 if (!spec) return []
 if (spec === 'all') return presets.map(p => p.id)
 if (spec === 'diverse') return DIVERSE_PRESETS.filter(id => presets.some(p => p.id === id))
 if (Array.isArray(spec)) return spec
 return String(spec).split(',').map(s => s.trim()).filter(Boolean)
}

function makeConfig(presetId, overrides = {}) {
 const base = presetId ? presets.find(p => p.id === presetId)?.config : defaults
 if (presetId && !base) throw new Error(`Unknown preset: ${presetId}`)
 return {...defaults, ...(base ?? {}), ...baseOverrides, ...overrides}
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
   env?.dispose()
   baseOverrides = msg.config ?? {}
   presetList = resolvePresetList(msg.presets)
   presetRng = mulberry32((msg.seed ?? 1) + 7919)
   currentPresetId = presetList.length ? presetList[0] : (msg.preset ?? 'default')
   const config = makeConfig(currentPresetId === 'default' ? null : currentPresetId)
   fastForwardDrop = msg.fastForwardDrop ?? true
   env = new RingGameEnv({
    config,
    actionRepeat: msg.actionRepeat ?? 12,
    maxSteps: msg.maxSteps,
    randomize: Boolean(msg.randomize),
    domainRandomization: msg.domainRandomization,
    seed: msg.seed ?? 1
   })
   respond({ok: true, obsDim: 30, preset: currentPresetId, presetCount: presetList.length || 1})
  } else if (msg.cmd === 'reset') {
   if (!env) env = new RingGameEnv()
   if (msg.seed !== undefined) presetRng = mulberry32(msg.seed + 7919)
   let chosenPreset = msg.preset ?? currentPresetId
   if (!msg.preset && presetList.length > 1) {
    chosenPreset = presetList[Math.floor(presetRng() * presetList.length)]
   }
   currentPresetId = chosenPreset
   const cfg = (presetList.length > 1 || msg.config || msg.preset)
    ? makeConfig(chosenPreset === 'default' ? null : chosenPreset, msg.config)
    : undefined
   const res = env.reset({seed: msg.seed, config: cfg})
   respond({ok: true, obs: res.obs, info: {...res.info, presetId: currentPresetId}})
  } else if (msg.cmd === 'step') {
   if (!env) throw new Error('Environment not initialized')
   let res = env.step(msg.action)
   let totalReward = res.reward
   if (fastForwardDrop && !res.terminated && !res.truncated && env.sim.phase !== 'aim') {
    while (!res.terminated && !res.truncated) {
     res = env.step(0)
     totalReward += res.reward
    }
   }
   respond({
    ok: true,
    obs: res.obs,
    reward: totalReward,
    terminated: res.terminated,
    truncated: res.truncated,
    info: {...res.info, presetId: currentPresetId}
   })
  } else if (msg.cmd === 'close') {
   env?.dispose()
   env = null
   respond({ok: true})
   process.exit(0)
  } else {
   respond({ok: false, error: `Unknown cmd: ${msg.cmd}`})
  }
 } catch (err) {
  respond({ok: false, error: err?.message ?? String(err)})
 }
})

rl.on('close', () => {
 env?.dispose()
 process.exit(0)
})
