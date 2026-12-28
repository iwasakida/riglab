import {machineDefaults} from './machine.js'
import {Wire} from './wire.js'
import {PlateContacts} from './contacts.js'
import {layouts} from './hook-layouts.js'
import R from '@dimforge/rapier3d-compat'
import {Vector3, Quaternion} from 'three'

export const ready = R.init()

export const defaults = {
 ...machineDefaults,
 ringDensity: 0,
 linkDetail: 1,
 kineticRatio: 0.78,
 hookModulus: 200,
 wireDensity: 12,
 cabinetId: 0,
 cabinetVariation: 8,
 layout: 0,
 beadChain: 0,
 connector: 0,
 finish: 0,
 load: 0,
 loadOffsetX: 0,
 loadLength: 62.5,
 torsion: 0.45,
 stallTorque: 160,
 drumRadius: 10,
 ringMass: 85,
 diameter: 100,
 thickness: 8,
 ringShape: 0,
 ringYaw: 0,
 ringSpin: 0,
 bars: 0,
 boardWidth: 240,
 boardDepth: 175,
 boardSlope: 0,
 count: 1,
 angle: 0,
 spread: 0,
 edge: 0,
 hook: 48,
 hookThickness: 6.4,
 hookOpening: 1.0,
 hookTip: 0.34,
 hookReturn: 0.35,
 hookTilt: 0,
 chain: 155,
 damping: 0.35,
 speed: 165,
 accel: 420,
 brakeAccel: 650,
 stopLag: 0,
 dropSpeed: 165,
 liftSpeed: 145,
 mass: 360,
 friction: 0.5,
 metalFriction: 0.28,
 stroke: 255,
 controlMode: 0,
 winchMode: 1
}

export const dt = 1 / 180
const v = (x, y, z) => new Vector3(x, y, z)
const up = v(0, 1, 0)
export const travel = {left: -2.25, right: 2.25, front: 1.4, back: -1.4}

// Keep nominal settings replayable. A cabinet draws its tolerances once,
// independently of the per-play ring orientation and RL randomization.
export function cabinetSettings(config) {
 const c = {...config}
 let seed = c.cabinetId >>> 0
 if (!seed || !c.cabinetVariation) return c
 const spread = Math.max(0, Math.min(20, c.cabinetVariation)) / 100
 const deviation = () => {
  seed ^= seed << 13
  seed ^= seed >>> 17
  seed ^= seed << 5
  return ((seed >>> 0) / 2147483648 - 1) * spread
 }
 // Mix small consecutive cabinet numbers before sampling.
 for (let i = 0; i < 4; i++) deviation()
 for (const key of ['speed','accel','brakeAccel','dropSpeed','liftSpeed','stallTorque','friction','metalFriction','damping']) {
  c[key] *= 1 + deviation()
 }
 for (const key of ['speedZ','accelZ','brakeZ']) if (c[key]) c[key]*=1+deviation()
 c.stopLag = Math.max(0, Math.round(c.stopLag + 200 * (spread + deviation())))
 return c
}

