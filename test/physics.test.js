import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {spawn} from 'node:child_process'
import readline from 'node:readline'
import {presets} from '../presets.js'
import {Simulation, ready, defaults} from '../physics.js'
import {RingGameEnv, evaluateTiming} from '../rl-env.js'
import {runActor, planAIPlay, adaptAIPlay} from '../ai-player.js'

await ready

function trial(xTicks,zTicks,settleTicks,config={}){
 const sim=new Simulation(config)
 try{
  for(let i=0;i<xTicks;i++)sim.step(1,0)
  for(let i=0;i<zTicks;i++)sim.step(0,-1)
  for(let i=0;i<settleTicks;i++)sim.step()
  sim.step(0,0,true)
  for(let i=0;i<1800&&!['won','miss'].includes(sim.phase);i++)sim.step()
  return {phase:sim.phase,peak:sim.peak,reason:sim.winReason,hooked:sim.hooked,engaged:sim.engaged}
 }finally{sim.dispose()}
}

test('a retained physical catch wins and replays identically',()=>{
 const a=trial(306,148,219,{stallTorque:300})
 assert.equal(a.phase,'won')
 assert.equal(a.reason,'lift')
 assert.equal(a.engaged,true)
 assert.deepEqual(trial(306,148,219,{stallTorque:300}),a)
})

test('a shallow no-return hook can lose a raised board after a jolt',()=>{
 const s=new Simulation({boardWidth:200,boardDepth:146,hookReturn:0,hookTip:.47})
 try{
  let jolted=false
  for(let i=0;i<2400&&!['won','miss'].includes(s.phase);i++){
   s.step(i<305?1:0,i>=305&&i<452?-1:0,i===671)
   if(!jolted&&s.phase==='hold'&&s.engaged&&s.timer>.39){
    // A short upward and backward impact unloads the arch.
    s.board.applyImpulse({x:0,y:4,z:-1},true)
    jolted=true
   }
  }
  assert.ok(jolted && s.peak>.65)
  assert.equal(s.engaged,false)
  assert.equal(s.phase,'miss')
 }finally{s.dispose()}
})

test('dropping away from a three-hook board misses',()=>{
 assert.equal(trial(0,0,30,{count:3,chain:265}).phase,'miss')
})

test('two-button panel permits one right hold followed by one back hold and a drop',()=>{
 const sim=new Simulation({controlMode:0})
 try{
  assert.equal(sim.pressButton('back'),false)
  assert.ok(sim.pressButton('right'))
  const start=sim.pos.clone()
  assert.equal(start.x,-2.25)
  assert.equal(start.z,1.4)
  sim.stepPanel()
  assert.ok(sim.pos.x>start.x)
  assert.equal(sim.pos.z,start.z)
  sim.releaseButton('right')
  assert.equal(sim.pressButton('right'),false)
  sim.stepPanel()
  assert.equal(sim.phase,'aim')
  assert.ok(sim.pressButton('back'))
  sim.stepPanel()
  assert.ok(sim.pos.z<start.z)
  sim.releaseButton('back')
  sim.stepPanel()
  assert.equal(sim.phase,'down')
  assert.equal(sim.pressButton('back'),false)
 }finally{sim.dispose()}
})

test('three-button mode waits after back release until drop is pressed',()=>{
 const sim=new Simulation({controlMode:1})
 try{
  assert.ok(sim.pressButton('right'))
  sim.stepPanel()
  sim.releaseButton('right')
  assert.ok(sim.pressButton('back'))
  sim.stepPanel()
  sim.releaseButton('back')
  assert.equal(sim.nextButton,'drop_wait')
  for(let i=0;i<30;i++)sim.stepPanel()
  assert.equal(sim.phase,'aim')
  assert.ok(sim.pressButton('drop'))
  sim.stepPanel()
  assert.equal(sim.phase,'down')
 }finally{sim.dispose()}
})

