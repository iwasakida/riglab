import test from 'node:test'
import assert from 'node:assert/strict'
import {ready,Simulation,dt} from '../physics.js'
import {timingInputs} from '../machine.js'
import {presets} from '../presets.js'
import {estimate,trackPatch} from '../calibration.js'
import {evaluateTiming} from '../rl-env.js'

await ready
const machine=presets.find(p=>p.id==='sensor-drive')
const c=machine.config

test('the contact sensor stops early, and a retained catch reaches the delivery position',()=>{
 const s=new Simulation(c)
 try{
  assert.equal(s.plateHalf,.05)
  assert.equal(s.effectiveConfig.mass,215*170*10*1.18/1000)
  assert.equal(s.config.mass,c.mass)
  const phases=new Set()
  for(const input of timingInputs(...machine.demo,c))s.step(...input)
  for(let i=0;i<25/dt&&!['won','miss'].includes(s.phase);i++){
   phases.add(s.phase)
   s.step()
  }
  assert.equal(s.touchStopped,true)
  assert.deepEqual([...phases],['preDrop','down','settle','up','hold','carry'])
  assert.equal(s.winReason,'delivery')
  assert.ok(s.delivered&&s.engaged)
  assert.ok(Math.hypot(s.pos.x+1.55,s.pos.z-1)<.01)
  assert.equal(evaluateTiming(...machine.demo,c).peak,s.peak)
 }finally{s.dispose()}
})

test('the panel rejects premature depth motion and the replay uses the same pause',()=>{
 const s=new Simulation({axisWait:100,speedZ:100,accelZ:1000,releaseLag:50})
 try{
  s.pressButton('right')
  for(let i=0;i<90;i++)s.stepPanel()
  s.releaseButton('right')
  assert.equal(s.pressButton('back'),false)
  const atRelease=s.pos.x
  for(let i=0;i<18;i++)s.stepPanel()
  assert.ok(s.pos.x>atRelease)
  assert.equal(s.pressButton('back'),true)
  for(let i=0;i<60;i++)s.stepPanel()
  assert.equal(s.vel.z,-1)
  const recorded=timingInputs(.5,60*dt,0,s.config)
  assert.equal(recorded.length,90+18+60+1)
  const replay=new Simulation(s.config)
  try{
   for(const input of recorded.slice(0,-1))replay.step(...input)
   assert.deepEqual(s.ring.translation(),replay.ring.translation())
  }finally{replay.dispose()}
 }finally{s.dispose()}
})

test('video measurements convert scale, oscillations and drum load to model units',()=>{
 const p=(x,t,y=0)=>({x,t,y})
 const pair=[p(0,0),p(40,.5)]
 const measure=k=>estimate(k,pair,c,1.25,500).values[k]
 assert.equal(measure('speedZ'),100)
 assert.equal(measure('brakeAccel'),400)
 assert.ok(Math.abs(measure('stallTorque')-49.05/(1-100/c.liftSpeed))<1e-8)
 const t=2*Math.PI*Math.sqrt((c.chain+50)/9810)
 assert.ok(Math.abs(estimate('swing',[p(0,0),p(0,t)],c).values.chain-c.chain)<1e-8)
 const decay=estimate('decay',[p(100,0),p(-80,.5),p(64,1)],c)
 assert.ok(Math.abs(decay.values.damping+4*Math.log(.8))<1e-8)
 assert.ok(estimate('twist',pair,c).values.torsion>0)
 const spin=estimate('spin',[p(0,0),p(10,0),p(0,1,10),p(-7,2,7)],c)
 assert.equal(spin.values.ringSpin,90)
 assert.throws(()=>estimate('speed',pair,c,0))
})

test('video tracking locates a translated feature and rejects a featureless patch',()=>{
 const frame=(x,y)=>{
  const data=new Uint8ClampedArray(40*40*4)
  for(let i=0;i<5;i++)for(let j=0;j<5;j++)data[4*((y+i)*40+x+j)+1]=255
  return data
 }
 const p={x:16,y:16}
 assert.deepEqual(trackPatch(frame(16,16),frame(20,14),40,40,p,p),{x:20,y:14})
 assert.equal(trackPatch(frame(0,0),frame(20,14),40,40,p,p),null)
})
