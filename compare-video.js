import {ready} from './physics.js'
import {presets,originalSettings} from './presets.js'
import {videoFits,targets} from './video-references.js'
import {measure} from './video-bench.js'

await ready
const rows=[]
for(const [id,[ref]] of Object.entries(videoFits)){
 const goal=targets(ref)
 const before=measure(originalSettings(id),goal)
 const after=measure(presets.find(p=>p.id===id).config,goal)
 for(const key of Object.keys(goal)){
  if(goal[key]==null)continue
  const round=x=>Number(x.toFixed(3))
  rows.push({id,key,video:round(goal[key]),before:round(before[key]),after:round(after[key])})
 }
}
console.table(rows)
for(const key of ['period','contact','ratio','decay']){
 const set=rows.filter(r=>r.key===key)
 const mae=field=>set.reduce((n,r)=>n+Math.abs(r[field]-r.video),0)/set.length
 console.log(key,'n='+set.length,'MAE',mae('before').toFixed(3),'→',mae('after').toFixed(3))
}