test('free control mode allows multi-directional swing building before drop',()=>{
 const sim=new Simulation({controlMode:2})
 try{
  assert.ok(sim.pressButton('right'))
  for(let i=0;i<20;i++)sim.stepPanel()
  const xAfterRight=sim.pos.x
  sim.releaseButton('right')
  assert.ok(sim.pressButton('left'))
  for(let i=0;i<40;i++)sim.stepPanel()
  assert.ok(sim.pos.x<xAfterRight)
  sim.releaseButton('left')
  assert.ok(sim.pressButton('drop'))
  sim.stepPanel()
  assert.equal(sim.phase,'down')
 }finally{sim.dispose()}
})

test('board surface friction and metal hook/ring friction are decoupled',()=>{
 const sim=new Simulation({friction:0.85,metalFriction:0.2})
 try{
  const boardFriction=sim.board.collider(0).friction()
  const hookFriction=sim.board.collider(1).friction()
  const ringFriction=sim.ring.collider(0).friction()
  assert.ok(Math.abs(boardFriction-0.85)<1e-5)
  assert.ok(Math.abs(hookFriction-0.2)<1e-5)
  assert.ok(Math.abs(ringFriction-0.2)<1e-5)
 }finally{sim.dispose()}
})

test('longer chains use proportionally more physical segments',()=>{
 const shortSim=new Simulation({chain:100})
 const longSim=new Simulation({chain:300})
 try{
  assert.ok(longSim.links.length>shortSim.links.length)
  assert.ok(longSim.links.length>=10)
 }finally{
  shortSim.dispose()
  longSim.dispose()
 }
})

test('a ring missing the small three-hook plate descends into the open space',()=>{
 const sim=new Simulation(presets.find(p=>p.id==='triple').config)
 try{
  const half=sim.board.collider(0).halfExtents()
  assert.ok(Math.abs(half.x-.9)<1e-5 && Math.abs(half.z-.55)<1e-5)
  let lowest=Infinity
  for(let tick=0;tick<1200;tick++){
   sim.step(0,0,tick===90)
   const q=sim.ring.rotation()
   const normalY=2*(q.y*q.z-q.w*q.x)
   const bottom=sim.ring.translation().y-sim.r*Math.sqrt(1-normalY**2)-sim.config.thickness/200
   lowest=Math.min(lowest,bottom)
  }
  assert.ok(lowest<-.25)
  assert.ok(Math.abs(sim.board.translation().y-.065)<.01)
  assert.equal(sim.phase,'miss')
 }finally{sim.dispose()}
})

test('every machine preset specifies the complete physics configuration',()=>{
 for(const preset of presets){
  assert.deepEqual(Object.keys(preset.config).sort(),Object.keys(defaults).sort(),preset.id)
  assert.ok(Object.values(preset.config).every(Number.isFinite),preset.id)
 }
})

test('produce layouts use distinct mounts on the physical board',()=>{
 const signatures=new Set()
 for(const {config} of presets.filter(p=>p.config.layout)){
  const sim=new Simulation(config)
  try{
   assert.equal(sim.hooks.length,config.count)
   for(const {x,z} of sim.hooks){
    assert.ok(Math.abs(x)<sim.width/2 && Math.abs(z)<sim.depth/2)
    assert.ok(sim.parts.some(p=>p.kind==='hook' && p.a.x===x && p.a.z===z))
   }
   signatures.add(JSON.stringify(sim.hooks))
  }finally{sim.dispose()}
 }
 assert.ok(signatures.size>=6)
})

test('RingGameEnv provides Gymnasium-style observations, dense rewards, and seeded DR',()=>{
 const env=new RingGameEnv({randomize:true,seed:42,actionRepeat:6})
 try{
  const r1=env.reset({seed:42})
  assert.equal(r1.obs.length,30)
  assert.ok(r1.obs.every(Number.isFinite))
  const s1=env.step(1)
  assert.equal(s1.obs.length,30)
  assert.ok(Number.isFinite(s1.reward))
  const r2=env.reset({seed:42})
  assert.deepEqual(r2.info.config,r1.info.config)
  const r3=env.reset({seed:99})
  assert.notEqual(r3.info.config.damping,r1.info.config.damping)
 }finally{env.dispose()}
})