export class Simulation {
 constructor(config = {}) {
  this.config = {...defaults, ...config}
  // A suspended prize needs clearance below the plate.
  if (this.config.load) this.config.bars = 1
  this.effectiveConfig = cabinetSettings(this.config)
  const c = this.effectiveConfig
  this.world = new R.World(v(0, -98.1, 0))
  this.world.timestep = dt
  this.world.numSolverIterations = 10
  this.parts = []
  this.axisLock = 0
  this.prevInput = [0,0]
  this.coast = [0,0]
  this.wasRight = false
  this.plateHalf = c.plateThickness/200
  if(c.plateDensity) c.mass = c.boardWidth*c.boardDepth*c.plateThickness*c.plateDensity/1000
  this.phase = 'aim' 
  this.winReason = null
  this.hooked = false
  this.engaged = false
  this.nextButton = 'right'
  this.heldButton = null
  this.heldDirs = new Set()
  this.time = 0
  this.timer = 0
  this.held = 0
  this.peak = 0
  this._lagTicks = Math.max(0, Math.round((c.stopLag ?? 0) / 1000 / dt))
  this._inputQueue = []
  this.r = (c.diameter - c.thickness) / 200
  this.home = 2*this.plateHalf + c.connector / 100 + c.chain / 100 + 2 * this.r + 0.09 + 2.26
  this.pos = v(travel.left, this.home, travel.front)
  this.vel = v(0, 0, 0)

  const body = (desc, p) => this.world.createRigidBody(desc.setTranslation(p.x, p.y, p.z))
  const dyn = (ccd = false) => R.RigidBodyDesc.dynamic().setCanSleep(false).setCcdEnabled(ccd)
  this.anchor = body(R.RigidBodyDesc.kinematicPositionBased(), this.pos)

  const shape = (b, s, m, fric = c.friction, rest = 0.025) =>
   this.world.createCollider(s.setMass(m).setFriction(fric).setRestitution(rest), b)

  const rod = (b, a, d, r, m, kind, fric = c.metalFriction) => {
   const delta = d.clone().sub(a)
   const mid = a.clone().lerp(d, 0.5)
   const q = new Quaternion().setFromUnitVectors(up, delta.clone().normalize())
   const collider = shape(b, R.ColliderDesc.capsule(delta.length() / 2, r).setTranslation(mid.x, mid.y, mid.z).setRotation(q), m, fric)
   const part = {b, a, d, r, kind, collider}
   this.parts.push(part)
   return part
  }

  this.width = c.boardWidth / 100
  this.depth = c.boardDepth / 100
  this.pitDepth = 1.8

  const floor = body(R.RigidBodyDesc.fixed(), v(0, -this.pitDepth - 0.10, 0))
  shape(floor, R.ColliderDesc.cuboid(3.1, 0.1, 2.05), 0, c.friction)

  const slopeRad = ((c.boardSlope ?? 0) * Math.PI) / 180
  const slopeQ = new Quaternion().setFromAxisAngle(v(1, 0, 0), slopeRad)
  const barYAt = z => -0.055 / Math.cos(slopeRad) - (z + 0.16) * Math.tan(slopeRad)
  this.supports = c.bars ? [-1, 1].map(side => -0.16 + side * this.depth * 0.35) : []
  this.supportBars = this.supports.map(z => ({z, y: barYAt(z)}))
  if (!c.bars) {
   this.pedestalCenter = v(0, -this.pitDepth / 2, 0).applyQuaternion(slopeQ).add(v(0.42, 0, -0.16))
   const pedestal = body(R.RigidBodyDesc.fixed().setRotation(slopeQ), this.pedestalCenter)
   shape(pedestal, R.ColliderDesc.cuboid(this.width * 0.44, this.pitDepth / 2, this.depth * 0.44), 0, c.supportMu || c.friction)
  }
  for (const bar of this.supportBars) {
   const support = body(R.RigidBodyDesc.fixed(), v(0, bar.y, bar.z))
   shape(
    support,
    R.ColliderDesc.capsule(3.1, 0.055).setRotation(new Quaternion().setFromUnitVectors(up, v(1, 0, 0))),
    0,
    c.supportMu || c.metalFriction
   )
  }
  // Subtle stopper pins on the lower edge when sloped so the board rests stably until hooked
  if (c.bars && Math.abs(c.boardSlope ?? 0) > 2) {
   const dir = Math.sign(c.boardSlope)
   const stopZ = -0.16 + dir * (this.depth * 0.52)
   const stopY = barYAt(stopZ) + 0.09
   for (const sx of [0.42 - this.width * 0.34, 0.42 + this.width * 0.34]) {
    const pin = body(R.RigidBodyDesc.fixed(), v(sx, stopY, stopZ))
    shape(pin, R.ColliderDesc.cylinder(0.055, 0.028), 0, c.metalFriction)
   }
  }

  this.boardInitY = this.plateHalf / Math.max(0.5, Math.cos(slopeRad))
  this.board = body(dyn(true).setRotation(slopeQ), v(0.42, this.boardInitY, -0.16))
  shape(this.board, R.ColliderDesc.cuboid(this.width / 2, this.plateHalf, this.depth / 2), c.mass / 1000, c.friction)
  if (c.load) {
   // Distance from the underside pivot to the prize center, in dm.
   this.loadLength = Math.max(0.33, c.loadLength / 100)
   const pivot = v(c.loadOffsetX / 100, -this.plateHalf, 0)
   const center = pivot.clone().applyQuaternion(slopeQ).add(this.board.translation())
   center.y -= this.loadLength
   this.prize = body(dyn(true).setAngularDamping(0.55), center)
   shape(this.prize, R.ColliderDesc.cuboid(0.36, 0.32, 0.23), c.load / 1000, c.friction)
   this.world.createImpulseJoint(
    R.JointData.spherical(pivot, v(0, this.loadLength, 0)), this.board, this.prize, true
   ).setContactsEnabled(true)
  }

  this.hooks = []
  const hookRadius = Math.max(0.012, (c.hookThickness ?? 6.4) / 200)
  const openingMul = c.hookOpening ?? 1.0
  const tipRatio = c.hookTip ?? 0.34
  const returnRatio = c.hookReturn ?? 0.35
  for (let i = 0; i < c.count; i++) {
   const mount = layouts[c.layout]?.[i]
   const x = mount ? mount[0] * this.width : c.count === 1 ? 0 : (i - (c.count - 1) / 2) * this.width * 0.28
   const z = mount ? mount[1] * this.depth : this.depth * (c.edge ? 0.32 : c.count === 3 && i === 1 ? -0.19 : 0.0822)
   const h = c.hook / 100
   const bend = h * 0.32 * openingMul
   const topY = this.plateHalf + h
   const archStartY = Math.max(this.plateHalf+.02, topY - bend)
   const tipY = Math.max(this.plateHalf+.02, Math.min(archStartY - 0.02, this.plateHalf + h * tipRatio))
   const pts = [v(x, this.plateHalf, z), v(x, archStartY, z)]
   for (let j = 1; j <= 8; j++) {
    const t = (Math.PI * j) / 8
    pts.push(v(x, archStartY + bend * Math.sin(t), z + bend * (1 - Math.cos(t))))
   }
   const midY = archStartY + (tipY - archStartY) * 0.55
   pts.push(v(x, midY, z + 2 * bend * (1 - 0.18 * returnRatio)))
   pts.push(v(x, tipY, z + 2 * bend * (1 - 0.55 * returnRatio)))
   const tiltRad = (c.hookTilt + c.mountTilt*Math.sin((i+1)*7.3+c.cabinetId*13)) * Math.PI / 180
   if (tiltRad) {
    const ct = Math.cos(tiltRad), st = Math.sin(tiltRad)
    for (const point of pts) {
     const dy = point.y - this.plateHalf
     const dz = point.z - z
     point.y = this.plateHalf + dy * ct - dz * st
     point.z = z + dy * st + dz * ct
    }
   }
   const yaw = ((c.angle + (mount?.[2] ?? 0) + Math.sign(x) * c.spread) * Math.PI) / 180
   if (yaw) {
    for (const point of pts) {
     const offset = point.z - z
     point.x += offset * Math.sin(yaw)
     point.z = z + offset * Math.cos(yaw)
    }
   }
   const rods = []
   const hookLengths = pts.slice(1).map((p,i) => p.distanceTo(pts[i]))
   for (let j = 1; j < pts.length; j++) {
    const mass = Math.PI * hookRadius ** 2 * hookLengths[j-1] * (c.hookModulus === 100 ? 8.5 : 7.85)
    rods.push(rod(this.board, pts[j-1], pts[j], hookRadius, mass, 'hook'))
   }
   const hook = {x,z,yaw,apex:pts[5],tip:pts.at(-1),points:pts,opening:2*bend,flex:0}
   Object.defineProperties(hook,{
    looseness:{value:c.mountPlay},rootBend:{value:v(0,0,0)},rods:{value:rods},rest:{value:pts.map(p=>p.clone())},loads:{value:[]}
   })
   this.hooks.push(hook)
  }

  this.contacts = new PlateContacts(this)
  const joint = (a, b, localA, localB, contacts = false) =>
   this.world.createImpulseJoint(R.JointData.spherical(localA, localB), a, b, true).setContactsEnabled(contacts)

  // Variable-length swinging wire winch (winchMode=1) vs rigid telescoping pipe (winchMode=0)
  this.winchMode = c.winchMode ?? 1
  this.minCable = 0.04
  this.cableLen = this.minCable
  this.extension = 0
  this.cableSlack = 0
  this.maxCable = this.minCable + Math.max(0.1, this.home - Math.max(0.08, this.home - c.stroke / 100))
  const startDrop = this.winchMode ? this.minCable : 0

  let prev = this.anchor
  let end = v(0, 0, 0)
  if (this.winchMode) {
   this.winchGimbal = body(dyn().setAngularDamping(c.damping * 0.25), this.pos.clone())
   this.world.createCollider(R.ColliderDesc.ball(0.04).setSensor(true).setMass(0.004), this.winchGimbal)
   this.winchHead = body(
    dyn(true).setAngularDamping(c.damping * 0.2).setLinearDamping(c.damping * 0.06),
    this.pos.clone().add(v(0, -this.minCable, 0))
   )
   shape(this.winchHead, R.ColliderDesc.ball(0.04), 0.008, c.metalFriction)
   joint(this.anchor, this.winchGimbal, v(0, 0, 0), v(0, 0, 0))
   this.wire = new Wire(this.pos,this.winchHead.translation())
   this._connectWire()
   prev = this.winchHead
   end = v(0, 0, 0)
  }

  // Adaptive chain segments: balanced for natural draping and high simulation speed
  const n = Math.max(6, Math.min(12, Math.round(c.chain / 26)))
  const len = c.chain / 100 / n
  const chainMass = (c.beadChain ? 0.014 : 0.024) * (c.chain / 155)
  const linkMass = Math.max(0.0012, chainMass / n)
  const linkDamp = c.damping * (c.beadChain ? 0.72 : 1.0)
  this.links = []
  for (let i = 0; i < n; i++) {
   const detailed = c.linkDetail && !c.beadChain
   const link = body(dyn(!!detailed).setAngularDamping(linkDamp), this.pos.clone().add(v(0, -startDrop - len * (i + 0.5), 0)))
   if (detailed) {
    // Alternating closed stadiums interlock at their rounded ends.
    const r = 0.015, width = 0.057, straight = len / 2 + r + 0.004 - width
    const points = []
    for (const sign of [1, -1]) {
     for (let j = 0; j <= 4; j++) {
      const angle = Math.PI * j / 4
      const x = sign * width * Math.cos(angle)
      const y = sign * (straight + width * Math.sin(angle))
      points.push(i % 2 ? v(0, y, x) : v(x, y, 0))
     }
    }
    const lengths = points.map((p,j) => p.distanceTo(points[(j+1)%points.length]))
    const total = lengths.reduce((a,b) => a+b, 0)
    points.forEach((p,j) => rod(link,p,points[(j+1)%points.length],r,linkMass*lengths[j]/total,'link'))
   } else {
    const shaftMass = c.beadChain && c.linkDetail ? linkMass * .3 : 0
    shape(link, c.beadChain ? R.ColliderDesc.ball(0.035) : R.ColliderDesc.capsule(len * 0.39, 0.024), linkMass - shaftMass, c.metalFriction)
    if (shaftMass) shape(link, R.ColliderDesc.capsule(len/2,0.009), shaftMass, c.metalFriction)
   }
   // Keep the pivot as a tensile safety constraint, but allow adjacent
   // loops to contact and limit bending when the chain folds.
   joint(prev, link, end, v(0, len / 2, 0), Boolean(detailed && i))
   this.links.push(link)
   prev = link
   end = v(0, -len / 2, 0)
  }

  if (c.connector) {
   const radius = c.connector / 200
   this.connector = body(dyn(false).setAngularDamping(linkDamp), this.pos.clone().add(v(0, -startDrop - c.chain / 100 - radius, 0)))
   const point = t => v(radius * Math.sin(t), radius * Math.cos(t), 0)
   for (let j = 0; j < 12; j++) {
    rod(this.connector, point((j * Math.PI) / 6), point(((j + 1) * Math.PI) / 6), 0.012, 0.0004, 'connector', c.metalFriction)
   }
   joint(prev, this.connector, end, v(0, radius, 0))
   prev = this.connector
   end = v(0, -radius, 0)
  }

  const ringYawRad = ((c.ringYaw ?? 0) * Math.PI) / 180
  const ringInitRot = new Quaternion().setFromAxisAngle(up, ringYawRad)
  const ringDesc = dyn(true).setAngularDamping(c.damping).setLinearDamping(c.damping * 0.16).setRotation(ringInitRot)
  if (c.ringSpin) ringDesc.setAngvel(v(0, (c.ringSpin * Math.PI) / 180, 0))
  this.ring = body(ringDesc, this.pos.clone().add(v(0, -startDrop - c.chain / 100 - c.connector / 100 - this.r, 0)))
  const ringPts = []
  const rShape = c.ringShape ?? 0
  if (rShape === 1) {
   // D-ring: semicircular top arch + flat bottom bar
   const archSegs = 12
   for (let j = 0; j <= archSegs; j++) {
    const t = -Math.PI / 2 + (Math.PI * j) / archSegs
    ringPts.push(v(this.r * Math.sin(t), this.r * Math.cos(t), 0))
   }
   ringPts.push(v(this.r, -this.r * 0.62, 0))
   for (let j = 1; j <= 5; j++) {
    ringPts.push(v(this.r * (1 - (2 * j) / 6), -this.r * 0.62, 0))
   }
   ringPts.push(v(-this.r, -this.r * 0.62, 0))
  } else if (rShape === 2) {
   // Triangle ring: top apex (0, r) + flat base
   const corners = [v(0, this.r, 0), v(this.r * 0.94, -this.r * 0.78, 0), v(-this.r * 0.94, -this.r * 0.78, 0)]
   const perEdge = 6
   for (let e = 0; e < 3; e++) {
    const a = corners[e], b = corners[(e + 1) % 3]
    for (let j = 0; j < perEdge; j++) ringPts.push(a.clone().lerp(b, j / perEdge))
   }
  } else if (rShape === 3) {
   // Oval ring: narrow width, tall height (top still at y = +r)
   const segs = 24
   for (let j = 0; j < segs; j++) {
    const t = (2 * Math.PI * j) / segs
    ringPts.push(v(this.r * 0.68 * Math.sin(t), this.r * (1.14 * Math.cos(t) - 0.14), 0))
   }
  } else {
   // Standard O-ring (circle)
   const segs = 24
   for (let j = 0; j < segs; j++) {
    const t = (2 * Math.PI * j) / segs
    ringPts.push(v(this.r * Math.sin(t), this.r * Math.cos(t), 0))
   }
  }
  this.ringOutline = ringPts
  const lengths = ringPts.map((p,j) => p.distanceTo(ringPts[(j+1)%ringPts.length]))
  const perimeter = lengths.reduce((a,b) => a+b, 0)
  // dm to cm, and mm diameter to cm radius. Use arc length for a round ring.
  const wireLength = rShape ? perimeter : 2 * Math.PI * this.r
  if (c.ringDensity > 0) c.ringMass = c.ringDensity * wireLength * 10 * Math.PI * (c.thickness / 20) ** 2
  for (let j = 0; j < ringPts.length; j++) {
   const mass = c.ringMass / 1000 * (rShape ? lengths[j] / perimeter : 1 / ringPts.length)
   rod(this.ring, ringPts[j], ringPts[(j + 1) % ringPts.length], c.thickness / 200, mass, 'ring', c.metalFriction)
  }
  this.socket = {body:prev, center:end, joint:this.world.createImpulseJoint(
   R.JointData.spherical(end,v(0,this.r,0)),prev,this.ring,true
  )}
  this.socket.joint.setContactsEnabled(false)
  if (this.connector) {
   // The fitting overlaps the ring at the shared pivot. Exclude only the
   // two mating bodies from its CCD sweeps as well as discrete contacts.
   for (const b of [this.ring,this.links.at(-1)]) {
    for (let i=0; i<b.numColliders(); i++) b.collider(i).setCollisionGroups(0x0001fffd)
   }
   for (let i=0; i<this.connector.numColliders(); i++) this.connector.collider(i).setCollisionGroups(0x0002ffff)
  }
  if (c.wallContact) {
   const cabinet=body(R.RigidBodyDesc.fixed(),v(0,0,0))
   const wall=(x,y,z,w,h,d)=>shape(cabinet,R.ColliderDesc.cuboid(w/2,h/2,d/2).setTranslation(x,y,z),0,.23)
   const roof=this.home+.55
   for (const side of [-1,1]) {
    wall(side*3.18,(roof-1.8)/2,0,.04,roof+1.8,4.32)
    wall(0,(roof-1.8)/2,side*2.14,6.36,roof+1.8,.04)
    wall(0,this.home+.32,side*1.65,5.55,.12,.12)
   }
   wall(0,roof,0,6.4,.06,4.32)
  }
  this.twist = 0
  this.rigWeight = 9.81 * [this.ring, ...this.links, this.connector, this.winchHead]
   .reduce((sum, b) => sum + (b?.mass() ?? 0), 0)
  this.lineForce = this.rigWeight
  this.stallTime = 0
  this.timedOut = false
  this.overloaded = false
 }

