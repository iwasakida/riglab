import {estimate,distance,trackPatch} from './calibration.js'

const $=id=>document.getElementById(id)
const modes={
 scale:['長さの基準',2,'同じフレームで、長さが分かる物の両端をクリック'],
 speed:['横速度',2,'定速移動中の台車を開始・終了で指定'],
 speedZ:['奥速度',2,'側面から定速移動中の台車を開始・終了で指定'],
 accel:['横の加速',2,'静止から定速に達するまで'],
 accelZ:['奥の加速',2,'側面から静止から定速に達するまで'],
 brakeAccel:['横の制動',2,'減速開始から完全停止まで'],
 brakeZ:['奥の制動',2,'側面から減速開始から完全停止まで'],
 dropSpeed:['下降速度',2,'定速下降中の巻き取りヘッドを開始・終了で指定'],
 liftSpeed:['無負荷の上昇速度',2,'負荷がごく小さい巻き上げの定速区間'],
 stallTorque:['停止トルク',2,'総質量と無負荷速度を設定し、負荷を掛けた定速区間を指定'],
 swing:['振り子の長さ',2,'上端で小さく揺れる輪が同じ側に戻る連続2回の山を指定'],
 decay:['揺れの減衰',3,'左右交互の折り返し3点（右 → 左 → 右など）'],
 twist:['ねじり剛性',2,'同じ方向の最大ねじれから次の同じ方向の最大ねじれまで'],
 spin:['回転と抵抗',4,'上から見て回転中心、続いて輪の目印を3時刻で指定。各区間は半回転未満']
}
export function videoLab(api){
 $('calibrate').insertAdjacentHTML('beforeend',`<div class="tools">
 <input id="clip" type="file" accept="video/*">
 <p>端末内で処理します。左が実機、右がシミュレーションです。推定には撮影角度や遠近による誤差があります。</p>
 <div id="videoTools" hidden>
 <div id="compare"><canvas id="footage"></canvas><canvas id="mirror"></canvas></div>
 <input id="seekVideo" type="range" min="0" max="1" step=".001" aria-label="動画の時刻">
 <div class="toolrow"><button id="playClip">再生 / 停止</button><button id="beforeFrame">−1</button><button id="afterFrame">＋1</button>
 <label>fps <input id="fps" type="number" value="30" min="1" max="240"></label><output id="stamp"></output>
 <button id="linkClip">現在位置で同期</button></div>
 <div class="toolrow"><select id="measure" aria-label="測定項目"></select>
 <label>基準 mm <input id="known" type="number" value="100" min="1"></label>
 <label>吊り具込み g <input id="weight" type="number" value="400" min="1"></label></div>
 <p id="hint"></p>
 <div class="toolrow"><button id="track">1秒間追跡</button><button id="undoPoint">1点戻す</button><button id="clearPoints">点を消す</button>
 <button id="estimate">計算</button><button id="useEstimate" disabled>この設定を反映</button></div>
 <p id="samples"></p><output id="estimateText"></output></div><p id="videoError"></p></div>`)
 const clip=document.createElement('video')
 clip.muted=true;clip.playsInline=true
 const canvas=$('footage'),ctx=canvas.getContext('2d',{willReadFrequently:true})
 const mirror=$('mirror'),view=$('scene').querySelector('canvas')
 const mode=$('measure')
 for(const [key,[title]] of Object.entries(modes))mode.add(new Option(title,key))
 let points=[],scale=0,patch,offset=null,tracking=false,job=0
 const fps=()=>Math.min(240,Math.max(1,+$('fps').value||30))
 function paint(){
  if(clip.readyState<2)return
  ctx.drawImage(clip,0,0,canvas.width,canvas.height)
  ctx.strokeStyle='#ff943d';ctx.lineWidth=2;ctx.beginPath()
  for(const {x,y} of points)ctx.lineTo(x,y)
  ctx.stroke()
  ctx.fillStyle='#69ffef'
  for(const {x,y} of points){ctx.beginPath();ctx.arc(x,y,4,0,7);ctx.fill()}
  $('stamp').textContent=clip.currentTime.toFixed(3)+' 秒'
  if(!$('seekVideo').matches(':active'))$('seekVideo').value=clip.currentTime
 }
 function refresh(){
  $('hint').textContent=modes[mode.value][2]+'。必要な点数 '+modes[mode.value][1]+' 点。'+(scale?' 基準 '+scale.toFixed(3)+' mm/px':'')
  $('samples').textContent=points.length+' 点　'+points.slice(-4).map(p=>p.t.toFixed(3)+' 秒').join(' → ')
  $('useEstimate').disabled=true
  $('estimateText').textContent=''
  paint()
 }
 function unlink(){
  offset=null;clip.pause();job++;tracking=false
  $('track').textContent='1秒間追跡';$('linkClip').textContent='現在位置で同期'
 }
 $('clip').onchange=e=>{
  const file=e.target.files[0];if(!file)return
  unlink()
  if(clip.src)URL.revokeObjectURL(clip.src)
  scale=0;points=[];mode.value='scale'
  $('videoTools').hidden=true;$('videoError').textContent=''
  clip.src=URL.createObjectURL(file)
 }
 clip.onerror=()=>$('videoError').textContent='動画を再生できません。ブラウザで開ける動画を選択してください。'
 clip.onloadeddata=()=>{
  const factor=640/Math.max(clip.videoWidth,clip.videoHeight)
  canvas.width=Math.round(clip.videoWidth*factor);canvas.height=Math.round(clip.videoHeight*factor)
  $('seekVideo').max=clip.duration
  $('videoTools').hidden=false
  refresh()
 }
 clip.onseeked=paint
 $('linkClip').onclick=()=>{
  if(offset!==null)return unlink()
  unlink();offset=clip.currentTime-api.getSim().time
  $('linkClip').textContent='同期を解除'
 }
 $('playClip').onclick=()=>{
  const start=clip.paused;unlink()
  if(start)clip.play().catch(()=>{})
 }
 function jump(t){unlink();clip.currentTime=Math.max(0,Math.min(t,clip.duration))}
 $('seekVideo').oninput=e=>jump(+e.target.value)
 $('beforeFrame').onclick=()=>jump(clip.currentTime-1/fps())
 $('afterFrame').onclick=()=>jump(clip.currentTime+1/fps())
 mode.onchange=$('clearPoints').onclick=()=>{unlink();points=[];refresh()}
 $('undoPoint').onclick=()=>{unlink();points.pop();refresh()}
 $('known').oninput=()=>{scale=0;refresh()}
 $('weight').oninput=refresh
 canvas.onclick=e=>{
  unlink()
  if(clip.seeking)return
  if(points.length>=modes[mode.value][1])points=[]
  const box=canvas.getBoundingClientRect()
  points.push({x:Math.round((e.clientX-box.left)*canvas.width/box.width),y:Math.round((e.clientY-box.top)*canvas.height/box.height),t:clip.currentTime})
  refresh()
 }
 $('track').onclick=async()=>{
  if(tracking)return unlink()
  unlink()
  const start=points[0]
  if(points.length!==1||modes[mode.value][1]!==2||['scale','twist','swing'].includes(mode.value)){
   $('estimateText').textContent='速度・加速・制動・トルクの測定で、模様のある開始点を1点指定してください。';return
  }
  tracking=true;$('track').textContent='ここで停止'
  const id=job,rate=fps()
  const {width:w,height:h}=canvas
  const pixels=()=>{ctx.drawImage(clip,0,0,w,h);return ctx.getImageData(0,0,w,h).data}
  let template,last=start
  for(let i=0;i<=rate&&start.t+i/rate<clip.duration;i++){
   const ok=await new Promise(resolve=>{
    const finish=v=>{clearTimeout(timer);clip.removeEventListener('seeked',done);resolve(v)}
    const done=()=>finish(true)
    const timer=setTimeout(()=>finish(false),2000)
    clip.addEventListener('seeked',done)
    clip.currentTime=start.t+i/rate
   })
   if(job!==id)return
   if(!ok)break
   if(!i){template=pixels();continue}
   const target=trackPatch(template,pixels(),w,h,start,last)
   if(!target){$('estimateText').textContent='追跡を見失いました。最後の点を確認してください。';break}
   last={...target,t:clip.currentTime}
   points.push(last);refresh()
  }
  unlink()
 }
 $('estimate').onclick=()=>{
  unlink()
  const key=mode.value
  $('useEstimate').disabled=true
  try{
   if(points.length<modes[key][1])throw Error('測定点が足りません。')
   if(key==='scale'){
    const value=+$('known').value/distance(...points)
    if(!Number.isFinite(value)||value<=0)throw Error('基準長と2点の位置を確認してください。')
    scale=value;mode.value='speed';points=[];refresh();return
   }
   const c=api.getSim().effectiveConfig
   const {values,note}=estimate(key,points,c,scale,+$('weight').value)
   patch={}
   const rows=Object.entries(values).map(([k,v])=>{
    const input=$(k)
    const proposed=Math.round(v/+input.step)*+input.step
    const adjusted=+Math.max(+input.min,Math.min(+input.max,proposed)).toFixed(4)
    if(!Number.isFinite(adjusted))throw Error('測定点を確認してください。')
    patch[k]=adjusted
    return input.parentNode.firstChild.textContent+' '+v.toFixed(2)+' → '+adjusted+' '+input.dataset.unit+'（現在 '+c[k].toFixed(2)+'）'
   })
   $('estimateText').textContent=note+'　'+rows.join(' ／ ')+'　範囲・刻みに合わせて反映し、筐体番号は基準の0に戻します。'
   $('useEstimate').disabled=false
  }catch(e){$('estimateText').textContent=e.message}
 }
 $('useEstimate').onclick=()=>{
  unlink()
  api.apply({...patch,cabinetId:0})
  $('estimateText').textContent+='　反映済み'
  $('useEstimate').disabled=true
 }
 return {sync(s,stop,rate){
  if(!$('calibrate').open||$('videoTools').hidden){if(!clip.paused)clip.pause();return}
  if(offset!==null){
   const target=s.time+offset
   if(stop||target<0||target>=clip.duration)clip.pause()
   else if(clip.paused)clip.play().catch(()=>{})
   clip.playbackRate=rate
   if(!clip.seeking&&Math.abs(target-clip.currentTime)>(stop ? .005 : .12))clip.currentTime=Math.max(0,Math.min(clip.duration,target))
  }
  if(!clip.paused)paint()
  if(mirror.width!==view.width||mirror.height!==view.height){mirror.width=view.width;mirror.height=view.height}
  mirror.getContext('2d').drawImage(view,0,0)
 }}
}