test('evaluateTiming evaluates a 3-parameter timing policy cleanly',()=>{
 const res=evaluateTiming(304/180,148/180,219/180)
 assert.equal(res.won,true)
 assert.ok(res.reward>10)
 assert.ok(res.peak>1.0)
})

test('variable-length wire winch accelerates swing angular velocity during reel-in',()=>{
 const sim=new Simulation({winchMode:1,damping:0.05,chain:120,stroke:240,liftSpeed:220})
 try{
  // Move briefly to build a clean lateral pendulum swing, then drop away from the board
  for(let i=0;i<40;i++)sim.step(1,0,false)
  sim.step(0,0,true)
  let prevAng=0,maxOmegaExtended=0,maxOmegaReelIn=0
  for(let i=0;i<1200 && !['won','miss'].includes(sim.phase);i++){
   sim.step(0,0,false)
   const rp=sim.ring.translation()
   const ang=Math.atan2(rp.x-sim.pos.x,Math.max(0.05,sim.home-rp.y))
   const omega=Math.abs(ang-prevAng)*180
   prevAng=ang
   if(sim.phase==='settle')maxOmegaExtended=Math.max(maxOmegaExtended,omega)
   if(sim.phase==='up' && sim.cableLen<1.0)maxOmegaReelIn=Math.max(maxOmegaReelIn,omega)
  }
  assert.ok(maxOmegaExtended>0.05,'ring should be swinging at the bottom')
  assert.ok(maxOmegaReelIn>maxOmegaExtended*1.5,
   `expected reel-in angular speed (${maxOmegaReelIn.toFixed(2)}) > 1.5x extended (${maxOmegaExtended.toFixed(2)})`)
 }finally{sim.dispose()}
})

test('dropping the prize board without hooking onto a hook is a miss, not a win',()=>{
 const sim=new Simulation(presets.find(p=>p.id==='wood').config)
 try{
  // Board falls into pit without the ring ever engaging the hook -> must NOT count as a win
  sim.board.setTranslation({x:0.42,y:-0.5,z:1.2},true)
  for(let i=0;i<180;i++)sim.step(0,0,false)
  assert.equal(sim.hooked,false)
  assert.notEqual(sim.phase,'won')
  // Once genuinely hooked, dropping into pit counts as a drop win
  sim.hooked=true
  sim.step(0,0,false)
  assert.equal(sim.phase,'won')
  assert.equal(sim.winReason,'drop')
 }finally{sim.dispose()}
})

test('all ring shapes (O, D, triangle, oval) simulate cleanly without NaN',()=>{
 for(const ringShape of [0,1,2,3]){
  const sim=new Simulation({ringShape})
  try{
   for(let i=0;i<90;i++)sim.step(i<30?1:0,0,false)
   const t=sim.getTelemetry()
   assert.ok(Number.isFinite(t.ringPos.x) && Number.isFinite(t.ringPos.y))
   assert.ok(sim.parts.filter(p=>p.kind==='ring').length>=18)
  }finally{sim.dispose()}
 }
})

test('sloped board rests stably on stepped bars and stopLag delays crane response',()=>{
 const sloped=new Simulation(presets.find(p=>p.id==='d-ring-slope').config)
 try{
  for(let i=0;i<180;i++)sloped.step(0,0,false)
  assert.equal(sloped.phase,'aim')
  assert.ok(sloped.board.translation().y>-0.2,'sloped board should stay supported on bars until hooked')
 }finally{sloped.dispose()}

 const laggy=new Simulation({stopLag:90})
 try{
  const startX=laggy.pos.x
  for(let i=0;i<10;i++)laggy.step(1,0,false)
  assert.equal(laggy.pos.x,startX,'carrier should not move before stopLag expires')
  for(let i=0;i<20;i++)laggy.step(1,0,false)
  assert.ok(laggy.pos.x>startX,'carrier should move after stopLag expires')
 }finally{laggy.dispose()}
})