 _connectWire() {
  this.winchJoint = this.world.createImpulseJoint(
   R.JointData.prismatic(v(0, 0, 0), v(0, 0, 0), v(0, -1, 0)),
   this.winchGimbal,
   this.winchHead,
   true
  )
  this.winchJoint.setContactsEnabled(false)
  this.winchJoint.setLimits(0, this.cableLen)
 }

 _updateWire() {
  const span = v(0, 0, 0).subVectors(this.winchHead.translation(), this.anchor.translation())
  this.wire.update(this,dt)
  this.cableSlack = Math.max(0, this.cableLen - span.length() - this.wire.extra)
  this.extension = Math.max(0,span.length()+this.wire.extra-this.cableLen)
  // Hysteresis keeps solver jitter from toggling the joint. In the loose
  // state the head is in free flight and the drum cannot push it down.
  if (this.winchJoint && this.cableSlack > 0.03) {
   this.world.removeImpulseJoint(this.winchJoint, false)
   this.winchJoint = null
  } else if (!this.winchJoint && this.cableSlack < 0.005) {
   // Align the spherical fittings before reapplying the one-sided limit.
   const rotation = new Quaternion().setFromUnitVectors(v(0, -1, 0), span.normalize())
   for (const body of [this.winchGimbal, this.winchHead]) {
    body.setRotation(rotation, true)
    body.setAngvel(v(0, 0, 0), true)
   }
   this._connectWire()
  }
 }

