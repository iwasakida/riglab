import {timingInputs} from './machine.js'
import {Simulation, defaults, dt, travel} from './physics.js'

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

const defaultDR = {
 damping: 0.15,
 friction: 0.12,
 metalFriction: 0.15,
 speed: 0.06,
 accel: 0.1,
 brakeAccel: 0.1,
 mass: 0.08,
 ringYawDeg: 90,
 ringSpinDeg: 14
}

export class RingGameEnv {
 constructor(options = {}) {
  this.baseConfig = {...defaults, ...(options.config ?? {})}
  this.actionRepeat = options.actionRepeat ?? 12 // 15 Hz control over 180 Hz physics
  this.maxSteps = options.maxSteps ?? ((this.baseConfig.transport || this.baseConfig.bottomWait>550) ? Math.ceil(30/dt/this.actionRepeat) : 120)
  this.randomize = options.randomize ?? false
  this.dr = {...defaultDR, ...(options.domainRandomization ?? {})}
  this.sim = null
  this.stepCount = 0
  this.prevPeak = 0
  this.bestXZDist = Infinity
  this.minDrop3DDist = Infinity
  this.rng = mulberry32(options.seed ?? 1)
 }

 _sampleConfig() {
  const c = {...this.baseConfig}
  if (!this.randomize) return c
  const jitter = (val, frac) => val * (1 + (this.rng() * 2 - 1) * frac)
  c.damping = Math.max(0.05, jitter(c.damping, this.dr.damping))
  c.friction = Math.max(0.1, Math.min(1.0, jitter(c.friction, this.dr.friction)))
  c.metalFriction = Math.max(0.08, Math.min(0.6, jitter(c.metalFriction, this.dr.metalFriction)))
  c.speed = Math.max(70, jitter(c.speed, this.dr.speed))
  c.accel = Math.max(150, jitter(c.accel, this.dr.accel))
  c.brakeAccel = Math.max(150, jitter(c.brakeAccel, this.dr.brakeAccel))
  c.mass = Math.max(150, jitter(c.mass, this.dr.mass))
  c.ringYaw = (c.ringYaw + (this.rng() * 2 - 1) * this.dr.ringYawDeg + 360) % 360
  c.ringSpin = (this.rng() * 2 - 1) * (this.dr.ringSpinDeg ?? 0)
  return c
 }

 reset(options = {}) {
  if (options.seed !== undefined) this.rng = mulberry32(options.seed)
  if (options.config) this.baseConfig = {...defaults, ...options.config}
  this.sim?.dispose()
  const sampled = this._sampleConfig()
  this.sim = new Simulation(sampled)
  this.stepCount = 0
  this.prevPeak = 0
  this.bestXZDist = Infinity
  this.minDrop3DDist = Infinity
  const {obs, info} = this._observe()
  this.bestXZDist = info.minXZDist
  return {obs, info: {...info, config: sampled}}
 }

 _decodeAction(action) {
  if (typeof action === 'number') {
   switch (action) {
    case 1: return [1, 0, false]
    case 2: return [-1, 0, false]
    case 3: return [0, -1, false]
    case 4: return [0, 1, false]
    case 5: return [0, 0, true]
    default: return [0, 0, false]
   }
  }
  return [action?.x ?? 0, action?.z ?? 0, Boolean(action?.drop)]
 }