test('Node stdio RL bridge (rl/env-bridge.js) handles init, reset, fast-forward drop, and close',async()=>{
 const proc=spawn(process.execPath,['rl/env-bridge.js'],{stdio:['pipe','pipe','pipe']})
 const rl=readline.createInterface({input:proc.stdout})
 const iter=rl[Symbol.asyncIterator]()
 const rpc=async payload=>{
  proc.stdin.write(JSON.stringify(payload)+'\n')
  const {value}=await iter.next()
  return JSON.parse(value)
 }
 try{
  const initRes=await rpc({cmd:'init',presets:'diverse',fastForwardDrop:true,seed:7})
  assert.equal(initRes.ok,true)
  assert.equal(initRes.obsDim,30)
  assert.equal(initRes.presetCount,12)
  const resetRes=await rpc({cmd:'reset',seed:7})
  assert.equal(resetRes.ok,true)
  assert.equal(resetRes.obs.length,30)
  const moveRes=await rpc({cmd:'step',action:1})
  assert.equal(moveRes.ok,true)
  assert.equal(moveRes.terminated,false)
  const dropRes=await rpc({cmd:'step',action:5})
  assert.equal(dropRes.ok,true)
  assert.equal(dropRes.terminated,true,'fastForwardDrop should resolve episode to terminal phase')
  assert.ok(['won','miss'].includes(dropRes.info.phase))
  const closeRes=await rpc({cmd:'close'})
  assert.equal(closeRes.ok,true)
 }finally{
  rl.close()
  proc.kill()
 }
})

test('Contextual RL bridge (rl/contextual-bridge.js) runs 1-step continuous aim-offset trials across diverse presets',async()=>{
 const proc=spawn(process.execPath,['rl/contextual-bridge.js'],{stdio:['pipe','pipe','pipe']})
 const rl=readline.createInterface({input:proc.stdout})
 const iter=rl[Symbol.asyncIterator]()
 const rpc=async payload=>{
  proc.stdin.write(JSON.stringify(payload)+'\n')
  const {value}=await iter.next()
  return JSON.parse(value)
 }
 try{
  const initRes=await rpc({cmd:'init',presets:'diverse',randomizeYaw:true,seed:11})
  assert.equal(initRes.ok,true)
  assert.equal(initRes.obsDim,25)
  assert.equal(initRes.presetCount,12)
  const resetRes=await rpc({cmd:'reset',preset:'single',config:{ringYaw:0,ringSpin:0}})
  assert.equal(resetRes.ok,true)
  assert.equal(resetRes.obs.length,25)
  const stepRes=await rpc({cmd:'step',action:[0.2,0.3,0.0],recordInputs:true})
  assert.equal(stepRes.ok,true)
  assert.equal(stepRes.terminated,true)
  assert.ok(Number.isFinite(stepRes.reward))
  assert.ok(Array.isArray(stepRes.info.inputs) && stepRes.info.inputs.length>100)
  const closeRes=await rpc({cmd:'close'})
  assert.equal(closeRes.ok,true)
 }finally{
  rl.close()
  proc.kill()
 }
})