 get wireMass() {
  return this.winchMode ? this.cableLen * this.effectiveConfig.wireDensity / 10000 : 0
 }

 get wireLoose() {
  return Boolean(this.winchMode && !this.winchJoint)
 }

 _jointForces(c) {
  if(c.play) {
   const {body,center,joint}=this.socket
   const point=v(0,this.r,0).applyQuaternion(this.ring.rotation()).add(this.ring.translation())
   point.sub(body.translation()).applyQuaternion(new Quaternion().copy(body.rotation()).invert())
   point.sub(center).clampLength(0,c.play/100).add(center)
   joint.setAnchor1(point)
  }
  if(c.airDrag) {
   // Quadratic drag in SI units. Broadside wire presents more area.
   const velocity=v(0,0,0).copy(this.ring.linvel()).multiplyScalar(.1)
   const normal=v(0,0,1).applyQuaternion(this.ring.rotation())
   const area=Math.PI*(this.r*.2)*(c.thickness*.001)
   const projected=area*(.5+.5*Math.abs(velocity.clone().normalize().dot(normal)))
   const impulse=-.5*1.2*c.airDrag*projected*velocity.length()*dt*10
   this.ring.applyImpulse(velocity.multiplyScalar(impulse),true)
  }
 }

 _driveInput(x,z,drop,c) {
  // Delays act on the recorded commands too, so playback and search agree.
  if(this.wasRight && !x && c.controlMode!==2) this.axisLock=Math.round(c.axisWait/1000/dt)
  this.wasRight=Boolean(x)
  if(this.axisLock>0){ z=0;this.axisLock-- }
  const input=[x,z]
  for(let i=0;i<2;i++){
   if(input[i]){
    this.prevInput[i]=input[i]
    this.coast[i]=Math.round(c.releaseLag/1000/dt)
   }else if(this.coast[i]>0){
    this.coast[i]--
    input[i]=this.prevInput[i]
   }
  }
  if(drop && this.phase==='aim'){
   this.phase=c.dropWait||this.coast.some(t=>t>0)?'preDrop':'down'
   this.timer=0
  }
  if(this.phase==='preDrop' && this.timer>=c.dropWait/1000 && !this.coast.some(t=>t>0))this.phase='down'
  return input
 }

