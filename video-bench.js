import {Simulation,dt} from './physics.js'

// Measure the low-frequency lateral mode, including the ring and articulated links.
export function swingPeriod(config){
 const s=new Simulation(config)
 try{
  for(let i=0;i<90;i++)s.step(1,0)
  while(s.vel.x>0)s.step()
  const crossings=[]
  let last=s.ring.translation().x-s.pos.x
  for(let j=0;j<5/dt;j++){
   s.step()
   const x=s.ring.translation().x-s.pos.x
   if(last<0&&x>=0)crossings.push((j-last/(x-last))*dt)
   last=x
   if(crossings.length===4)break
  }
  return (crossings.at(-1)-crossings[0])/(crossings.length-1)
 }finally{s.dispose()}
}

// Measure a plain landing clear of the hook, independent of player timing.
// Translate the whole rig together to avoid imparting horizontal momentum.
export function landing(config){
 const s=new Simulation(config)
 try{
  const x=.42-s.width*.24,z=-.16
  const shift=p=>{p.x+=x-s.pos.x;p.z+=z-s.pos.z}
  for(const b of [s.anchor,s.winchGimbal,s.winchHead,...s.links,s.connector,s.ring]){
   if(!b)continue
   const p=b.translation()
   shift(p);b.setTranslation(p,true)
  }
  s.wire?.points.forEach(shift)
  s.pos.x=x;s.pos.z=z
  let start,end
  for(let i=0;i<14/dt;i++){
   s.step(0,0,i===0)
   if(s.contacts.ringContact){
    start??=s.time
    end=s.time
   }
   if(s.phase==='hold'||s.phase==='miss')break
  }
  return {start,end,seconds:end-start}
 }finally{s.dispose()}
}

// Compare the first and sixth peak-to-peak widths after stopping the carriage.
export function spanRatio(config,period){
 const s=new Simulation(config)
 try{
  for(let i=0;i<90;i++)s.step(1,0)
  while(s.vel.x>0)s.step()
  const spans=[]
  for(let k=0;k<6;k++){
   let min=Infinity,max=-Infinity
   for(let j=0;j<Math.round(period/dt);j++){
    s.step()
    const x=s.ring.translation().x
    min=Math.min(min,x)
    max=Math.max(max,x)
   }
   spans.push(max-min)
  }
  return spans[5]/spans[0]
 }finally{s.dispose()}
}

export function measure(config,goal){
 return {
  period:goal.period?swingPeriod(config):null,
  contact:landing(config).seconds,
  ratio:config.diameter/config.boardWidth,
  decay:goal.decay?spanRatio(config,goal.period):null
 }
}
