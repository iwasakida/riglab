import test from 'node:test'
import assert from 'node:assert/strict'
import {Vector3} from 'three'
import {Simulation, ready, dt} from '../physics.js'
import {bendHook} from '../contacts.js'

await ready

test('solid ring mass follows wire volume, material and shape without overwriting manual mass',()=>{
 for(const ringShape of [0,1,2,3]){
  const s=new Simulation({ringShape,ringDensity:7.85,ringMass:100,diameter:100,thickness:8})
  try{
   const length=ringShape?s.parts.filter(p=>p.kind==='ring').reduce((n,p)=>n+p.a.distanceTo(p.d)*10,0):9.2*Math.PI
   const grams=length*Math.PI*.4**2*7.85
   assert.ok(Math.abs(s.ring.mass()*1000-grams)<.001)
   assert.equal(s.config.ringMass,100)
   assert.ok(Math.abs(s.getTelemetry().ringMass-grams)<.001)
  }finally{s.dispose()}
 }
})

test('kinetic friction changes the actual sliding distance, then static friction returns',()=>{
 function slide(kineticRatio){
  const s=new Simulation({friction:.6,kineticRatio})
  try{
   const start=s.board.translation().x
   s.board.setLinvel({x:3,y:0,z:0},true)
   s.step()
   assert.ok(s.getTelemetry().sliding)
   for(let i=0;i<80;i++)s.step()
   assert.ok(!s.getTelemetry().sliding)
   assert.ok(Math.abs(s.board.collider(0).friction()-.6)<1e-5)
   return s.board.translation().x-start
  }finally{s.dispose()}
 }
 assert.ok(slide(.5)>1.5*slide(1))
})

test('hook flex affects collision geometry, recovers and depends on diameter and modulus',()=>{
 function flex(hookThickness,modulus){
  const s=new Simulation({hookThickness,hookModulus:modulus})
  try{
   const h=s.hooks[0],rod=h.rods.at(-1)
   const before=new Vector3().copy(rod.collider.translationWrtParent())
   for(let i=0;i<30;i++){
    h.loads.push({index:h.rods.length-1,point:h.rest.at(-1).clone(),force:new Vector3(2,0,0)})
    bendHook(h,modulus,dt)
   }
   const peak=h.flex
   assert.ok(before.distanceTo(rod.collider.translationWrtParent())>0)
   assert.ok(h.points[0].equals(h.rest[0]))
   for(let i=0;i<90;i++)bendHook(h,modulus,dt)
   assert.ok(h.flex<peak*.001)
   return peak
  }finally{s.dispose()}
 }
 const thin=flex(3.2,200)
 assert.ok(thin>15*flex(6.4,200))
 assert.ok(flex(3.2,100)>1.9*thin)
})

test('detailed links have open centers, alternating planes and working adjacent contacts',()=>{
 const s=new Simulation({chain:80})
 try{
  const [a,b]=s.links
  assert.equal(a.numColliders(),10)
  assert.equal(b.numColliders(),10)
  assert.ok(s.parts.filter(p=>p.b===a).every(p=>p.a.z===0))
  assert.ok(s.parts.filter(p=>p.b===b).every(p=>p.a.x===0))
  for(let i=0;i<600;i++)s.step(i<50?1:0)
  for(let i=1;i<s.links.length;i++){
   const span=new Vector3().copy(s.links[i].translation()).distanceTo(s.links[i-1].translation())
   assert.ok(span<.16 && span>.1)
  }
 }finally{s.dispose()}
})

test('wire contact changes the path, applies a reaction and clears when moved away',()=>{
 const s=new Simulation()
 try{
  const p=s.getHookWorldPositions()[0].apex
  const top=p.clone().add(new Vector3(.02,2,0))
  const bottom=p.clone().add(new Vector3(.02,-.3,0))
  s.cableLen=2.3
  s.anchor.setTranslation(top,true)
  s.winchHead.setTranslation(bottom,true)
  s.wire.update(s,dt)
  assert.ok(s.wire.contact && s.wire.extra>0)
  assert.ok(Math.abs(s.board.linvel().x)>0)
  assert.ok(s.wire.points.some(q=>q.x>top.x+.01))
  top.x+=1
  bottom.x+=1
  s.anchor.setTranslation(top,true)
  s.winchHead.setTranslation(bottom,true)
  for(let i=0;i<40;i++)s.wire.update(s,dt)
  assert.equal(s.wire.contact,false)
 }finally{s.dispose()}
})

test('paying out more wire increases drum load, the pipe has no cable mass',()=>{
 for(const winchMode of [0,1]){
  const s=new Simulation({winchMode,wireDensity:12})
  try{
   const start=s.loadTorque
   for(let i=0;i<390;i++)s.step(0,0,i===0)
   if(winchMode){
    assert.ok(Math.abs(s.wireMass-.003108)<.00001)
    assert.ok(s.loadTorque>start)
   }else assert.equal(s.wireMass,0)
  }finally{s.dispose()}
 }
})

test('a small connector does not launch the ring during reel-in',async()=>{
 const {presets}=await import('../presets.js')
 const s=new Simulation(presets.find(p=>p.id==='far-right').config)
 try{
  for(let i=-180;i<2300&&!['won','miss'].includes(s.phase);i++){
   s.step(i>=0&&i<305?1:0,i>=305&&i<452?-1:0,i===671)
   const vel=s.ring.linvel()
   assert.ok(Math.hypot(vel.x,vel.y,vel.z)<10)
   assert.ok(s.extension<.05)
  }
  assert.ok(['won','miss'].includes(s.phase))
 }finally{s.dispose()}
})