 _applyTorsion() {
  const c = this.effectiveConfig
  // Lumped twist relative to the initial orientation. Integrate spin about
  // the suspension axis, so a pure pendulum swing doesn't wind the spring.
  const axis = up.clone().applyQuaternion(this.ring.rotation())
  const spin = axis.dot(this.ring.angvel())
  const top = this.winchHead ?? this.anchor
  const span = axis.clone().multiplyScalar(this.r).add(this.ring.translation()).distanceTo(top.translation())
  const taut = this.wireLoose ? 0 : Math.max(0, Math.min(1, (span * 100 / (c.chain + c.connector) - 0.8) / 0.2))
  this.twist = (this.twist + spin * dt) * Math.exp(-4 * (1 - taut) * dt)
  // mN m/rad at 155 mm. A bead swivel transmits less torque.
  const stiffness = c.torsion * 155 / c.chain * (c.beadChain ? 0.18 : 1)
  const torque = -taut * stiffness * (this.twist + 0.09 * spin) - c.swivelDrag * spin
  // 1 mN m = 0.1 kg dm²/s²
  if (torque) this.ring.applyTorqueImpulse(axis.multiplyScalar(torque * 0.1 * dt), true)
 }

 get loadTorque() {
  return (this.lineForce + this.wireMass*9.81) * this.config.drumRadius // N mm = mN m
 }

