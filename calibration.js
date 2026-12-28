// Video points use canvas pixels and seconds. Distances are in the plane of
// the scale reference. Rotation measurements require a view along the axis.
export const distance=(a,b)=>Math.hypot(b.x-a.x,b.y-a.y)
export function estimate(kind,points,c,scale=0,mass=0){
 const a=points[0],b=points.at(-1),t=b.t-a.t
 if(!(t>0))throw Error('時刻の異なる点を順に指定してください。')
 const result=(values,note)=>({values,note})
 if(kind==='swing'){
  const l=9810*(t/(2*Math.PI))**2
  const chain=l-c.connector-(c.diameter-c.thickness)/2-(c.winchMode?4:0)
  return result({chain},'周期 '+t.toFixed(3)+' 秒 ・ 単振り子換算の有効長 '+l.toFixed(1)+' mm')
 }
 if(kind==='decay'){
  const mid=points[1]
  // Ratio of successive peak-to-peak distances is the half-cycle decay.
  const ratio=distance(mid,b)/distance(a,mid)
  if(!(ratio>0&&ratio<1&&mid.t>a.t&&mid.t<b.t))throw Error('振幅が小さくなる連続した左右の折り返しを3点指定してください。')
  return result({damping:-4*Math.log(ratio)/t},'半周期の振幅比 '+ratio.toFixed(3)+' ・ 線形減衰の近似')
 }
 if(kind==='twist'||kind==='spin'){
  const inertia=.5*c.ringMass/1000*((c.diameter-c.thickness)/2000)**2
  if(kind==='twist'){
   const torsion=1000*inertia*(2*Math.PI/t)**2*c.chain/155/(c.beadChain ? .18 : 1)
   return result({torsion},'ねじれ周期 '+t.toFixed(3)+' 秒 ・ 薄い円環として推定')
  }
  const [center,p,q,r]=points
  const angle=(u,v)=>Math.atan2((u.x-center.x)*(v.y-center.y)-(u.y-center.y)*(v.x-center.x),(u.x-center.x)*(v.x-center.x)+(u.y-center.y)*(v.y-center.y))
  const w1=angle(p,q)/(q.t-p.t),w2=angle(q,r)/(r.t-q.t)
  if(!(q.t>p.t&&r.t>q.t&&w1*w2>0&&Math.abs(w1)>Math.abs(w2)))throw Error('中心の後に、同じ向きに減速する目印を時刻順に3点指定してください。')
  const drag=1000*inertia*(2*Math.log(w1/w2)/(r.t-p.t)-c.damping)-.09*c.torsion*155/c.chain*(c.beadChain ? .18 : 1)
  return result({ringSpin:w1*180/Math.PI,swivelDrag:Math.max(0,drag)},'初区間の角速度と減速から推定。復元トルクが小さい区間向け')
 }
 if(!(scale>0))throw Error('先に長さの基準を2点指定してください。')
 const d=distance(a,b)*scale,v=d/t
 if(!(v>0))throw Error('移動距離が不足しています。')
 let values={[kind]:v}
 if(['accel','accelZ','brakeAccel','brakeZ'].includes(kind))values={[kind]:2*d/t**2}
 if(kind==='stallTorque'){
  if(!(mass>0&&v<c.liftSpeed))throw Error('総質量と、無負荷速度より遅い定速の巻き上げ区間が必要です。')
  values={stallTorque:mass/1000*9.81*c.drumRadius/(1-v/c.liftSpeed)}
 }
 return result(values,d.toFixed(1)+' mm / '+t.toFixed(3)+' 秒 ・ 平均 '+v.toFixed(1)+' mm/s')
}

// Small-window template matching with a fixed initial patch to limit drift.
export function trackPatch(template,frame,w,h,start,last){
 const r=5,inside=(x,y)=>x>=r&&y>=r&&x<w-r&&y<h-r
 if(!inside(start.x,start.y))return null
 let score=Infinity,point=null,min=255,max=0
 const pixels=[]
 for(let j=-r;j<=r;j++)for(let i=-r;i<=r;i++){
  const offset=4*(j*w+i),g=template[4*(start.y*w+start.x)+offset+1]
  min=Math.min(min,g);max=Math.max(max,g);pixels.push([offset,g])
 }
 if(max-min<18)return null
 for(let dy=-12;dy<=12;dy++)for(let dx=-12;dx<=12;dx++){
  const x=last.x+dx,y=last.y+dy
  if(!inside(x,y))continue
  let error=(dx*dx+dy*dy)*4
  const k=4*(y*w+x)+1
  for(const [off,g] of pixels){
   error+=(frame[k+off]-g)**2
   if(error>=score)break
  }
  if(error<score){score=error;point={x,y}}
 }
 return score/pixels.length<1600?point:null
}