 _observe() {
  const s = this.sim
  const tel = s.getTelemetry()
  const hooks = s.getHookWorldPositions()
  let closest = hooks[0]
  let minDist = Infinity
  let minXZDist = Infinity
  for (const h of hooks) {
   const dx = tel.ringPos.x - h.apex.x
   const dy = tel.ringPos.y - h.apex.y
   const dz = tel.ringPos.z - h.apex.z
   const d = Math.hypot(dx, dy, dz)
   const xz = Math.hypot(dx, dz)
   if (xz < minXZDist) {
    minXZDist = xz
    closest = h
   }
   if (d < minDist) minDist = d
  }
  const rq = s.ring.rotation()
  // Local (0,0,1) rotated by ring quaternion gives the 3D ring plane normal (captures both tilt and yaw)
  const normalX = 2 * (rq.x * rq.z + rq.w * rq.y)
  const normalY = 2 * (rq.y * rq.z - rq.w * rq.x)
  const normalZ = 1 - 2 * (rq.x * rq.x + rq.y * rq.y)
  const phaseCode = {aim: 0, preDrop:.1, carry:.95, down: 0.25, settle: 0.5, up: 0.75, hold: 0.9, won: 1, miss: 1}[s.phase] ?? 0
  const cfg = s.effectiveConfig
  const obs = [
   tel.pos.x / travel.right,
   (tel.pos.y - 0.35) / Math.max(0.5, s.home),
   tel.pos.z / travel.front,
   tel.vel.x / 3,
   tel.vel.y / 3,
   tel.vel.z / 3,
   tel.ringPos.x - closest.apex.x,
   tel.ringPos.y - closest.apex.y,
   tel.ringPos.z - closest.apex.z,
   tel.ringVel.x / 5,
   tel.ringVel.y / 5,
   tel.ringVel.z / 5,
   normalX,
   normalY,
   normalZ,
   tel.swingAngle / 90,
   Math.sin(closest.yaw),
   Math.cos(closest.yaw),
   closest.opening,
   tel.lift,
   tel.boardTilt / 90,
   tel.cableLen / Math.max(0.5, s.maxCable ?? 3),
   phaseCode,
   (cfg.diameter ?? 100) / 150,
   (cfg.thickness ?? 8) / 16,
   (cfg.ringShape ?? 0) / 3,
   (cfg.hook ?? 48) / 80,
   (cfg.boardSlope ?? 0) / 20,
   (cfg.chain ?? 155) / 300,
   (cfg.stopLag ?? 0) / 150
  ]
  return {obs, info: {...tel, minHookDist: minDist, minXZDist}}
 }

 step(action) {
  const [x, z, drop] = this._decodeAction(action)
  const wasAim = this.sim.phase === 'aim'
  const preXZ = this._observe().info.minXZDist
  for (let i = 0; i < this.actionRepeat; i++) {
   this.sim.step(x, z, drop && i === 0)
   if (this.sim.phase !== 'aim') {
    const d3 = this.sim.getTelemetry().minHookDist
    if (d3 < this.minDrop3DDist) this.minDrop3DDist = d3
   }
   if (this.sim.phase === 'won' || this.sim.phase === 'miss') break
  }
  this.stepCount++
  const {obs, info} = this._observe()

  // Anti-reward-hacking dense shaping:
  // 1) During aim: reward horizontal XZ progress toward the hook only (dropping does NOT grant free Y reward).
  // 2) Penalize dropping when far away from the hook horizontally.
  // 3) At terminal outcome: reward close 3D approach during descent, board lift, and big win bonus.
  let reward = -0.005
  if (info.phase === 'aim' && info.minXZDist < this.bestXZDist) {
   reward += (this.bestXZDist - info.minXZDist) * 1.2
   this.bestXZDist = info.minXZDist
  }
  if (wasAim && drop && preXZ > 1.1) {
   reward -= 1.0
  }
  if (this.sim.hooked && info.peak > this.prevPeak) {
   reward += (info.peak - this.prevPeak) * 5.0
   this.prevPeak = info.peak
  }
  const terminated = info.phase === 'won' || info.phase === 'miss'
  const truncated = !terminated && this.stepCount >= this.maxSteps
  if (terminated) {
   if (Number.isFinite(this.minDrop3DDist)) {
    reward += Math.exp(-this.minDrop3DDist * 2.5) * 2.0
   }
   if (info.phase === 'won') reward += 20.0
  } else if (truncated) {
   reward -= 3.0
  }

  return {obs, reward, terminated, truncated, info}
 }

 dispose() {
  this.sim?.dispose()
  this.sim = null
 }
}

/**
 * Evaluate a 3-parameter timing policy (right hold, back hold, wait before drop) in seconds.
 * Useful for CMA-ES, Bayesian Optimization, or grid search baselines.
 */
export function evaluateTiming(rightSec, backSec, waitSec = 0, config = {}) {
 const sim = new Simulation(config)
 try {
  let minHookDist = Infinity
  for(const input of timingInputs(rightSec,backSec,waitSec,config)){
   sim.step(...input)
  }
  for (let i = 0; i < 28 / dt && !['won', 'miss'].includes(sim.phase); i++) {
   sim.step(0, 0, false)
   if (i % 6 === 0) {
    const d = sim.getTelemetry().minHookDist
    if (d < minHookDist) minHookDist = d
   }
  }
  const won = sim.phase === 'won'
  const reward = (won ? 10 : 0) + sim.peak * 4 - minHookDist * 0.5
  return {won, phase: sim.phase, peak: sim.peak, minHookDist, time: sim.time, reward}
 } finally {
  sim.dispose()
 }
}