 pressButton(button) {
  if (this.phase !== 'aim') return false
  const mode = this.config.controlMode ?? 0
  if (mode === 2) {
   if (button === 'drop') {
    this.heldDirs.clear()
    this.nextButton = 'drop'
    return true
   }
   if (['left', 'right', 'front', 'back'].includes(button)) {
    this.heldDirs.add(button)
    return true
   }
   return false
  }
  if (button === 'drop' && mode === 1 && this.nextButton === 'drop_wait') {
   this.nextButton = 'drop'
   return true
  }
  if (button==='back' && this.panelWait>0) return false
  if (this.heldButton || button !== this.nextButton || !['right', 'back'].includes(button)) return false
  this.heldButton = button
  return true
 }

 releaseButton(button) {
  const mode = this.config.controlMode ?? 0
  if (mode === 2) {
   this.heldDirs.delete(button)
   return
  }
  if (this.heldButton !== button) return
  this.heldButton = null
  if (button === 'right') {
   this.nextButton = 'back'
   this.panelWait=Math.round(this.config.axisWait/1000/dt)
  }
  else if (button === 'back') this.nextButton = mode === 1 ? 'drop_wait' : 'drop'
 }

 stepPanel() {
  const mode = this.config.controlMode ?? 0
  if (mode === 2) {
   const x = Number(this.heldDirs.has('right')) - Number(this.heldDirs.has('left'))
   const z = Number(this.heldDirs.has('front')) - Number(this.heldDirs.has('back'))
   this.step(x, z, this.nextButton === 'drop')
   return
  }
  this.step(
   Number(this.heldButton === 'right'),
   -Number(this.heldButton === 'back'),
   this.nextButton === 'drop'
  )
 }

