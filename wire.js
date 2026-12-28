import * as T from 'three'

export function wirePath(points, start, end, slack) {
 const n=points.length-1
 const span=new T.Vector3().subVectors(end,start)
 const distance=span.length()
 const normal=new T.Vector3(0,-1,0).projectOnPlane(span.normalize())
 if(normal.lengthSq()<.0025)normal.set(1,0,.35).projectOnPlane(span)
 normal.normalize()
 let low=0,high=(distance+slack)/2
 for(let k=0;k<14 && slack>0;k++){
  const height=(low+high)/2
  let length=0,last=0
  for(let i=1;i<=n;i++){
   const y=height*4*(i/n)*(1-i/n)
   length+=Math.hypot(distance/n,y-last)
   last=y
  }
  if(length<distance+slack)low=height
  else high=height
 }
 points.forEach((point,i)=>{
  const t=i/n
  point.lerpVectors(start,end,t).addScaledVector(normal,low*4*t*(1-t))
 })
}

// Closest points on two finite segments. Checking entire edges keeps thin
// hooks from falling between the samples of a long cable.
const clamp = x => Math.max(0, Math.min(1,x))
const u = new T.Vector3(), v = new T.Vector3(), w = new T.Vector3()
function separate(a,b,rod,first,last) {
 u.subVectors(b,a)
 v.subVectors(rod.d,rod.a)
 w.subVectors(a,rod.a)
 const uu = u.lengthSq(), vv = v.lengthSq(), uv = u.dot(v)
 if (uu < 1e-12 || vv < 1e-12) return false
 const uw = u.dot(w), vw = v.dot(w)
 const det = uu*vv-uv*uv
 let s = det>1e-12 ? clamp((uv*vw-vv*uw)/det) : 0
 const t = clamp((uv*s+vw)/vv)
 s = clamp((uv*t-uw)/uu)
 w.addScaledVector(u,s).addScaledVector(v,-t)
 const radius = rod.r+.011
 const dist = w.length()
 if (dist>=radius) return false
 if (dist<1e-9) w.crossVectors(u,v)
 if (w.lengthSq()<1e-20) w.set(1,0,0)
 const wa = first ? 0 : 1-s, wb = last ? 0 : s
 w.normalize().multiplyScalar((radius-dist)/Math.max(.25,wa*wa+wb*wb))
 a.addScaledVector(w,wa)
 b.addScaledVector(w,wb)
 return true
}

export class Wire {
 constructor(start,end) {
  this.points = Array.from({length:17},(_,i)=>start.clone().lerp(end,i/16))
  this.extra = 0
  this.contact = false
 }

 update(sim,dt) {
  const {points} = this
  const n = points.length-1
  const a = new T.Vector3().copy(sim.anchor.translation())
  const b = new T.Vector3().copy(sim.winchHead.translation())
  const distance = a.distanceTo(b)
  const slack = Math.max(0,sim.cableLen-distance)
  // Retain the side of a contact across steps instead of drawing through it.
  const retained = this.contact
  if (!retained) wirePath(points,a,b,slack)
  else {
   points[0].copy(a)
   points[n].copy(b)
  }
  const center = sim.board.translation()
  const rotation = new T.Quaternion().copy(sim.board.rotation())
  const inv = rotation.clone().invert()
  const reach = Math.hypot(sim.width,sim.depth)*.5 + sim.effectiveConfig.hook/100 + .25
  this.extra = 0
  this.contact = false
  if (a.distanceTo(center)>sim.cableLen+reach) return
  for (const p of points) p.sub(center).applyQuaternion(inv)
  const delta = new T.Vector3()
  const contact = new T.Vector3()
  let hit = null
  for (let pass=0;pass<6;pass++) {
   if (pass || retained) {
    for (let i=1;i<n;i++) {
     delta.lerpVectors(points[i-1],points[i+1],.5).sub(points[i])
     points[i].addScaledVector(delta,.65)
    }
   }
   let touched = false
   for (const hook of sim.hooks) {
    for (let i=1;i<=n;i++) {
     if (Math.min(points[i-1].y,points[i].y)>hook.apex.y+.2) continue
     for (let j=0;j<hook.rods.length;j++) {
      const rod = hook.rods[j]
      if (!separate(points[i-1],points[i],rod,i===1,i===n)) continue
      hit = {hook,index:j}
      contact.lerpVectors(rod.a,rod.d,.5)
      touched = true
     }
    }
   }
   if (!touched) break
  }
  let length = 0
  for (let i=0;i<=n;i++) {
   points[i].applyQuaternion(rotation).add(center)
   if (i) length+=points[i].distanceTo(points[i-1])
  }
  if (!hit) {
   if (retained) wirePath(points,a,b,slack)
   return
  }
  this.contact = true
  this.extra = Math.max(0,length-distance-slack)
  // Redirect the line tension at the contact. Bound the reaction when the
  // line catches suddenly; the take-up motor supplies at most stall torque.
  const local = contact.clone()
  contact.applyQuaternion(rotation).add(center)
  const fromHead = b.clone().sub(contact).normalize()
  const force = a.clone().sub(contact).normalize().add(fromHead)
  const c = sim.effectiveConfig
  const tension = Math.min(sim.lineForce,c.stallTorque/c.drumRadius)
  force.multiplyScalar(tension)
  if (c.hookModulus) hit.hook.loads.push({index:hit.index, point:local, force:force.clone().applyQuaternion(inv)})
  sim.board.applyImpulseAtPoint(force.multiplyScalar(dt*10),contact,true)
  const correction = b.clone().sub(a).normalize().sub(fromHead)
  sim.winchHead.applyImpulse(correction.multiplyScalar(dt*10*tension).clampLength(0,.02),true)
 }
}
