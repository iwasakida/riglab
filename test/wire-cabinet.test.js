import test from 'node:test'
import assert from 'node:assert/strict'
import {Vector3} from 'three'
import {Simulation, ready, defaults} from '../physics.js'
import {presets} from '../presets.js'
import {wirePath} from '../render.js'

await ready

test('the head rests on the plate until the slack has been reeled in',()=>{
 const s=new Simulation(presets.find(p=>p.id==='wire-slack').config)
 try{
  let slack=0,looseTicks=0,tautAgain=false
  for(let i=0;i<2200&&!['won','miss'].includes(s.phase);i++){
   s.step(i<305?1:0,i>=305&&i<452?-1:0,i===671)
   if(s.phase==='settle')slack=Math.max(slack,s.cableSlack)
   if(s.phase!=='up')continue
   if(s.wireLoose){
    looseTicks++
    assert.equal(s.lineForce,0)
    assert.ok(Math.abs(s.loadTorque-s.wireMass*9.81*s.config.drumRadius)<1e-6)
    assert.ok(Math.abs(s.winchHead.translation().y-.17)<.02)
   }else if(looseTicks && s.loadTorque>5 && s.winchHead.translation().y>.5){
    tautAgain=true
   }
  }
  assert.ok(slack>.08)
  assert.ok(looseTicks>15 && tautAgain)
  assert.ok(['won','miss'].includes(s.phase))
 }finally{s.dispose()}
})

test('a telescoping pipe never reports wire slack',()=>{
 const s=new Simulation({winchMode:0})
 try{
  for(let i=0;i<1100;i++){
   s.step(0,0,i===0)
   assert.equal(s.cableSlack,0)
   assert.equal(s.wireLoose,false)
  }
 }finally{s.dispose()}
})

test('wire rendering preserves both endpoints and the paid-out length',()=>{
 const points=Array.from({length:17},()=>new Vector3())
 const a=new Vector3(1,4,1),b=new Vector3(.7,.2,1.1)
 for(const slack of [0,.1,.35]){
  wirePath(points,a,b,slack)
  assert.ok(points[0].distanceTo(a)<1e-8 && points.at(-1).distanceTo(b)<1e-8)
  const length=points.slice(1).reduce((sum,p,i)=>sum+p.distanceTo(points[i]),0)
  assert.ok(Math.abs(length-a.distanceTo(b)-slack)<.001)
 }
})

test('cabinet tolerances replay without compounding or changing nominal settings',()=>{
 const sample=config=>{
  const s=new Simulation(config)
  try{
   for(let i=0;i<180;i++)s.step(1,0)
   return {nominal:s.config,actual:s.effectiveConfig,x:s.pos.x,ring:s.ring.translation()}
  }finally{s.dispose()}
 }
 const first=sample({cabinetId:42})
 assert.deepEqual(sample(JSON.parse(JSON.stringify(first.nominal))),first)
 assert.equal(first.nominal.speed,defaults.speed)
 const other=sample({cabinetId:2})
 assert.notEqual(first.x,other.x)
 for(const key of ['speed','accel','brakeAccel','liftSpeed','dropSpeed','stallTorque','friction','metalFriction','damping']){
  assert.ok(Math.abs(first.actual[key]/defaults[key]-1)<=.08)
  assert.notEqual(first.actual[key],other.actual[key])
 }
 assert.ok(first.actual.stopLag>=0 && first.actual.stopLag<=32)
 assert.deepEqual(sample({...first.nominal,ringYaw:55}).actual,{...first.actual,ringYaw:55})
 assert.deepEqual(sample({cabinetId:0}).actual,defaults)
 assert.equal(sample({cabinetId:42,cabinetVariation:0}).x,sample(defaults).x)
})