 step(x = 0, z = 0, drop = false, liftNow = false) {
  if (['won', 'miss'].includes(this.phase)) return
  const c = this.effectiveConfig
  if(this.panelWait>0)this.panelWait--
  if (this._lagTicks > 0) {
   this._inputQueue.push([x, z, drop])
   if (this._inputQueue.length > this._lagTicks) {
    ;[x, z, drop] = this._inputQueue.shift()
   } else {
    x = 0; z = 0; drop = false
   }
  }
  const [dx,dz]=this._driveInput(x,z,drop,c)
  const moving=this.phase==='aim'||this.phase==='preDrop'
  const ripple=1+c.ripple/100*Math.sin(this.time*2*Math.PI*6)
  const axes=v(moving?dx:0,0,moving?dz:0).clampLength(0,1)
  axes.x*=c.speed/100*ripple
  axes.z*=(c.speedZ||c.speed)/100*ripple
  if(this.phase==='carry'){
   axes.set(-1.55-this.pos.x,0,1.0-this.pos.z).multiplyScalar(3).clampLength(0,1.45)
  }
  const acc = c.accel / 100
  const brake = (c.brakeAccel ?? c.accel) / 100
  const low = Math.max(0.08, this.home - c.stroke / 100)
  const dropMax = c.dropSpeed / 100 * ripple
  const liftMax = c.liftSpeed / 100 * ripple * (1-c.liftRamp/100*Math.min(1,Math.max(0,(this.pos.y-low)/(this.home-low))))
  if (this.phase === 'down') {
   const rem = Math.max(0, this.pos.y - low)
   axes.y = -Math.min(dropMax, Math.max(0.18, Math.sqrt(2 * acc * rem)))
  } else if (this.phase === 'up') {
   const rem = Math.max(0, this.home - this.pos.y)
   // Linear torque-speed curve with a non-backdriving brake.
   const ratio = this.extension < .04 && c.stallTorque > 0 ? Math.max(0, 1 - this.loadTorque / c.stallTorque) : 0
   const braking=c.softSeat ? acc*.62 : acc
   axes.y = Math.min(liftMax * ratio, Math.max(c.softSeat ? .04 : .18, Math.sqrt(2 * braking * rem)))
   this.stallTime = ratio < 0.02 ? this.stallTime + dt : 0
   if (this.stallTime >= 0.5 || this.timer > 8) {
    this.overloaded = this.stallTime >= 0.5
    this.timedOut = !this.overloaded
    this.vel.y = 0
    this.phase = 'miss'
    return
   }
  } else {
   axes.y = 0
  }

  for (const k of ['x', 'y', 'z']) {
   const diff = axes[k] - this.vel[k]
   const isBraking = k !== 'y' && (Math.abs(axes[k]) < 1e-6 || axes[k] * this.vel[k] < 0)
   const ramp=k==='z'&&c.accelZ ? c.accelZ/100 : acc
   const stop=k==='z'&&c.brakeZ ? c.brakeZ/100 : brake
   const limit = (isBraking ? stop : ramp) * dt
   this.vel[k] += Math.max(-limit, Math.min(limit, diff))
  }

  // Do not let a jammed line disappear into the drum while the head is stuck.
  if (this.phase === 'up' && this.extension >= .04) this.vel.y = 0
  this.pos.addScaledVector(this.vel, dt)
  this.pos.clamp(v(travel.left, low, travel.back), v(travel.right, this.home, travel.front))
  if (this.pos.x === travel.left || this.pos.x === travel.right) this.vel.x = 0
  if (this.pos.z === travel.back || this.pos.z === travel.front) this.vel.z = 0
  if (this.winchMode) {
   this.cableLen = Math.max(this.minCable, Math.min(this.maxCable, this.minCable + (this.home - this.pos.y)))
   this.winchJoint?.setLimits(0, Math.max(this.minCable,this.cableLen-this.wire.extra))
   // A uniform taut wire contributes one third of its mass to the
   // transverse inertia at the free end. The drum carries its full weight.
   if (c.wireDensity) this.winchHead.setAdditionalMass(this.wireLoose ? 0 : this.wireMass / 3,true)
   this.winchHead.setAdditionalSolverIterations(this.extension>.02 ? 12 : 0)
   this.anchor.setNextKinematicTranslation(v(this.pos.x, this.home, this.pos.z))
  } else {
   this.anchor.setNextKinematicTranslation(this.pos)
  }
  this._jointForces(c)
  this._applyTorsion()
  this.world.step()
  if (this.winchMode) this._updateWire()
  const contactForce = this.contacts.update(this,dt)
  if (this.wireLoose) this.lineForce = 0
  else if (this.phase === 'up' || this.phase === 'hold' || this.phase === 'carry') {
   const force = Math.max(0,this.rigWeight + contactForce)
   this.lineForce += (force - this.lineForce) * (1 - Math.exp(-dt / 0.08))
  } else this.lineForce = this.rigWeight
  this.time += dt
  this.timer += dt

  if(this.phase==='down' && this.contacts.ringContact)this.contactTicks=(this.contactTicks||0)+1
  else this.contactTicks=0
  if (this.phase === 'down' && (this.pos.y <= low + 0.001 || (c.contactStop && this.contactTicks>=3))) {
   this.touchStopped=this.pos.y>low+.001
   this.phase = 'settle'
   this.timer = 0
   this.vel.y = 0
  }
  if (this.phase === 'settle' && (liftNow || this.timer > c.bottomWait/1000)) {
   this.phase = 'up'
   this.timer = 0
   if(c.shock)this.links[0].applyImpulse(v(0,c.shock*.001,0),true)
  }
  if (this.phase === 'up' && this.pos.y >= this.home - 0.001) {
   this.phase = 'hold'
   this.timer = 0
   if(c.shock)this.links[0].applyImpulse(v(0,-c.shock*.001,0),true)
   this.vel.y = 0
  }
  const boardY = this.board.translation().y
  const lift = boardY - this.boardInitY
  this.peak = Math.max(this.peak, lift)

  // Scoring observes the contact simulation without changing its constraints.
  this.engaged = (this.phase === 'up' || this.phase === 'hold' || this.phase==='carry') &&
   lift > 0.12 && this._findEngagedHookIndex() >= 0
  if(c.softSeat && this.engaged) this.ring.setAdditionalSolverIterations(8)
  if (this.engaged) this.hooked = true // history for a subsequent drop into the pit
  this.held = this.engaged && lift > 0.65 ? this.held + dt : 0

  if(this.phase==='carry' && (Math.hypot(this.pos.x+1.55,this.pos.z-1)<.01 || this.timer>6)){
   this.delivered=Math.hypot(this.pos.x+1.55,this.pos.z-1)<.01 && this.engaged && lift>.65
   this.phase=this.delivered?'won':'miss'
   this.winReason=this.delivered?'delivery':null
   return
  }
  // Drop-to-pit win ONLY counts if the ring genuinely hooked onto a hook first (never from snagging board corners)
  if (this.hooked && boardY < -0.95) {
   this.phase = 'won'
   this.winReason = 'drop'
   return
  }
  if (this.phase === 'hold' && this.timer > 0.65) {
   if (this.hooked && this.held > 0.55) {
    this.phase = c.transport?'carry':'won'
    this.timer=0
    this.winReason = c.transport?null:'lift'
   } else {
    this.phase = 'miss'
   }
  }
 }

