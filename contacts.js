import {Vector3, Quaternion} from 'three'

const up = new Vector3(0,1,0)

// Integrate bending moment / EI along the wire in the plate's local frame.
// Keeping each segment's length fixed also keeps collider endpoints joined.
export function bendHook(hook, modulus, dt) {
 if (!modulus && !hook.looseness) return
 const {rods, points, rest} = hook
 const EI = (modulus || Infinity) * 1e9 * Math.PI * (rods[0].r / 10) ** 4 / 4
 const angle = new Vector3()
 const rotation = new Quaternion()
 const blend = 1 - Math.exp(-dt / .025)
 if(hook.looseness){
  for(const load of hook.loads) angle.add(load.point.clone().sub(rest[0]).cross(load.force))
  angle.multiplyScalar(.05).clampLength(0,hook.looseness*Math.PI/180)
  hook.rootBend.lerp(angle,blend)
  if(hook.rootBend.lengthSq()<1e-16)hook.rootBend.set(0,0,0)
  angle.copy(hook.rootBend)
 }
 for (let i=0; i<rods.length; i++) {
  const rod = rods[i]
  const delta = rest[i+1].clone().sub(rest[i])
  const tangent = delta.clone().normalize()
  const center = rest[i].clone().lerp(rest[i+1], .5)
  const moment = new Vector3()
  for (const load of hook.loads) {
   if (load.index < i) continue
   moment.add(load.point.clone().sub(center).cross(load.force))
  }
  // lever and segment length are in dm, forces in N. Ignore axial torsion.
  moment.addScaledVector(tangent, -moment.dot(tangent))
  rod.bend.lerp(moment.multiplyScalar(.01 * delta.length() / EI), blend)
  if (rod.bend.lengthSq() < 1e-16) rod.bend.set(0,0,0)
  angle.addScaledVector(rod.bend,.5)
  const radians = Math.min(.12,angle.length())
  if (radians) {
   rotation.setFromAxisAngle(angle.clone().normalize(),radians)
   delta.applyQuaternion(rotation)
  }
  angle.addScaledVector(rod.bend,.5)
  points[i+1].copy(points[i]).add(delta)
  rod.collider.setTranslationWrtParent(points[i].clone().lerp(points[i+1],.5))
  rod.collider.setRotationWrtParent(rotation.setFromUnitVectors(up,delta.normalize()))
 }
 hook.flex = Math.max(...points.map((p,i)=>p.distanceTo(rest[i])))
 hook.loads.length = 0
}

// Rapier caches combined friction for a persistent manifold. Mark the
// collider pose as updated on a transition to refresh that cache.
function setFriction(part,mu) {
 part.setFriction(mu)
 part.setTranslationWrtParent(part.translationWrtParent())
}

export class PlateContacts {
 constructor(sim) {
  this.sliding = new Map()
  this.hookRods = new Map()
  for (const hook of sim.hooks) {
   hook.rods.forEach((rod,index)=>{
    rod.bend = new Vector3()
    this.hookRods.set(rod.collider.handle,{hook,index})
   })
  }
 }

 update(sim,dt) {
  const {world, board, effectiveConfig:c} = sim
  const inverse = new Quaternion().copy(board.rotation()).invert()
  const origin = board.translation()
  const moving = new Set()
  this.ringContact=false
  this.hookContact=false
  let liftImpulse = 0
  for (let j=0; j<board.numColliders(); j++) {
   const part = board.collider(j)
   const rod = this.hookRods.get(part.handle)
   world.contactPairsWith(part,other=>{
    const body = other.parent()
    world.contactPair(part,other,(m,flipped)=>{
     if (!m.numSolverContacts()) return
     const normal = new Vector3().copy(m.normal())
     const point = m.solverContactPoint(0)
     const relative = new Vector3().subVectors(board.velocityAtPoint(point),body.velocityAtPoint(point))
     const slip = relative.addScaledVector(normal,-relative.dot(normal)).length()
     // 5 mm/s to break away, 2 mm/s to stick again.
     if (slip > (this.sliding.has(part) ? .02 : .05)) {
      moving.add(part)
      moving.add(other)
     }
     let impulse = 0
     for (let k=0; k<m.numContacts(); k++) impulse += m.contactImpulse(k)
     if(body===sim.ring && impulse>0){
      this.ringContact=true
      if(rod)this.hookContact=true
     }
     normal.multiplyScalar(flipped ? impulse : -impulse)
     if (body.isDynamic() && body !== sim.prize) liftImpulse += normal.y
     if (rod && impulse && (c.hookModulus || c.mountPlay)) {
      rod.hook.loads.push({
       index:rod.index,
       point:new Vector3().subVectors(point,origin).applyQuaternion(inverse),
       force:normal.applyQuaternion(inverse).multiplyScalar(.1/dt)
      })
     }
    })
   })
  }
  // Mutate colliders only after Rapier has released the contact manifolds.
  for (const [part,mu] of this.sliding) {
   if (!moving.has(part)) {
    setFriction(part,mu)
    this.sliding.delete(part)
   }
  }
  for (const part of moving) {
   if (this.sliding.has(part)) continue
   this.sliding.set(part,part.friction())
   setFriction(part,part.friction()*c.kineticRatio)
  }
  for (const hook of sim.hooks) {
   if (hook.loads.length || hook.flex) bendHook(hook,c.hookModulus,dt)
  }
  return liftImpulse / (10*dt)
 }
}