test('Browser JS AI player matches exported PyTorch SAC actor and wins live',()=>{
 const policy=JSON.parse(fs.readFileSync('public/ai-policy.json','utf8'))
 const jsOut=runActor(policy,policy.testObs)
 for(let i=0;i<3;i++){
  assert.ok(Math.abs(jsOut[i]-policy.testAction[i])<5e-4,`action[${i}] mismatch: ${jsOut[i]} vs ${policy.testAction[i]}`)
 }
 const cfg=presets.find(p=>p.id==='reverse').config
 const sim=new Simulation({...cfg,ringYaw:0,ringSpin:0})
 try{
  const plan=planAIPlay(policy,sim)
  assert.ok(plan.inputs.length>50)
  for(const [x,z,drop] of plan.inputs)sim.step(x,z,drop)
  for(let i=0;i<2400 && !['won','miss'].includes(sim.phase);i++)sim.step(0,0,false)
  assert.equal(sim.phase,'won')
  assert.equal(sim.hooked,true)
 }finally{sim.dispose()}

 // Test-time adaptation solves unseen custom setups (131mm ring, 90deg 35mm hook, 297mm stroke, pipe mode)
 const customCfg={
  ...defaults,
  bottomWait:3100,plateThickness:13,linkDetail:1,kineticRatio:0.78,hookModulus:100,wireDensity:12,
  cabinetId:0,cabinetVariation:8,loadLength:62.5,torsion:0.45,stallTorque:160,drumRadius:10,
  beadChain:1,finish:1,ringMass:72,diameter:131,thickness:4,ringYaw:0,ringSpin:0,bars:1,
  boardWidth:250,boardDepth:130,count:1,angle:90,hook:35,chain:140,damping:0.45,
  speed:180,accel:610,brakeAccel:880,dropSpeed:140,liftSpeed:150,mass:265,friction:0.4,
  metalFriction:0.28,stroke:297,controlMode:0,winchMode:0
 }
 const adapted=adaptAIPlay(policy,customCfg)
 assert.equal(adapted.won,true,'test-time adaptation should solve unseen custom setup')
 assert.equal(adapted.hooked,true)
})

test('a standard return hook can still slip out after a high lift',()=>{
 const a=trial(301,142,219,{boardWidth:200,boardDepth:146})
 assert.equal(a.hooked,true)
 assert.ok(a.peak>1)
 assert.equal(a.engaged,false)
 assert.equal(a.phase,'miss')
})

test('engagement requires threading the actual opening, not proximity to the apex',()=>{
 for(const ringShape of [0,1,2,3]){
  const s=new Simulation({ringShape})
  try{
   const {apex}=s.getHookWorldPositions()[0]
   const place=(x,y,z)=>{
    s.ring.setTranslation({x:apex.x+x,y:apex.y+y,z:apex.z+z},true)
    return s._findEngagedHookIndex()
   }
   assert.equal(place(0,0,0),0)
   assert.equal(place(0,0,-.2),-1)
   if(ringShape===1)assert.equal(place(0,.40,0),-1)
   if(ringShape===2)assert.equal(place(.30,-.25,0),-1)
   if(ringShape===3)assert.equal(place(.40,0,0),-1)
  }finally{s.dispose()}
 }
})

test('preset hook tips leave room above the plate for the ring wire',()=>{
 for(const {id,config} of presets){
  const s=new Simulation(config)
  try{
   for(const h of s.hooks){
    const gap=(h.tip.y-.065)*100-config.hookThickness/2
    assert.ok(gap>config.thickness,id)
   }
  }finally{s.dispose()}
 }
})

test('loads clear the supports and slopes start at zero lift',()=>{
 for(const config of [{load:160},{boardSlope:20},{boardSlope:-20,bars:1}]){
  const s=new Simulation(config)
  try{
   const start=s.board.translation()
   assert.ok(s.getTelemetry().lift<1e-6)
   for(let i=0;i<180;i++)s.step()
   const end=s.board.translation()
   assert.ok(Math.hypot(end.x-start.x,end.y-start.y,end.z-start.z)<.01)
   assert.ok(s.peak<.01)
  }finally{s.dispose()}
 }
})

