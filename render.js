import * as T from 'three'
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js'
import {OrbitControls} from 'three/addons/controls/OrbitControls.js'

export {wirePath} from './wire.js'

export function viewport(el){
 const renderer=new T.WebGLRenderer({antialias:true,powerPreference:'high-performance'})
 renderer.setPixelRatio(Math.min(devicePixelRatio,1.5))
 renderer.shadowMap.enabled=false
 el.prepend(renderer.domElement)
 const scene=new T.Scene();scene.background=new T.Color(0x141c21)
 scene.fog=new T.FogExp2(0x141c21,.048)
 const pm=new T.PMREMGenerator(renderer),room=new RoomEnvironment()
 scene.environment=pm.fromScene(room,.05).texture;pm.dispose();room.dispose()
 const camera=new T.PerspectiveCamera(42,1,.1,100)
 const orbit=new OrbitControls(camera,renderer.domElement);orbit.enablePan=false;orbit.minZoom=.65;orbit.maxZoom=3;orbit.maxPolarAngle=Math.PI*.48
 const material=(color,metalness=.35,roughness=.45)=>new T.MeshStandardMaterial({color,metalness,roughness})
 const dark=material(0x27333b),rail=material(0x7e8f98,.8),light=material(0xc6cfd3,.84,.24),orange=material(0xff751b,.42,.3),black=material(0x141a20)
 const acrylic=new T.MeshPhysicalMaterial({color:0xc4eaed,metalness:.08,roughness:.18,transparent:true,opacity:.42})
 const wood=material(0xb98955,.04,.78),brass=material(0xc6a34a,.78,.23)
 const guideMat=new T.MeshBasicMaterial({color:0x66e3b4,transparent:true,opacity:.45,depthWrite:false})
 const mesh=(parent,g,m,x=0,y=0,z=0)=>{const o=new T.Mesh(g,m);o.position.set(x,y,z);parent.add(o);return o}
 const box=(p,m,x,y,z,w,h,d)=>mesh(p,new T.BoxGeometry(w,h,d),m,x,y,z)

 // Cabinet dimensions are in decimetres. The prize board is 96 cm above the floor.
 const led=new T.MeshBasicMaterial({color:0xebfbff})
 const enamel=material(0xc6d4d6,.2),trim=material(0x43757b,.45)
 const floorY=-9.6,frontZ=2.12
 box(scene,material(0x48515a,.03),0,floorY-.1,0,70,.2,70)
 box(scene,enamel,0,-5.79,0,6.52,7.62,4.34)
 const glass=new T.MeshStandardMaterial({color:0xb4dbde,transparent:true,opacity:.10,depthWrite:false,roughness:.15})
 for(const x of [-3.18,3.18]){
  const pane=box(scene,glass,x,3.4,0,.025,6.6,4.2);pane.castShadow=false
  box(scene,enamel,x,2.55,frontZ,.13,8.9,.14)
  box(scene,trim,x,-1.0,0,.14,1.85,4.26)
 }
 box(scene,enamel,0,-1.1,frontZ,6.52,1.78,.14)
 box(scene,trim,0,-.26,frontZ,6.52,.12,.17)
 box(scene,enamel,0,-.98,2.55,6.52,.23,.94)
 for(const [x,m] of [[-.54,orange],[.54,trim]]){
  mesh(scene,new T.CylinderGeometry(.21,.23,.08,32),black,x,-.83,2.66)
  mesh(scene,new T.CylinderGeometry(.166,.18,.09,32),m,x,-.76,2.66)
 }
 const base=new T.Group();scene.add(base)
 box(base,dark,0,-.15,0,6.2,.28,4.1)
 box(base,black,0,-.017,0,6.19,.03,4.09)
 for(let i=-12;i<=12;i++)box(base,rail,i*.25,.001,2.005,.009,.006,i%4===0?.105:.045)
 for(let side of [-1,1]){
  box(base,black,0,-.15,side*2.055,6.04,.075,.018)
  for(let x of [-2.97,2.97])mesh(base,new T.CylinderGeometry(.052,.052,.02,6),rail,x,.005,side*1.92)
 }
 // Fixed cabinet edges give the player depth references during travel.
 for(const x of [-3.18,3.18]){
  box(scene,rail,x,2.9,-2.12,.09,6,.09)
  box(scene,rail,x,.09,0,.11,.18,4.24)
 }
 box(scene,enamel,0,2.5,-2.22,6.45,8.8,.10)
 for(const y of [.22,1.65,3.65])box(scene,rail,0,y,-2.14,6.4,.045,.04)
 // Diffused arcade cabinet LED lighting (overhead + soft side fills, no harsh shadows)
 scene.add(new T.HemisphereLight(0xf2f7ff,0x6a7682,2.1))
 const overhead=new T.DirectionalLight(0xfffaf2,1.65);overhead.position.set(0,9,1.5);scene.add(overhead)
 const fillL=new T.DirectionalLight(0xeef6ff,0.75);fillL.position.set(-4,4,3);scene.add(fillL)
 const fillR=new T.DirectionalLight(0xfff4ea,0.75);fillR.position.set(4,4,3);scene.add(fillR)

 // Optional laser guide from ring center down to board height
 const guideGroup=new T.Group()
 guideGroup.visible=false
 const guideLine=new T.Mesh(new T.CylinderGeometry(.009,.009,1,8),guideMat)
 const guideDot=new T.Mesh(new T.RingGeometry(.055,.085,24),guideMat)
 guideDot.rotation.x=-Math.PI/2
 guideGroup.add(guideLine,guideDot)
 scene.add(guideGroup)

 // Optional 3D AI optimal-aim target marker (teal ring + vertical sighting line)
 const targetMat=new T.MeshBasicMaterial({color:0x22c7bd,transparent:true,opacity:.72,depthWrite:false})
 const targetLineMat=new T.MeshBasicMaterial({color:0x22c7bd,transparent:true,opacity:.28,depthWrite:false})
 const targetGroup=new T.Group()
 targetGroup.visible=false
 const targetRing=new T.Mesh(new T.RingGeometry(.085,.12,28),targetMat)
 targetRing.rotation.x=-Math.PI/2
 const targetCore=new T.Mesh(new T.CircleGeometry(.024,16),targetMat)
 targetCore.rotation.x=-Math.PI/2
 const targetPole=new T.Mesh(new T.CylinderGeometry(.007,.007,1,8),targetLineMat)
 targetGroup.add(targetRing,targetCore,targetPole)
 scene.add(targetGroup)
 let targetWorld=null

 let hookMeshes=[]
 let dynamic,objects=[],geo,wire,swivel,sim,bridge,car
 const upVec=new T.Vector3(0,1,0)
 const addGroup=p=>{const g=new T.Group();p.add(g);return g}
 function set(s){
  if(dynamic){scene.remove(dynamic);dynamic.traverse(o=>o.geometry?.dispose())}
  sim=s;objects=[];hookMeshes=[];hasSnap=false;dynamic=addGroup(scene)
  base.position.y=-s.pitDepth
  if(!s.config.bars){
   const ped=box(dynamic,dark,.42,-s.pitDepth/2,-.16,s.width*.88,s.pitDepth,s.depth*.88)
   ped.position.copy(s.pedestalCenter)
   if(s.config.boardSlope)ped.rotation.x=T.MathUtils.degToRad(s.config.boardSlope)
  }
  for(const bar of (s.supportBars ?? s.supports.map(z=>({z,y:-.055})))){
   const cyl=mesh(dynamic,new T.CylinderGeometry(.055,.055,6.2,16),s.config.supportMu>=.8?black:s.config.supportMu===.42?enamel:light,0,bar.y,bar.z)
   cyl.rotation.z=Math.PI/2
   const postH=s.pitDepth+bar.y
   for(const x of [-3.08,3.08])box(dynamic,rail,x,-s.pitDepth+postH/2,bar.z,.12,postH,.16)
  }
  if(s.config.bars && Math.abs(s.config.boardSlope??0)>2){
   const slopeRad=T.MathUtils.degToRad(s.config.boardSlope)
   const dir=Math.sign(s.config.boardSlope)
   const stopZ=-.16+dir*(s.depth*.52)
   const stopY=-.055/Math.cos(slopeRad)-(stopZ+.16)*Math.tan(slopeRad)+.09
   for(const sx of [.42-s.width*.34,.42+s.width*.34]){
    mesh(dynamic,new T.CylinderGeometry(.028,.028,.11,10),orange,sx,stopY,stopZ)
   }
  }
  const bind=b=>{const g=addGroup(dynamic);const t=b.translation(),r=b.rotation();objects.push([g,b,new T.Vector3(t.x,t.y,t.z),new T.Quaternion(r.x,r.y,r.z,r.w)]);return g}
  const plate=bind(s.board)
  const plateMaterial=[rail,acrylic,wood][s.config.finish]
  box(plate,plateMaterial,0,0,0,s.width,s.plateHalf*2,s.depth)
  if(!s.config.finish)box(plate,dark,0,s.plateHalf-.001,0,s.width-.02,.006,s.depth-.02)
  for(const x of [-s.width/2+.09,s.width/2-.09])for(const z of [-s.depth/2+.09,s.depth/2-.09])mesh(plate,new T.CylinderGeometry(.042,.042,.015,6),light,x,s.plateHalf+.009,z)
  if(s.prize){
   const prize=bind(s.prize)
   const stem=s.loadLength-.32
   box(prize,rail,0,.32+stem/2,0,.025,stem,.025)
   box(prize,trim,0,0,0,.72,.64,.46)
   box(prize,orange,0,0,0,.08,.645,.465)
  }
  for(const {x,z} of s.hooks)mesh(plate,new T.CylinderGeometry(.09,.105,.055,14),rail,x,s.plateHalf+.027,z)
  for(const part of s.parts.filter(p=>p.kind==='hook')){
   const delta=part.d.clone().sub(part.a)
   const rod=mesh(plate,new T.CapsuleGeometry(part.r,delta.length(),5,12),s.config.hookModulus===100?brass:light)
   hookMeshes.push({rod,part})
   rod.position.copy(part.a).lerp(part.d,.5);rod.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),delta.normalize())
  }
  if(s.connector)mesh(bind(s.connector),new T.TorusGeometry(s.config.connector/200,.012,10,24),light)
  const ringGroup=bind(s.ring)
  const ringMat=s.config.ringDensity===8.5?brass:s.config.ringDensity||s.config.finish?light:orange
  if(s.config.ringShape){
   for(const part of s.parts.filter(p=>p.kind==='ring')){
    const delta=part.d.clone().sub(part.a)
    const seg=mesh(ringGroup,new T.CapsuleGeometry(part.r,delta.length(),4,8),ringMat)
    seg.position.copy(part.a).lerp(part.d,.5);seg.quaternion.setFromUnitVectors(upVec,delta.normalize())
   }
  }else{
   mesh(ringGroup,new T.TorusGeometry(s.r,s.config.thickness/200,14,48),ringMat)
  }
  const len=s.config.chain/100/s.links.length
  s.links.forEach((l,i)=>{
   const group=bind(l)
   if(s.config.beadChain){
    mesh(group,new T.SphereGeometry(.035,12,10),light)
    mesh(group,new T.CylinderGeometry(.009,.009,len,8),rail)
   }else if(s.config.linkDetail){
    for(const part of s.parts.filter(p=>p.b===l)){
     const delta=part.d.clone().sub(part.a)
     const seg=mesh(group,new T.CapsuleGeometry(part.r,delta.length(),3,6),light)
     seg.position.lerpVectors(part.a,part.d,.5)
     seg.quaternion.setFromUnitVectors(upVec,delta.normalize())
    }
   }else{
    const link=mesh(group,new T.TorusGeometry(.057,.017,8,20),light)
    link.scale.y=len/.114;link.rotation.y=i%2*Math.PI/2
   }
  })
  const top=s.home+.32
  for(const side of [-1,1]){
   box(dynamic,trim,3.12*side,top+.22,0,.14,.18,4.24)
   box(dynamic,led,3.12*side,top+.12,0,.081,.025,4)
   box(dynamic,orange,3.12*side,top+.2,2.11,.15,.08,.06)
  }
  for(const z of [-1.65,1.65]){
   box(dynamic,rail,0,top,z,5.55,.12,.12)
   box(dynamic,dark,0,top-.016,z+.065,5.56,.043,.016)
   for(const x of [-2.78,2.78])box(dynamic,black,x,top,z,.13,.17,.17)
  }
  bridge=addGroup(dynamic);box(bridge,rail,0,top+.02,0,.15,.17,3.5)
  for(const z of [-1.65,1.65])box(bridge,dark,0,top+.04,z,.38,.28,.29)
  car=addGroup(dynamic);box(car,black,0,top,0,.48,.36,.48)
  box(car,orange,0,top-.05,.247,.43,.18,.03)
  for(let i=-1;i<=1;i++)box(car,dark,i*.085,top-.05,.267,.029,.09,.015)
  box(car,rail,0,top-.245,0,.22,.13,.22)
  if(s.winchMode){
   mesh(car,new T.CylinderGeometry(.018,.018,.05,8),rail,0,s.home+.025,0)
   const segment=new T.CylinderGeometry(.011,.011,1,8)
   wire=s.wire.points.slice(1).map(()=>mesh(dynamic,segment,light))
  }else{
   geo=mesh(dynamic,new T.CylinderGeometry(.021,.021,1,10),light)
  }
  swivel=s.winchMode?mesh(dynamic,new T.SphereGeometry(.04,12,10),rail):null
 }

 const reflection=new T.MeshPhysicalMaterial({color:0x9ecbd3,transparent:true,depthWrite:false,roughness:.07,metalness:.65})
 const windowPane=mesh(scene,new T.PlaneGeometry(6.24,7),reflection,0,3.3,frontZ)
 const glow=new T.MeshBasicMaterial({color:0xf4ffff,transparent:true,depthWrite:false})
 const stripes=[-1,1].map(side=>{
  const strip=mesh(scene,new T.PlaneGeometry(1.48,.065),glow,side*2,5.3,frontZ+.01)
  strip.rotation.z=side*.18
  return strip
 })
 const paths=[0xff933d,0x56dded].map(color=>{
  const line=new T.Line(new T.BufferGeometry(),new T.LineBasicMaterial({color,transparent:true,opacity:.88,depthTest:false}))
  line.renderOrder=5
  scene.add(line)
  return line
 })
 function traces(...sets){
  paths.forEach((line,i)=>{
   line.visible=!!sets[i]?.length
   if(!line.visible)return
   line.geometry.dispose()
   line.geometry=new T.BufferGeometry().setFromPoints(sets[i])
  })
 }
 const angles={eyeX:0,eyeDistance:56,reflection:8,eyeHeight:159,pitch:35,yaw:0,fov:44}
 let viewIndex=0
 function view(i){
  windowPane.visible=i===0
  stripes.forEach(strip=>strip.visible=i===0)
  viewIndex=i
  const home=sim?.home??4
  if(i===0){
   // Eye height is measured from the floor in cm. Scene units are dm.
   camera.position.set(angles.eyeX/10,floorY+angles.eyeHeight/10,frontZ+angles.eyeDistance/10)
   reflection.opacity=angles.reflection/100
   glow.opacity=angles.reflection/60
   stripes.forEach(strip=>strip.position.y=4.45+(angles.eyeHeight-159)/24)
   const pitch=T.MathUtils.degToRad(angles.pitch), yaw=T.MathUtils.degToRad(angles.yaw)
   orbit.target.set(Math.cos(pitch)*Math.sin(yaw),-Math.sin(pitch),-Math.cos(pitch)*Math.cos(yaw)).multiplyScalar(8).add(camera.position)
  }else if(i===1){
   orbit.target.set(0,home*.46,0)
   const distance=Math.max(9,home*1.9)
   camera.position.copy(orbit.target).add(new T.Vector3(.54*distance,.36*distance,.86*distance))
  }else if(i===2){
   orbit.target.set(0,0,0)
   camera.position.set(0,12,.01)
  }else if(i===3||i===5){
   // Side view from right to judge Z depth accurately
   orbit.target.set(.42,home*.35,-.16)
   camera.position.set(i===3?9.5:-9.5,home*.42,-.16)
  }else{
   // Hook close-up view
   orbit.target.set(.42,.32,-.16)
   camera.position.set(2.35,2.05,2.45)
  }
  orbit.enableRotate=i===1||i===4
  orbit.enableZoom=i===1||i===3||i===5||i===4
  camera.zoom=1;resize();orbit.update()
 }
 function resize(){
  const w=el.clientWidth,h=el.clientHeight
  if(!w||!h)return
  camera.aspect=w/h
  const vertical=viewIndex===0?angles.fov:viewIndex===4?32:42
  const horizontal=viewIndex===0?Math.max(65,angles.fov*1.36):48
  camera.fov=Math.max(vertical,T.MathUtils.radToDeg(2*Math.atan(Math.tan(T.MathUtils.degToRad(horizontal/2))/camera.aspect)))
  camera.updateProjectionMatrix();renderer.setSize(w,h)
 }
 new ResizeObserver(resize).observe(el)
 const _vD=new T.Vector3(),_curP=new T.Vector3(),_curQ=new T.Quaternion()
 const _prevCar=new T.Vector3()
 let hasSnap=false
 function snapshot(){
  if(!sim)return
  for(const item of objects){
   const b=item[1]
   item[2].copy(b.translation())
   item[3].copy(b.rotation())
  }
  _prevCar.copy(sim.pos)
  hasSnap=true
 }
 function sync(alpha=1){
  const a=hasSnap?Math.max(0,Math.min(1,alpha)):1
  for(const [g,b,pp,pq] of objects){
   const t=b.translation(),r=b.rotation()
   if(a<1){
    _curP.set(t.x,t.y,t.z);_curQ.set(r.x,r.y,r.z,r.w)
    g.position.lerpVectors(pp,_curP,a)
    g.quaternion.slerpQuaternions(pq,_curQ,a)
   }else{
    g.position.set(t.x,t.y,t.z);g.quaternion.set(r.x,r.y,r.z,r.w)
   }
  }
  for(const {rod,part} of hookMeshes){
   rod.position.lerpVectors(part.a,part.d,.5)
   rod.quaternion.setFromUnitVectors(upVec,_vD.subVectors(part.d,part.a).normalize())
  }
  const cx=a<1?_prevCar.x+(sim.pos.x-_prevCar.x)*a:sim.pos.x
  const cy=a<1?_prevCar.y+(sim.pos.y-_prevCar.y)*a:sim.pos.y
  const cz=a<1?_prevCar.z+(sim.pos.z-_prevCar.z)*a:sim.pos.z
  bridge.position.x=car.position.x=cx;car.position.z=cz
  const ceiling=sim.home+.04
  if(sim.winchMode && sim.winchHead){
   const wirePoints=sim.wire.points
   wire.forEach((part,i)=>{
    const pa=wirePoints[i],pb=wirePoints[i+1]
    _vD.subVectors(pb,pa)
    part.position.lerpVectors(pa,pb,.5)
    part.scale.y=_vD.length()+.001
    part.quaternion.setFromUnitVectors(upVec,_vD.normalize())
   })
   swivel.position.copy(wirePoints.at(-1))
  }else{
   geo.position.set(cx,(ceiling+cy)/2,cz)
   geo.scale.set(1,Math.max(.005,ceiling-cy),1)
   geo.quaternion.identity()
  }
  if(guideGroup.visible){
   const rp=sim.ring.translation()
   const floorLevel=sim.board.translation().y+sim.plateHalf+.01
   const h=Math.max(.02,rp.y-floorLevel)
   guideLine.position.set(rp.x,floorLevel+h/2,rp.z)
   guideLine.scale.y=h
   guideDot.position.set(rp.x,floorLevel,rp.z)
  }
  if(targetGroup.visible && targetWorld){
   const floorLevel=sim.board.translation().y+sim.plateHalf+.014
   const poleH=Math.max(.3,sim.home-floorLevel)
   targetRing.position.set(targetWorld.x,floorLevel,targetWorld.z)
   targetCore.position.set(targetWorld.x,floorLevel+.001,targetWorld.z)
   targetPole.position.set(targetWorld.x,floorLevel+poleH/2,targetWorld.z)
   targetPole.scale.y=poleH
  }
 }
 function preview(s){
  const visible=paths.map(line=>line.visible)
  paths.forEach(line=>line.visible=false)
  const prevGuide=guideGroup.visible
  const prevTarget=targetGroup.visible
  guideGroup.visible=false
  targetGroup.visible=false
  set(s);sync()
  const thumb=new T.PerspectiveCamera(32,1.6,.1,100)
  const size=renderer.getSize(new T.Vector2()),ratio=renderer.getPixelRatio()
  renderer.setPixelRatio(1);renderer.setSize(320,200,false)
  const sheet=document.createElement('canvas');sheet.width=640;sheet.height=200
  const ctx=sheet.getContext('2d')
  for(let i=0;i<2;i++){
   if(i===0){thumb.position.set(0,6.3,frontZ+5.6);thumb.fov=44;thumb.updateProjectionMatrix();thumb.lookAt(0,1.65,0)}
   else{thumb.fov=32;thumb.updateProjectionMatrix();thumb.position.set(2.15,2.0,2.6);thumb.lookAt(.42,.18,-.16)}
   renderer.render(scene,thumb);ctx.drawImage(renderer.domElement,320*i,0)
  }
  renderer.setPixelRatio(ratio);renderer.setSize(size.x,size.y)
  paths.forEach((line,i)=>line.visible=visible[i])
  guideGroup.visible=prevGuide
  targetGroup.visible=prevTarget
  return sheet.toDataURL('image/webp',.85)
 }
 return {
  set,traces,view,preview,angles,snapshot,
  setGuide(v){guideGroup.visible=!!v},
  setTarget(pos){targetWorld=pos;targetGroup.visible=!!pos},
  draw(alpha=1){sync(alpha);orbit.update();renderer.render(scene,camera)}
 }
}
