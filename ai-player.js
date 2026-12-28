import {Simulation, dt, travel} from './physics.js'

let cachedPolicy = null
let policyPromise = null

export async function loadAIPolicy(url = './ai-policy.json') {
 if (cachedPolicy) return cachedPolicy
 if (!policyPromise) {
  policyPromise = fetch(url).then(async res => {
   if (!res.ok) throw new Error(`AIモデルの読み込みに失敗しました (${res.status})`)
   cachedPolicy = await res.json()
   return cachedPolicy
  }).catch(err => {
   policyPromise = null
   throw err
  })
 }
 return policyPromise
}

export function runActor(policy, obs) {
 let x = obs.length > policy.obsDim ? obs.slice(0, policy.obsDim) : obs
 for (const layer of policy.layers) {
  const rows = layer.w.length
  const out = new Float64Array(rows)
  for (let i = 0; i < rows; i++) {
   let sum = layer.b[i]
   const row = layer.w[i]
   for (let j = 0; j < x.length; j++) sum += row[j] * x[j]
   if (layer.act === 'relu') out[i] = sum > 0 ? sum : 0
   else if (layer.act === 'tanh') out[i] = Math.tanh(sum)
   else out[i] = sum
  }
  x = out
 }
 return Array.from(x)
}

export function buildObsFromSim(sim, obsDim = 25) {
 const config = sim.effectiveConfig ?? sim.config
 const hooks = sim.getHookWorldPositions()
 const hook = hooks.reduce((best, h) => {
  const dBest = Math.hypot(best.apex.x - 0.42, best.apex.z + 0.16)
  const dCur = Math.hypot(h.apex.x - 0.42, h.apex.z + 0.16)
  return dCur < dBest ? h : best
 }, hooks[0])

 const yaw2 = (((config.ringYaw ?? 0) * Math.PI) / 180) * 2
 const fullObs = [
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
 return {obs: fullObs.slice(0, obsDim), hook, config}
}

export function buildInputsForOffset(config, hook, offsetX, offsetZ, waitSec) {
 const targetX = Math.max(travel.left + 0.05, Math.min(travel.right - 0.05, hook.apex.x + offsetX))
 const targetZ = Math.max(travel.back + 0.05, Math.min(travel.front - 0.05, hook.apex.z + offsetZ))
 const v = (config.speed ?? 165) / 100
 const rightSec = Math.max(0, (targetX - travel.left) / v)
 const backSec = Math.max(0, (travel.front - targetZ) / v)

 const rTicks = Math.round(rightSec / dt)
 const bTicks = Math.round(backSec / dt)
 const wTicks = Math.round(Math.max(0, waitSec) / dt)
 const inputs = []
 for (let i = 0; i < rTicks; i++) inputs.push([1, 0, false])
 for (let i = 0; i < bTicks; i++) inputs.push([0, -1, false])
 for (let i = 0; i < wTicks; i++) inputs.push([0, 0, false])
 inputs.push([0, 0, true])
 return {
  offsetMm: {x: Math.round(offsetX * 100), z: Math.round(offsetZ * 100)},
  timing: {rightSec: +rightSec.toFixed(3), backSec: +backSec.toFixed(3), waitSec: +waitSec.toFixed(3)},
  inputs
 }
}

export function planAIPlay(policy, sim) {
 const {obs, hook, config} = buildObsFromSim(sim, policy.obsDim ?? 22)
 const action = runActor(policy, obs)
 const clamp = v => Math.max(-1, Math.min(1, v ?? 0))
 const offsetX = clamp(action[0]) * 0.95
 const offsetZ = clamp(action[1]) * 0.95
 const waitSec = ((clamp(action[2]) + 1) * 0.5) * 1.1
 const built = buildInputsForOffset(config, hook, offsetX, offsetZ, waitSec)
 return {action, hook, config, ...built}
}

export function evalOffsetCandidate(rawConfig, hook, effConfig, dx, dz, waitSec) {
 const built = buildInputsForOffset(effConfig, hook, dx, dz, waitSec)
 const s = new Simulation(rawConfig)
 try {
  let minHookDist = Infinity
  for (const [x, z, drop] of built.inputs) s.step(x, z, drop)
  const low = Math.max(0.35, s.home - (effConfig.stroke ?? 255) / 100)
  const earlyAbortY = low + (s.home - low) * 0.45
  const maxSteps = Math.round(20 / dt)
  for (let i = 0; i < maxSteps && !['won', 'miss'].includes(s.phase); i++) {
   s.step(0, 0, false)
   // Fast early-abort: if the crane is already halfway reeled up with zero hook contact or board lift, it's a clean miss.
   if (s.phase === 'up' && !s.hooked && s.peak < 0.05 && s.pos.y > earlyAbortY) break
   if (i % 18 === 0) {
    const d = s.getTelemetry().minHookDist
    if (d < minHookDist) minHookDist = d
   }
  }
  const won = s.phase === 'won' && s.hooked
  const score = (won ? 100 : 0) + (s.hooked ? s.peak * 20 : 0) - minHookDist * 5
  return {won, hooked: s.hooked, peak: s.peak, score, ...built}
 } finally {
  s.dispose()
 }
}

export function buildAdaptationPlan(policy, rawConfig) {
 const probe = new Simulation(rawConfig)
 let neuralPlan, ringR
 try {
  neuralPlan = planAIPlay(policy, probe)
  ringR = probe.r
 } finally {
  probe.dispose()
 }

 const {hook, config: effConfig} = neuralPlan
 const dx0 = neuralPlan.offsetMm.x / 100
 const dz0 = neuralPlan.offsetMm.z / 100
 const w0 = neuralPlan.timing.waitSec

 const openX = Math.sin(hook.yaw)
 const openZ = Math.cos(hook.yaw)
 const perpX = openZ
 const perpZ = -openX
 const cands = []
 const seen = new Set()
 const add = (dx, dz, w) => {
  const key = `${Math.round(dx * 20)}_${Math.round(dz * 20)}_${Math.round(w * 10)}`
  if (seen.has(key)) return
  seen.add(key)
  cands.push([dx, dz, w])
 }

 // Prioritize: 1) Hook opening direction scaled to ring radius, 2) neural neighborhood, 3) coarse fallback
 for (const fOpen of [0.55, 0.75, 0.35, 0.95, 0.15]) {
  for (const fPerp of [0, -0.3, 0.3, -0.55, 0.55]) {
   const dx = openX * ringR * fOpen + perpX * ringR * fPerp
   const dz = openZ * ringR * fOpen + perpZ * ringR * fPerp
   add(dx, dz, 0)
  }
 }
 for (const [ddx, ddz] of [[0.2, 0], [-0.2, 0], [0, -0.2], [0, 0.2], [0.25, -0.2], [-0.25, -0.2]]) {
  add(dx0 + ddx, dz0 + ddz, w0)
  add(dx0 + ddx, dz0 + ddz, 0)
 }

 return {
  hook: {apex: {x: hook.apex.x, y: hook.apex.y, z: hook.apex.z}, yaw: hook.yaw, opening: hook.opening},
  effConfig,
  neuralCand: [dx0, dz0, w0],
  candidates: cands.slice(0, 28)
 }
}

/**
 * Synchronous single-thread adapter (used by Node.js tests).
 * Browser UI uses parallel Web Workers with buildAdaptationPlan + evalOffsetCandidate.
 */
export function adaptAIPlay(policy, rawConfig, onProgress = null) {
 const {hook, effConfig, neuralCand, candidates} = buildAdaptationPlan(policy, rawConfig)
 const first = evalOffsetCandidate(rawConfig, hook, effConfig, ...neuralCand)
 if (first.won) return {...first, adapted: false, trials: 1}

 let best = first
 for (let i = 0; i < candidates.length; i++) {
  if (onProgress) onProgress(i + 1, candidates.length)
  const res = evalOffsetCandidate(rawConfig, hook, effConfig, ...candidates[i])
  if (res.score > best.score) best = res
  if (res.won) return {...res, adapted: true, trials: i + 2}
 }
 return {...best, adapted: true, trials: candidates.length + 1}
}