test('the carriage can reverse immediately at a travel limit',()=>{
 const s=new Simulation()
 try{
  for(let i=0;i<90;i++)s.step(-1,1)
  assert.equal(s.vel.x,0)
  assert.equal(s.vel.z,0)
  s.step(1,-1)
  assert.ok(s.vel.x>0 && s.vel.z<0)
 }finally{s.dispose()}
})

test('the final hold check uses the same pit depth as the rest of the trial',()=>{
 const s=new Simulation({bars:1})
 try{
  s.hooked=true
  s.phase='hold'
  s.timer=.65
  s.board.setTranslation({x:.42,y:-.75,z:1.2},true)
  s.step()
  assert.equal(s.phase,'miss')
 }finally{s.dispose()}
})

test('drum torque slows the lift under contact load and stalls on overload',()=>{
 const s=new Simulation()
 try{
  let freeSpeed=0,loadedSpeed=Infinity,peakTorque=0
  for(let i=0;i<1800 && !['won','miss'].includes(s.phase);i++){
   s.step(i<304?1:0,i>=304&&i<452?-1:0,i===671)
   if(s.phase!=='up'||s.home-s.pos.y<.5)continue
   if(!s.hooked)freeSpeed=Math.max(freeSpeed,s.vel.y)
   if(s.engaged){
    loadedSpeed=Math.min(loadedSpeed,s.vel.y)
    peakTorque=Math.max(peakTorque,s.loadTorque)
   }
  }
  assert.ok(freeSpeed>1.2 && loadedSpeed<freeSpeed*.9)
  assert.ok(peakTorque>35)
 }finally{s.dispose()}

 const weak=new Simulation({stallTorque:10})
 try{
  for(let i=0;i<900&&weak.phase!=='miss';i++)weak.step(0,0,i===0)
  assert.equal(weak.phase,'miss')
  assert.equal(weak.overloaded,true)
  assert.equal(weak.vel.y,0)
  assert.ok(weak.loadTorque>weak.config.stallTorque)
 }finally{weak.dispose()}
})

test('link chain unwinds sooner than bead chain, zero stiffness allows free spin',()=>{
 function spin(torsion,beadChain){
  const s=new Simulation({ringSpin:90,torsion,beadChain})
  try{
   for(let i=0;i<180;i++)s.step()
   return {omega:s.ring.angvel().y,twist:s.getTelemetry().twistAngle}
  }finally{s.dispose()}
 }
 const link=spin(.45,0),bead=spin(.45,1),free=spin(0,0)
 assert.ok(link.omega<0 && bead.omega>0 && free.omega>bead.omega)
 assert.ok(link.twist<bead.twist && bead.twist<free.twist)
})

test('a suspended prize swings independently, pulls the board and slows with length',()=>{
 function halfPeriod(loadLength){
  const s=new Simulation({load:160,loadLength})
  try{
   const z=s.prize.translation().z
   s.prize.applyImpulse({x:0,y:0,z:.14},true)
   let maxAngle=0,boardSpeed=0
   for(let i=0;i<180;i++){
    s.step()
    maxAngle=Math.max(maxAngle,s.getTelemetry().prizeAngle)
    boardSpeed=Math.max(boardSpeed,Math.abs(s.board.linvel().z))
    if(s.prize.translation().z<z-.001){
     assert.ok(maxAngle>3 && s.getTelemetry().boardTilt<1)
     assert.ok(boardSpeed>1e-5)
     return i
    }
   }
   assert.fail('prize did not swing back')
  }finally{s.dispose()}
 }
 assert.ok(halfPeriod(100)>halfPeriod(50))
})

test('passing lift=true during settle immediately transitions to up',()=>{
 const s=new Simulation({bottomWait:3000})
 try{
  s.step(0,0,true)
  for(let i=0;i<600&&s.phase!=='settle';i++)s.step()
  assert.equal(s.phase,'settle')
  s.step(0,0,false,true)
  assert.equal(s.phase,'up')
 }finally{s.dispose()}
})
