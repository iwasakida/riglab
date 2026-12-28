import './lab.css'
import {dt} from './physics.js'
import {timingInputs} from './machine.js'
import {videoLab} from './video-lab.js'

const $=id=>document.getElementById(id)
const finished=s=>['miss','won'].includes(s.phase)
const mm=n=>Math.round(n*100)
const playSound=a=>a.play().catch(()=>{})

function effects(){
 const [motor,chain,metal]=['motor','chain','metal'].map(name=>new Audio('./sfx/'+name+'.wav'))
 motor.loop=true
 motor.volume=.15
 chain.volume=.23
 metal.volume=.32
 const mute=()=>[motor,chain,metal].forEach(a=>a.pause())
 let moving=false,touch=false,lastHit=-1
 $('sound').onchange=()=>{
  if(!$('sound').checked)return mute()
  chain.currentTime=0
  playSound(chain)
 }
 document.addEventListener('visibilitychange',()=>{if(document.hidden)mute()})
 return {mute,update(s,stop,rate){
  if(stop||document.hidden||!$('sound').checked)return mute()
  const speed=s.vel.length()
  motor.playbackRate=Math.max(.55,Math.min(1.6,(.77+speed*.16)*rate))
  if(speed>.02){
   if(motor.paused)playSound(motor)
  }else motor.pause()
  if(moving!==(speed>.02)){
   chain.currentTime=0
   playSound(chain)
  }
  moving=speed>.02
  if(s.contacts.ringContact&&!touch && (s.time-lastHit>.2||s.time<lastHit)){
   metal.currentTime=0
   playSound(metal)
   lastHit=s.time
  }
  touch=s.contacts.ringContact
 }}
}

function searchLab(api){
 let worker
 $('search').onclick=()=>{
  if(worker){worker.terminate();worker=null;$('search').textContent='探索開始';$('progress').textContent+='（中断）';return}
  const config={...api.getSim().config}
  const size=+$('gridSize').value
  const grid=$('heatmap')
  grid.replaceChildren()
  grid.style.gridTemplateColumns='repeat('+size+',1fr)'
  for(let i=0;i<size*size;i++){
   const b=document.createElement('button')
   b.disabled=true;b.textContent='—'
   grid.append(b)
  }
  $('best').disabled=true
  $('progress').textContent='初期条件を固定して計算中…'
  $('search').textContent='中断'
  worker=new Worker(new URL('./search-worker.js',import.meta.url),{type:'module'})
  function stop(){worker.terminate();worker=null;$('search').textContent='探索開始'}
  worker.onerror=()=>{stop();$('progress').textContent='探索エラー。設定を確認してください。'}
  worker.onmessage=({data:d})=>{
   if(d.done){stop();$('progress').textContent+='（完了）';return}
   const run=r=>api.play({config,inputs:timingInputs(r.x,r.z,r.wait,config)})
   const label=r=>'右 '+r.x.toFixed(3)+' 秒　奥 '+r.z.toFixed(3)+' 秒　待ち '+r.wait.toFixed(3)+' 秒'
   const cell=grid.children[d.index]
   if(cell){
    const rate=d.wins/d.count
    cell.style.background=d.wins?'hsl(155 45% '+(86-48*rate)+'%)':'#e3e7e9'
    cell.style.color=rate>.5?'#fff':''
    cell.textContent=Math.round(100*d.wins/d.count)+'%'
    cell.title=label(d)
    cell.onclick=()=>run(d)
    cell.disabled=false
   }
   const best=d.best
   $('best').disabled=false
   $('best').textContent=best.wins?'推奨を再生':'最良の試行を再生'
   $('best').onclick=()=>run(best.success??best)
   if(best.success)$('best').textContent='成功入力を再生'
   $('progress').textContent=d.step+' / '+d.total+(best.wins?' 候補　推奨 ':' 候補　成功なし・最良の試行 ')+label(best)+'　成功 '+best.wins+' / '+best.count+' 回'+(best.success&&(best.x!==best.success.x||best.z!==best.success.z)?'　成功入力 '+label(best.success):'')
  }
  worker.postMessage({config,size,jitter:+$('jitter').value/1000,hook:+$('targetHook').value})
 }
}

