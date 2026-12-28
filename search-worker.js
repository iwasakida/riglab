import {ready,Simulation,travel} from './physics.js'
import {evaluateTiming} from './rl-env.js'

self.onmessage=async({data:{config,size,jitter,hook}})=>{
 await ready
 const sim=new Simulation(config)
 const h=sim.getHookWorldPositions()[hook].apex
 const c=sim.effectiveConfig
 sim.dispose()
 // Trapezoidal velocity profile, including the drive's coast interval.
 const hold=(mm,v,a,b)=>mm/v+v/2*(1/a-1/b)-c.releaseLag/1000
 const right=hold((h.x-travel.left)*100,c.speed,c.accel,c.brakeAccel)
 const back=hold((travel.front-h.z)*100,c.speedZ||c.speed,c.accelZ||c.accel,c.brakeZ||c.brakeAccel)
 const directions=[[1,0],[-1,0],[0,1],[0,-1]]
 const offsets=jitter?[[0,0],...directions]:[[0,0]]
 const quarter=Math.PI/2*Math.sqrt((c.chain+c.connector+(c.diameter-c.thickness)/2+(c.winchMode?4:0))/9810)
 const waits=config.controlMode?[0,quarter,2*quarter]:[0]
 let best=null,step=0
 const total=size**2+4
 // Screen drop phases first, then spend the jitter trials on the best one.
 function test(x,z,index=-1){
  x=Math.max(.02,x);z=Math.max(.02,z)
  const choices=waits.map(wait=>({wait,...evaluateTiming(x,z,wait,config)}))
  const nominal=choices.sort((a,b)=>Number(b.won)-Number(a.won)||b.reward-a.reward)[0]
  const {wait}=nominal
  const trials=offsets.map(([dx,dz],i)=>{
   const tx=Math.max(0,x+jitter*dx),tz=Math.max(0,z+jitter*dz)
   const result=i?evaluateTiming(tx,tz,wait,config):nominal
   return {...result,x:tx,z:tz,wait}
  })
  const successes=trials.filter(t=>t.won)
  const wins=successes.length
  const score=wins*100+Number(nominal.won)*10+trials.reduce((n,t)=>n+t.reward,0)/trials.length
  const candidate={index,x,z,wait,wins,count:trials.length,score,success:successes[0]}
  if(!best||score>best.score)best=candidate
  self.postMessage({...candidate,best,step:++step,total})
 }
 const mid=(size-1)/2
 for(let i=0;i<size**2;i++)test(right+(i%size-mid)*.09,back+(Math.floor(i/size)-mid)*.09,i)
 const seed=best
 for(const [dx,dz] of directions)test(seed.x+dx*.045,seed.z+dz*.045)
 self.postMessage({done:true})
}
