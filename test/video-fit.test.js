import test from 'node:test'
import assert from 'node:assert/strict'
import {ready,defaults} from '../physics.js'
import {presets} from '../presets.js'
import {targets,videoFits} from '../video-references.js'
import {measure} from '../video-bench.js'

await ready
test('the six reference clips calibrate nine variants without changing unrelated dwell times',()=>{
 const fits=presets.filter(p=>p.measurement)
 assert.equal(fits.length,9)
 assert.equal(new Set(fits.map(p=>new URL(p.source).searchParams.get('v'))).size,6)
 for(const p of presets.filter(p=>!p.measurement))assert.equal(p.config.bottomWait,defaults.bottomWait)
})

for(const [id,[ref]] of Object.entries(videoFits)){
 test('reference window and simulated motion for '+id,()=>{
  const p=presets.find(p=>p.id===id)
  assert.ok(p.source.includes(ref.video))
  for(const t of [...ref.contact,...ref.peaks??[]])assert.ok(t>=ref.from&&t<=ref.to)
  const goal=targets(ref)
  const actual=measure(p.config,goal)
  // Approximate tolerances for manual readings at ~10 samples per second.
  for(const [key,tolerance] of Object.entries({contact:.20,period:.05,ratio:.04,decay:.10})){
   if(goal[key]==null)continue
   assert.ok(Math.abs(actual[key]-goal[key])<tolerance,key+' '+actual[key]+' vs '+goal[key])
  }
 })
}