 _findEngagedHookIndex() {
  // Transform the hook centerline into the ring frame. Opposite crossings
  // cancel when both legs pass through the opening without catching.
  const inv = new Quaternion().copy(this.ring.rotation()).invert()
  const offset = v(0, 0, 0).subVectors(this.board.translation(), this.ring.translation()).applyQuaternion(inv)
  const rotation = inv.multiply(new Quaternion().copy(this.board.rotation()))
  const outline = this.ringOutline
  return this.hooks.findIndex(({points}) => {
   let crossings = 0
   let a = points[0].clone().applyQuaternion(rotation).add(offset)
   for (let j = 1; j < points.length; j++) {
    const b = points[j].clone().applyQuaternion(rotation).add(offset)
    if ((a.z > 0) !== (b.z > 0)) {
     const hit = a.clone().lerp(b, a.z / (a.z - b.z))
     // All ring outlines are convex and clockwise in local XY.
     const inside = outline.every((p, i) => {
      const q = outline[(i + 1) % outline.length]
      return (q.x - p.x) * (hit.y - p.y) <= (q.y - p.y) * (hit.x - p.x)
     })
     if (inside) crossings += b.z > 0 ? 1 : -1
    }
    a = b
   }
   return crossings !== 0
  })
 }

 getHookWorldPositions() {
  const bt = this.board.translation()
  const br = this.board.rotation()
  const q = new Quaternion(br.x, br.y, br.z, br.w)
  const origin = v(bt.x, bt.y, bt.z)
  return this.hooks.map(h => ({
   base: v(h.x, this.plateHalf, h.z).applyQuaternion(q).add(origin),
   apex: h.apex.clone().applyQuaternion(q).add(origin),
   tip: h.tip.clone().applyQuaternion(q).add(origin),
   yaw: h.yaw,
   opening: h.opening
  }))
 }

 getTelemetry() {
  const p = this.pos
  const lastLink = this.links[this.links.length - 1].translation()
  const ringPos = this.ring.translation()
  const ringVel = this.ring.linvel()
  const boardPos = this.board.translation()
  const boardRot = this.board.rotation()
  const bq = new Quaternion(boardRot.x, boardRot.y, boardRot.z, boardRot.w)
  const boardUp = up.clone().applyQuaternion(bq)
  const boardTilt = Math.acos(Math.max(-1, Math.min(1, boardUp.y))) * (180 / Math.PI)
  const pivotY = this.winchMode ? this.home : p.y
  const swingAngle = Math.atan2(Math.hypot(p.x - lastLink.x, p.z - lastLink.z), Math.max(0.01, pivotY - lastLink.y)) * (180 / Math.PI)
  const hooks = this.getHookWorldPositions()
  const rVec = v(ringPos.x, ringPos.y, ringPos.z)
  let minHookDist = Infinity
  for (const h of hooks) {
   const d = rVec.distanceTo(h.apex)
   if (d < minHookDist) minHookDist = d
  }
  return {
   pos: {x: p.x, y: p.y, z: p.z},
   vel: {x: this.vel.x, y: this.vel.y, z: this.vel.z},
   ringPos: {x: ringPos.x, y: ringPos.y, z: ringPos.z},
   ringVel: {x: ringVel.x, y: ringVel.y, z: ringVel.z},
   swingAngle,
   twistAngle: this.twist * 180 / Math.PI,
   prizeAngle: this.prize ? up.clone().applyQuaternion(this.prize.rotation()).angleTo(up) * 180 / Math.PI : null,
   loadTorque: this.loadTorque,
   overloaded: this.overloaded,
   timedOut: this.timedOut,
   wireMass: this.wireMass,
   wireContact: this.wire?.contact ?? false,
   ringMass: this.effectiveConfig.ringMass,
   hookFlex: Math.max(0,...this.hooks.map(h=>h.flex)),
   sliding: this.contacts.sliding.size>0,
   cabinetId: this.config.cabinetId,
   cableSlack: this.cableSlack,
   wireLoose: this.wireLoose,
   cableLen: this.winchMode ? this.cableLen : this.home - p.y,
   lift: Math.max(0, boardPos.y - this.boardInitY),
   peak: this.peak,
   boardTilt,
   minHookDist,
   phase: this.phase,
   time: this.time
  }
 }

 dispose() {
  this.world.free()
 }
}