export function setupLab(api){
 document.querySelector('.tele').insertAdjacentHTML('afterend',`
 <section class="lab">
 <div class="lab-head"><h2>試行の分析</h2><label class="check"><input id="autoReset" type="checkbox"> 失敗したら自動でリセット</label></div>
 <div class="tools">
 <div class="toolrow"><button id="prev">−1 コマ</button><button id="next">＋1 コマ</button><output id="cursor"></output>
 <button id="fork" disabled>ここから操作</button><label><input type="checkbox" id="trace"> 軌跡を表示</label></div>
 <input type="range" id="timeline" min="0" max="0" value="0" aria-label="試行の巻き戻し">
 <p id="diagnosis"></p><div id="history"></div>
 </div>
 <details><summary>成功率マップとタイミング探索</summary><div class="tools">
 <div class="toolrow"><label>狙うフック <select id="targetHook"></select></label>
 <label>範囲 <select id="gridSize"><option value="3">3 × 3</option><option value="5">5 × 5</option><option value="7">7 × 7</option></select></label>
 <label>入力ずれ <select id="jitter"><option value="20">±20 ms</option><option value="40">±40 ms</option><option value="0">なし</option></select></label>
 <button id="search">探索開始</button><button id="best" disabled>推奨を再生</button></div>
 <p>右ほど横移動が長く、下ほど奥移動が長い設定です。各マスで開始時の台・リング角度を固定し、基準と各軸の入力ずれを試します。任意下降では振り子の周期を使って待ち時間を3通り比較します。マスを押すと基準入力を再生します。</p>
 <output id="progress"></output><div id="heatmap"></div></div></details>
 <details id="calibrate"><summary>実機動画と比較・パラメータ推定</summary></details>
 </section>`)
 const sounds=effects()
 const video=videoLab(api)
 searchLab(api)
 let tape=[],path=[],cursor=0,prior=[],pinned=null,nearest,hit,archived=false,dirty=true
 function begin(){
  path=[];cursor=0;hit=false;nearest=null;dirty=true
  $('diagnosis').textContent='1 コマは 1/180 秒です。巻き戻して下降前から操作をやり直せます。'
 }
 function sample(s,index){
  const p=s.ring.translation()
  if(index%4===0 && (s.phase!=='aim'||s.vel.lengthSq()||path.length)) {
   const prev=path.at(-1)
   if(!prev||Math.hypot(prev.x-p.x,prev.y-p.y,prev.z-p.z)>.001)path.push(p)
  }
  if(s.contacts.hookContact)hit=true
  if(!['down','settle'].includes(s.phase))return
  for(const h of s.getHookWorldPositions()){
   const dx=p.x-h.tip.x,dz=p.z-h.tip.z
   const dist=Math.hypot(dx,dz,p.y-h.tip.y)
   if(!nearest||dist<nearest.dist){
    const q=s.ring.rotation()
    const yaw=Math.atan2(2*(q.x*q.z+q.w*q.y),1-2*(q.x*q.x+q.y*q.y))
    nearest={dx,dz,dist,yaw:Math.round(Math.acos(Math.min(1,Math.abs(Math.cos(yaw-h.yaw))))*180/Math.PI)}
   }
  }
 }
 function diagnose(s){
  const n=nearest
  const cause=s.delivered?'搬送完了':s.phase==='won'?'獲得':s.overloaded?'過負荷':s.timedOut?'巻き上げ時間超過':s.hooked?'持ち上げ後に脱落':hit?'浅掛かり・接触後に離脱':!n?'未接触':Math.hypot(n.dx,n.dz)>s.r?'位置ずれ（'+(Math.abs(n.dx)>Math.abs(n.dz)?'左右':'奥行き')+'）':n.yaw>45?'開口に対する輪の向き':'下降量・揺れのタイミング'
  return '判定の目安　'+cause+'　最大上昇 '+mm(s.peak)+' mm'+(s.touchStopped?'　接地停止':'')+(n?'　先端最接近時の輪中心　右＋ '+mm(n.dx)+' mm ／ 手前＋ '+mm(n.dz)+' mm ／ 向きの差 '+n.yaw+'°':'')
 }
 function history(){
  $('history').replaceChildren()
  prior.forEach((r,i)=>{
   const row=document.createElement('div')
   row.className='toolrow'
   row.textContent=(i?i+' 回前':'直近')+'　'+r.text
   const button=(text,fn)=>{
    const b=document.createElement('button');b.textContent=text;b.onclick=fn;row.append(b)
   }
   button(pinned===r?'水色の軌跡を消す':'軌跡を比較',()=>{
    pinned=pinned===r?null:r
    $('trace').checked=true;dirty=true;history()
   })
   button('再生',()=>api.play(r))
   button('保存',()=>{
    const a=document.createElement('a')
    a.href=URL.createObjectURL(new Blob([JSON.stringify({config:r.config,inputs:r.inputs})],{type:'application/json'}))
    a.download='riglab-trial.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)
   })
   $('history').append(row)
  })
 }
 function seek(index){
  api.pause()
  begin()
  cursor=Math.min(tape.length,Math.max(0,index))
  api.seek(tape,cursor)
  if(finished(api.getSim()))$('diagnosis').textContent=diagnose(api.getSim())
 }
 $('timeline').onpointerdown=api.pause
 $('timeline').oninput=e=>{$('cursor').textContent=(+e.target.value*dt).toFixed(3)+' 秒'}
 $('timeline').onchange=e=>seek(+e.target.value)
 $('prev').onclick=()=>seek(cursor-1)
 $('next').onclick=()=>{api.pause();api.advance()}
 $('fork').onclick=()=>{
  tape=tape.slice(0,cursor)
  archived=false
  api.branch(tape.slice())
  $('diagnosis').textContent='操作を引き継ぎました。操作ボタンかキーを押すと再開します。待つ場合は ▶ を押してください。'
 }
 $('trace').onchange=()=>dirty=true
 $('autoReset').onchange=()=>{if(!$('autoReset').checked&&finished(api.getSim()))api.pause()}
 return {
  mute:sounds.mute,sample,
  begin(replay){
   begin();tape=replay?.slice()??[];archived=false
   const select=$('targetHook')
   select.replaceChildren(...api.getSim().hooks.map((_,i)=>new Option((i+1)+' 本目',i)))
  },
  tick(s,input){
   if(cursor===tape.length)tape.push(input)
   sample(s,++cursor)
   if(finished(s)){
    $('diagnosis').textContent=diagnose(s)
    dirty=true
    if(!archived){
     archived=true
     prior.unshift({config:{...s.config},inputs:tape.slice(0,cursor),path,text:(s.phase==='won'?'成功':'失敗')+'　上昇 '+mm(s.peak)+' mm　'+s.time.toFixed(2)+' 秒'})
     if(prior.length>5&&prior.pop()===pinned)pinned=null
     history()
    }
   }
  },
  frame(s,stop,rate){
   sounds.update(s,stop,rate)
   video.sync(s,stop,rate)
   const bar=$('timeline')
   if(!bar.matches(':active')){
    bar.max=tape.length;bar.value=cursor
    $('cursor').textContent=(cursor*dt).toFixed(3)+' 秒'
   }
   $('fork').disabled=!stop||s.phase!=='aim'||!!tape[cursor-1]?.[2]
   if(dirty||(!stop&&$('trace').checked&&cursor%8<4)){
    api.vp.traces($('trace').checked?path:null,$('trace').checked?pinned?.path:null)
    dirty=false
   }
  }
 }
}
