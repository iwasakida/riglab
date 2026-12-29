import {timingInputs} from './machine.js'
import {setupLab} from './lab.js'
import {setupStrategyGuide} from './strategy-guide.js'
import {loadAIPolicy, planAIPlay, buildAdaptationPlan} from './ai-player.js'
import './style.css'
import {presets} from './presets.js'
import {ready,Simulation,defaults,dt} from './physics.js'
import {viewport} from './render.js'

const $=id=>document.getElementById(id)
await ready
const vp=viewport($('scene'))

let owner=null
const initialPreset=presets.find(p=>p.id==='single')??presets[0]
let config={...initialPreset.config},sim,last=0,carry=0
let activeView=0
let speedScale=1
let paused=false,branchReady=false

// Input recording for deterministic replay
let recordedInputs=[]
let lastCompletedInputs=[]
let currentTrialConfig=null
let lastCompletedConfig=null
let replayInputs=null
let replayIndex=0
let aiPlanLabel=''
let autoResetTimer=null
let randomRingYaw=true
let pendingLift=false
let uiFrame=0

const gallery=$('gallery')
let selected=initialPreset.id

function openGallery(){
 releaseAll()
 gallery.showModal()
 if(!$('cards').children.length){
  for(const preset of presets){
   const model=new Simulation(preset.config)
   const button=document.createElement('button');button.type='button';button.className='presetCard';button.dataset.id=preset.id
   try{
    const img=new Image();img.src=vp.preview(model);img.alt='';button.append(img)
   }finally{model.dispose()}
   const title=document.createElement('strong');title.textContent=preset.name
   const c=preset.config
   const specs=document.createElement('dl')
   for(const [term,value] of [
    ['リング',`外径 ${c.diameter} mm、線径 ${c.thickness} mm`],
    ['フック',`${c.count}本、高さ ${c.hook} mm`],
    ['板',`${c.boardWidth} × ${c.boardDepth} mm`],
    ['チェーン',`${c.chain} mm、下降量 ${c.stroke} mm`]
   ]){
    const dt=document.createElement('dt');dt.textContent=term
    const dd=document.createElement('dd');dd.textContent=value
    specs.append(dt,dd)
   }
   button.append(title,specs)
   if(preset.motion){
    const motion=document.createElement('span');motion.className='motion';motion.textContent=preset.motion.replaceAll(' · ','、');button.append(motion)
   }
   const basis=document.createElement('span');basis.className='basis';basis.textContent='出典：'+(preset.sourceLabel??(preset.source?'店舗・攻略資料':'練習用の想定'))
   button.append(basis)
   button.onclick=()=>{selected=preset.id;config={...preset.config,cabinetId:config.cabinetId,cabinetVariation:config.cabinetVariation};describe(preset);gallery.close();reset()}
   $('cards').append(button)
  }
  vp.set(sim);camera(activeView)
 }
 for(const card of $('cards').children)card.setAttribute('aria-pressed',String(card.dataset.id===selected))
}

$('browse').onclick=openGallery
$('closeGallery').onclick=()=>gallery.close()
gallery.addEventListener('close',()=>{last=0})

function describe(p){
 $('currentPreset').textContent=p?.name??'カスタム'
 $('source').textContent=p?.sourceLabel??'参考資料'
 $('basis').textContent=p?.measurement?'実機動画で校正（寸法は推定）':p?.sourceLabel==='添付写真'?'写真を参考にした設定（寸法は推定）':p?.source?'実例を参考にした設定（寸法は推定）':p?'練習用の想定設定':'カスタム設定'
 $('description').textContent=(p?.measurement??'')+(p?.note??'現在のパラメータ値で試行します。')
 $('source').hidden=!p?.source
 $('demo').hidden=!p?.demo
 if(p?.source)$('source').href=p.source
}
$('demo').onclick=()=>{
 const p=presets.find(item=>item.id===selected)
 if(p?.demo)startLoadedReplay({presetId:p.id,config:p.config,inputs:timingInputs(...p.demo,p.config)})
}
describe(initialPreset)

function camera(index){
 activeView=index
 vp.view(index)
 document.querySelectorAll('[data-view]').forEach(b=>b.classList.toggle('active',+b.dataset.view===index))
}

function buildActionBar(){
 const bar=$('actionBar')
 const mode=config.controlMode??0
 $('controlModeSelect').value=String(mode)
 const key=(move,cap,label)=>`<button data-move="${move}"><span class="cap" aria-hidden="true">${cap}</span>${label}</button>`
 if(mode===0){
  bar.innerHTML=key('right','→','① 右へ')+key('back','↑','② 奥へ')+'<p class="hint"><kbd>→</kbd> <kbd>↑</kbd> キーでも操作できます</p>'
 }else if(mode===1){
  bar.innerHTML=key('right','→','① 右へ')+key('back','↑','② 奥へ')+key('drop','↓','③ 下降')+'<p class="hint"><kbd>→</kbd> <kbd>↑</kbd> <kbd>Space</kbd> キーでも操作できます</p>'
 }else{
  bar.innerHTML=key('left','←','左')+key('right','→','右')+key('back','↑','奥')+key('front','↓','手前')+key('drop','⤓','下降')+'<p class="hint"><kbd>矢印</kbd> または <kbd>WASD</kbd> と <kbd>Space</kbd> キーでも操作できます</p>'
 }
 for(const button of bar.querySelectorAll('[data-move]')){
  button.onpointerdown=e=>{
   if(e.button===0 && press(button.dataset.move,e.pointerId))button.setPointerCapture(e.pointerId)
  }
  button.onpointerup=button.onpointercancel=button.onlostpointercapture=e=>release(button.dataset.move,e.pointerId)
 }
}

function syncControlsFromConfig(displayCfg=config){
 for(const [key,value] of Object.entries(displayCfg)){
  const input=$(key)
  if(!input)continue
  input.value=value
  const out=$(key+'Val')
  if(out)out.textContent=value+(input.dataset.unit?' '+input.dataset.unit:'')
 }
 $('controlModeSelect').value=String(config.controlMode??0)
 if($('randomRingYaw'))$('randomRingYaw').checked=randomRingYaw
}

function reset(startReplay=false){
 if(autoResetTimer){clearTimeout(autoResetTimer);autoResetTimer=null}
 const replaySource=recordedInputs.length?recordedInputs:lastCompletedInputs
 let trialCfg
 if(startReplay && replaySource.length){
  trialCfg={...(recordedInputs.length?currentTrialConfig:lastCompletedConfig)??config}
  replayInputs=replaySource.slice()
  replayIndex=0
 }else{
  if(recordedInputs.length){
   lastCompletedInputs=recordedInputs.slice()
   lastCompletedConfig=currentTrialConfig?{...currentTrialConfig}:{...config}
  }
  replayInputs=null
  replayIndex=0
  aiPlanLabel=''
  recordedInputs=[]
  if(config.load)config.bars=1
  trialCfg={...config}
  if(randomRingYaw){
   trialCfg.ringYaw=Math.floor(Math.random()*36)*5
   trialCfg.ringSpin=Math.round((Math.random()*2-1)*12)
  }
 }
 currentTrialConfig=trialCfg
 activeKeys.clear()
 sim?.dispose()
 sim=new Simulation(trialCfg)
 lab.begin(replayInputs)
 strategyGuide?.update(sim,selected,Boolean(replayInputs))
 vp.set(sim)
 camera(activeView)
 owner=null
 pendingLift=false
 carry=0
 last=0
 paused=false
 branchReady=false
 dropRecorded=false
 trialCoached=false
 $('pauseBtn').textContent='⏸';$('pauseBtn').ariaLabel='一時停止'
 $('replay').disabled=recordedInputs.length===0 && lastCompletedInputs.length===0 && !replayInputs
 buildActionBar()
 syncControlsFromConfig(sim.config)
 const c=sim.effectiveConfig
 const summary=$('cabinetSummary')
 summary.replaceChildren()
 summary.hidden=!(c.cabinetId && c.cabinetVariation)
 if(!summary.hidden)for(const [term,value] of [
  ['横移動',Math.round(c.speed)+' mm/s'],['操作遅延',c.stopLag+' ms'],['下降',Math.round(c.dropSpeed)+' mm/s'],['巻き上げ',Math.round(c.liftSpeed)+' mm/s'],
  ['停止トルク',Math.round(c.stallTorque)+' mN·m'],['板の摩擦',c.friction.toFixed(2)],['金属の摩擦',c.metalFriction.toFixed(2)],['揺れの減衰',c.damping.toFixed(2)]
 ]){
  const dt=document.createElement('dt');dt.textContent=term
  const dd=document.createElement('dd');dd.textContent=value
  summary.append(dt,dd)
 }
 $('mass').disabled=!!c.plateDensity
 if(c.plateDensity)$('massVal').textContent=c.mass.toFixed(1)+' g（計算値）'
 $('ringMass').disabled=c.ringDensity>0
 if(c.ringDensity>0){
  $('ringMass').value=c.ringMass
  $('ringMassVal').textContent=c.ringMass.toFixed(1)+' g（計算値）'
 }
 $('wireDensity').disabled=!c.winchMode
 $('bars').disabled=!!sim.config.load
 $('bars').title=sim.config.load?'板下の景品が台座にぶつかるため横棒を使用します':''
}

function group(target,title,items,open=false){
 const box=document.createElement('details');box.className='group';box.open=open
 const head=document.createElement('summary');head.textContent=title
 const g=document.createElement('div');g.className='group-body'
 box.append(head,g);$(target).append(box)
 for(const item of items){
  if(item.type==='checkbox'){
   const field=document.createElement('label');field.className='check'
   const cb=document.createElement('input');cb.type='checkbox';cb.id=item.id;cb.checked=item.checked
   cb.onchange=()=>item.onchange(cb.checked)
   field.append(cb,' ',item.label);g.append(field)
   continue
  }
  if(item.type==='select'){
   const field=document.createElement('label');field.className='field'
   field.textContent=item.label
   const sel=document.createElement('select');sel.id=item.id
   for(const [val,text] of item.options){
    const opt=document.createElement('option');opt.value=val;opt.textContent=text;sel.append(opt)
   }
   sel.onchange=()=>{
    config[item.id]=+sel.value
    if(item.id==='plateDensity' && +sel.value)config.finish=+sel.value===1.18?1:+sel.value===.65?2:0
    if(item.id==='layout' && +sel.value>0){
     const counts={1:2,2:1,3:1,4:2,5:3,6:3}
     if(counts[+sel.value])config.count=counts[+sel.value]
    }
    selected='custom';describe();reset()
   }
   field.append(sel);g.append(field)
   continue
  }
  const [id,label,min,max,step,unit]=item
  const field=document.createElement('label');field.className='field'
  field.innerHTML=label+'<output id="'+id+'Val"></output><input id="'+id+'" type="range" min="'+min+'" max="'+max+'" step="'+step+'">'
  g.append(field)
  const input=$(id);input.dataset.unit=unit
  input.oninput=()=>$(id+'Val').textContent=input.value+(unit?' '+unit:'')
  input.onchange=()=>{
   config[id]=+input.value
   if(id==='count'||id==='edge')config.layout=0
   if(id==='ringYaw'||id==='ringSpin')randomRingYaw=false
   if(id!=='cabinetId' && id!=='cabinetVariation'){selected='custom';describe()}
   reset()
  }
 }
}

group('fields','リング',[
 {type:'select',id:'ringShape',label:'リング形状',options:[[0,'Oリング（丸型）'],[1,'Dリング（底面フラット）'],[2,'三角リング'],[3,'楕円リング（縦長）']]},
 ['diameter','外径',55,165,1,'mm'],
 ['thickness','線径',3,16,1,'mm'],
 ['ringYaw','初期角度',0,180,5,'°'],
 {type:'checkbox',id:'randomRingYaw',label:'毎回リングの向きを変える',checked:true,onchange:v=>{randomRingYaw=v;reset(false)}}
],true)
group('fields','フック',[
 ['count','フック数',1,3,1,'本'],
 ['hook','高さ',22,85,1,'mm'],
 ['hookOpening','開口幅の倍率',0.55,1.5,0.05,'×'],
 ['hookThickness','フック線径',3,12,0.2,'mm']
],true)
group('fields','景品板',[
 ['boardWidth','幅',90,320,1,'mm'],
 ['boardDepth','奥行き',70,250,1,'mm'],
 ['boardSlope','板の傾斜（＋＝手前下がり）',-20,20,1,'°']
],true)
group('fields','チェーン・昇降',[
 {type:'select',id:'winchMode',label:'昇降機構',options:[[1,'ワイヤー巻き取り（振り子長変化）'],[0,'伸縮パイプ（固定支点）']]},
 ['bottomWait','接地後の待機時間',0,5000,50,'ms'],
 ['dropSpeed','下降速度',80,300,5,'mm/s'],
 ['liftSpeed','巻き上げ速度（無負荷）',80,260,5,'mm/s'],
 ['chain','長さ',80,340,1,'mm'],
 ['wireDensity','ワイヤーの線密度',0,40,1,'g/m'],
 ['torsion','ねじり剛性（基準長155 mm）',0,2,.05,'mN·m/rad'],
 ['damping','揺れの減衰',.05,2,.01,'']
])

const choice=(id,label,options=[[0,'オフ'],[1,'オン']])=>({type:'select',id,label,options})
group('fields','実機の動作',[
 choice('contactStop','接触を検出して下降停止'),
 choice('transport','獲得前に左手前へ搬送'),
 choice('softSeat','上限手前で緩やかに減速'),
 choice('wallContact','側面・前後・天井・レールの衝突'),
 choice('plateDensity','景品板の材質と質量',[[0,'手入力'],[1.18,'アクリル'],[.65,'木材'],[2.7,'アルミ']]),
 ['plateThickness','板厚',3,25,1,'mm'],
 choice('supportMu','支持部の摩擦',[[0,'標準'],[.22,'金属'],[.42,'樹脂'],[.85,'ゴム']])
])
group('fields','筐体の個体差',[
 ['cabinetId','筐体番号（0＝基準）',0,999,1,''],
 ['cabinetVariation','ばらつきの幅（±）',0,20,1,'%']
])
const cabinetGroup=$('cabinetId').closest('.group-body')
const cabinetSummary=document.createElement('dl')
cabinetSummary.id='cabinetSummary'
const changeCabinet=document.createElement('button')
changeCabinet.textContent='別の筐体を試す'
changeCabinet.onclick=()=>{
 config.cabinetId=(config.cabinetId+Math.floor(Math.random()*998))%999+1
 if(!config.cabinetVariation)config.cabinetVariation=defaults.cabinetVariation
 reset()
}
cabinetGroup.append(cabinetSummary,changeCabinet)
group('extra','軸別の駆動と停止',[
 ['speedZ','奥の速度（0＝横と同じ）',0,340,5,'mm/s'],
 ['accelZ','奥の加速度（0＝横と同じ）',0,1000,10,'mm/s²'],
 ['brakeZ','奥のブレーキ（0＝横と同じ）',0,1400,10,'mm/s²'],
 ['axisWait','横から奥への待ち時間',0,800,5,'ms'],
 ['dropWait','下降前の待ち時間',0,1500,5,'ms'],
 ['releaseLag','離してから制動まで',0,250,5,'ms'],
 ['ripple','モーターの速度変動',0,8,.1,'%'],
 ['liftRamp','巻き上げ上端の減速率',0,65,1,'%'],
 ['shock','巻き始め・上端の衝撃',0,3,.1,'×']
])
group('extra','取り付けと抵抗',[
 ['play','リング接続部の遊び',0,2,.05,'mm'],
 ['swivelDrag','回転抵抗',0,2,.01,'mN·m·s/rad'],
 ['mountPlay','フック根元のがたつき',0,4,.1,'°'],
 ['mountTilt','取り付けの傾き誤差',0,8,.1,'±°'],
 ['airDrag','姿勢による空気抵抗係数',0,2,.05,''],
 ['ringSpin','初期回転速度',-360,360,1,'°/s']
])
group('extra','吊り具と景品',[
 {type:'select',id:'ringDensity',label:'リング材質・質量の計算',options:[[0,'質量を手入力'],[7.85,'鋼（中実）'],[8.5,'黄銅（中実）'],[2.7,'アルミ（中実）'],[1.18,'アクリル（中実）']]},
 ['ringMass','リング質量',5,750,1,'g'],
 {type:'select',id:'linkDetail',label:'鎖の当たり判定',options:[[1,'輪の内側・ボール間の軸も計算'],[0,'簡易形状（高速）']]},
 {type:'select',id:'beadChain',label:'チェーンの種類',options:[[0,'金属リンクチェーン'],[1,'ボールチェーン（揺れやすい）']]},
 ['connector','連結環の中心径（0＝直結）',0,40,1,'mm'],
 {type:'select',id:'finish',label:'板の外観',options:[[0,'金属プレート'],[1,'透明アクリル'],[2,'木目調']]},
 ['load','板下の景品質量（横棒専用）',0,300,5,'g'],
 ['loadLength','支点から景品中心まで',45,120,2.5,'mm'],
 ['loadOffsetX','景品の吊り位置 X',-60,60,5,'mm']
])
group('extra','フック形状・配置',[
 {type:'select',id:'layout',label:'フック配置プリセット',options:[[0,'標準（パラメータ配置）'],[1,'左手前・右奥（2本）'],[2,'左手前角（1本）'],[3,'右奥端（1本）'],[4,'前後縦列（2本）'],[5,'ずれた三角（3本）'],[6,'端寄せL字（3本）']]},
 {type:'select',id:'bars',label:'台の支持構造',options:[[1,'横棒2本（下が空洞）'],[0,'中央台座']]},
 {type:'select',id:'hookModulus',label:'フックの曲げ弾性',options:[[200,'鋼（200 GPa）'],[100,'黄銅（100 GPa）'],[0,'曲がらない剛体']]},
 ['hookTip','フック先端の高さ比（傾ける前）',0.2,0.7,0.02,''],
 ['hookReturn','フック先端の内向き返し',0,0.65,0.05,''],
 ['hookTilt','フックの前傾・後傾',-30,30,2,'°'],
 ['angle','口の向き',0,360,5,'°'],
 ['spread','左右の開き角',0,90,5,'°'],
 {type:'select',id:'edge',label:'前後位置（標準配置時）',options:[[0,'中央寄り'],[1,'手前端寄せ']]}
])
group('extra','クレーン駆動・摩擦',[
 ['speed','水平移動速度',70,340,5,'mm/s'],
 ['accel','起動加速度',150,1000,10,'mm/s²'],
 ['brakeAccel','停止ブレーキ加速度',150,1400,10,'mm/s²'],
 ['stopLag','操作タイムラグ',0,150,5,'ms'],
 ['stallTorque','ドラムの停止トルク',10,400,5,'mN·m'],
 ['drumRadius','巻き取り半径',5,20,1,'mm'],
 ['stroke','下降量',150,370,1,'mm'],
 ['mass','板の質量',150,650,5,'g'],
 ['kineticRatio','動摩擦係数 ÷ 静止摩擦係数',.3,1,.01,''],
 ['friction','板の静止摩擦係数',.1,1,.05,''],
 ['metalFriction','金属の静止摩擦係数',.08,.6,.02,'']
])

$('reset').onclick=()=>reset(false)
$('replay').onclick=()=>reset(true)
function requestLiftNow(){
 if(gallery.open || replayInputs || sim?.phase!=='settle')return false
 if(paused)$('pauseBtn').click()
 pendingLift=true
 return true
}
$('liftNow').onclick=requestLiftNow
let aiWorker=null
let aiReqId=0
let lastAIMissSig=null

// Preload policy JSON quietly in the background (deduplicated promise)
setTimeout(()=>{loadAIPolicy('./ai-policy.json').catch(()=>{})},400)

function evalOneInWorker(worker,id,jobId,config,hook,effConfig,cand,timeoutMs=3500){
 return new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>{cleanup();reject(new Error('worker timeout'))},timeoutMs)
  const onMsg=e=>{
   if(e.data.id!==id || e.data.jobId!==jobId)return
   cleanup()
   if(e.data.type==='error')reject(new Error(e.data.error))
   else resolve(e.data.result)
  }
  const onErr=err=>{cleanup();reject(new Error(err?.message||'worker error'))}
  const cleanup=()=>{clearTimeout(timer);worker.removeEventListener('message',onMsg);worker.removeEventListener('error',onErr)}
  worker.addEventListener('message',onMsg)
  worker.addEventListener('error',onErr)
  worker.postMessage({id,jobId,config,hook,effConfig,cand})
 })
}

async function runFastAdapt(policy,trialCfg,onProgress){
 if(!aiWorker)aiWorker=new Worker(new URL('./ai-worker.js',import.meta.url),{type:'module'})
 const id=++aiReqId
 const {hook,effConfig,candidates}=buildAdaptationPlan(policy,trialCfg)
 const limit=Math.min(14,candidates.length)
 let best=null
 for(let i=0;i<limit;i++){
  onProgress?.(i+1,limit)
  const res=await evalOneInWorker(aiWorker,id,i+1,trialCfg,hook,effConfig,candidates[i])
  if(!best || res.score>best.score)best=res
  if(res.won)return {...res,adapted:true,trials:i+1}
 }
 return best?{...best,adapted:true,trials:limit}:null
}

$('aiPlay').onclick=async()=>{
 const btn=$('aiPlay')
 btn.disabled=true
 const prevText=btn.textContent
 btn.textContent='AI読込中…'
 try{
  if(sim.phase!=='aim' || replayInputs)reset(false)
  const policy=await loadAIPolicy('./ai-policy.json')
  const snapshotCfg={...sim.config}
  const sig=JSON.stringify([snapshotCfg.diameter,snapshotCfg.thickness,snapshotCfg.hook,snapshotCfg.angle,snapshotCfg.stroke,snapshotCfg.winchMode,snapshotCfg.boardSlope,snapshotCfg.ringShape,snapshotCfg.ringYaw])
  let plan
  if(lastAIMissSig===sig){
   // If the previous zero-shot AI attempt on this exact setup missed, run fast bounded adaptation
   try{
    plan=await runFastAdapt(policy,snapshotCfg,(done,total)=>{
     btn.textContent=`自動補正中（${done}/${total}）`
    })
   }catch{
    plan=null
   }
  }
  if(!plan){
   // Instant (<1ms) zero-shot neural network prediction — crane starts moving immediately!
   plan={...planAIPlay(policy,sim),adapted:false,trials:1}
  }
  const sx=plan.offsetMm.x>=0?'+'+plan.offsetMm.x:String(plan.offsetMm.x)
  const sz=plan.offsetMm.z>=0?'+'+plan.offsetMm.z:String(plan.offsetMm.z)
  const tag=plan.adapted?(plan.won?`自動補正 ${plan.trials}試行で発見`:'自動補正済'):'AI一発推論'
  aiPlanLabel=`AI：${tag}（狙い X ${sx} mm、Z ${sz} mm、待機 ${plan.timing.waitSec} 秒）`
  lastAIMissSig=plan.adapted?null:sig
  recordedInputs=plan.inputs
  currentTrialConfig=snapshotCfg
  reset(true)
 }catch(err){
  alert('AI推論の開始に失敗しました: '+(err?.message??err))
 }finally{
  btn.textContent=prevText
  btn.disabled=false
 }
}
function startLoadedReplay(payload){
 if(payload.presetId){
  const p=presets.find(x=>x.id===payload.presetId)
  if(p){selected=p.id;config={...p.config};describe(p)}
 }
 const trialCfg={...defaults,...config}
 if(payload.config){
  for(const k of Object.keys(defaults)){
   if(typeof payload.config[k]==='number' && Number.isFinite(payload.config[k]))trialCfg[k]=payload.config[k]
  }
 }
 recordedInputs=payload.inputs
 currentTrialConfig=trialCfg
 reset(true)
}
$('loadReplay').onclick=()=>{$('loadReplay').closest('details').open=false;$('replayFile').click()}
$('replayFile').onchange=async e=>{
 const file=e.target.files?.[0]
 e.target.value=''
 if(!file)return
 try{
  const parsed=JSON.parse(await file.text())
  if(Array.isArray(parsed.inputs) && parsed.inputs.length){
   startLoadedReplay(parsed)
  }else if(parsed.bestTiming){
   const {rightSec=0,backSec=0,waitSec=0}=parsed.bestTiming
   const seq=timingInputs(rightSec,backSec,waitSec,{...(presets.find(p=>p.id===parsed.presetId)?.config??config),...parsed.config})
   startLoadedReplay({...parsed,inputs:seq})
  }else{
   alert('リプレイ形式（inputs または bestTiming）が見つかりませんでした。')
  }
 }catch{
  alert('リプレイJSONの読み込みに失敗しました。')
 }
}
$('playTiming').onclick=()=>{
 $('playTiming').closest('details').open=false
 const raw=prompt('探索で見つけたタイミングJSON（例: {"rightSec":1.65,"backSec":0.82,"waitSec":0}）または「右秒,奥秒,待機秒」を入力:')
 if(!raw)return
 let r=0,b=0,w=0
 try{
  if(raw.trim().startsWith('{')){
   const p=JSON.parse(raw)
   r=Number(p.rightSec??0);b=Number(p.backSec??0);w=Number(p.waitSec??0)
  }else{
   const parts=raw.split(/[,\s]+/).map(Number)
   r=parts[0]??0;b=parts[1]??0;w=parts[2]??0
  }
  if(![r,b,w].every(v=>Number.isFinite(v)&&v>=0&&v<=120))throw new Error('invalid')
 }catch{
  alert('入力形式が正しくありません。')
  return
 }
 recordedInputs=timingInputs(r,b,w,sim.config)
 currentTrialConfig={...sim.config}
 reset(true)
}
$('controlModeSelect').onchange=e=>{
 config.controlMode=+e.target.value
 reset(false)
}
$('guideToggle').onchange=e=>vp.setGuide(e.target.checked)
$('pauseBtn').onclick=()=>{
 branchReady=false
 paused=!paused
 $('pauseBtn').textContent=paused?'▶':'⏸'
 $('pauseBtn').ariaLabel=paused?'再開':'一時停止'
 last=0
}
document.querySelectorAll('[data-speed]').forEach(b=>b.onclick=()=>{
 speedScale=+b.dataset.speed
 document.querySelectorAll('[data-speed]').forEach(x=>x.classList.toggle('active',x===b))
})
document.querySelectorAll('[data-view]').forEach(b=>b.onclick=()=>camera(+b.dataset.view))

$('exportCfg').onclick=async()=>{
 const json=JSON.stringify(config,null,2)
 try{
  await navigator.clipboard.writeText(json)
  $('exportCfg').textContent='コピーしました'
  setTimeout(()=>$('exportCfg').textContent='設定をコピー',1400)
 }catch{
  prompt('現在の設定JSON:',json)
 }
}
$('importCfg').onclick=()=>{
 const raw=prompt('設定JSONを貼り付けてください:')
 if(!raw)return
 try{
  const parsed=JSON.parse(raw)
  const next={...defaults}
  for(const k of Object.keys(defaults)){
   if(typeof parsed[k]==='number' && Number.isFinite(parsed[k]))next[k]=parsed[k]
  }
  config=next;selected='custom';describe();reset(false)
 }catch{
  alert('JSONの解析に失敗しました。')
 }
}

const activeKeys=new Map()
function press(button,source){
 if(gallery.open || replayInputs)return false
 const mode=config.controlMode??0
 if(mode!==2 && owner!==null)return false
 if(!sim.pressButton(button))return false
 if(paused&&branchReady)$('pauseBtn').click()
 if(mode===2)activeKeys.set(source,button)
 else owner=source
 return true
}
function release(button,source){
 const mode=config.controlMode??0
 if(mode===2){
  const mapped=activeKeys.get(source)??button
  activeKeys.delete(source)
  if(mapped)sim.releaseButton(mapped)
  return
 }
 if(owner===null || source!==owner)return
 sim.releaseButton(sim.heldButton)
 owner=null
}
function releaseAll(){
 activeKeys.clear()
 if(sim){
  sim.heldDirs?.clear()
  if(sim.heldButton)sim.releaseButton(sim.heldButton)
 }
 owner=null
}

const shortcuts23={ArrowRight:'right',Digit1:'right',ArrowUp:'back',Digit2:'back',Space:'drop',Digit3:'drop',ArrowDown:'drop'}
const shortcutsFree={ArrowLeft:'left',KeyA:'left',ArrowRight:'right',KeyD:'right',ArrowUp:'back',KeyW:'back',ArrowDown:'front',KeyS:'front',Space:'drop'}

onkeydown=e=>{
 if(gallery.open || ['INPUT','SELECT','SUMMARY','TEXTAREA'].includes(e.target.tagName) || (e.code==='Space'&&e.target.closest('.lab')))return
 if(e.code==='Space' && sim?.phase==='settle' && !replayInputs){
  e.preventDefault()
  if(!e.repeat)requestLiftNow()
  return
 }
 const mode=config.controlMode??0
 const map=mode===2?shortcutsFree:shortcuts23
 const button=map[e.code]
 if(!button)return
 e.preventDefault()
 if(!e.repeat)press(button,e.code)
}
onkeyup=e=>{
 const mode=config.controlMode??0
 const map=mode===2?shortcutsFree:shortcuts23
 const button=map[e.code]
 if(button)release(button,e.code)
}
onblur=releaseAll
document.addEventListener('visibilitychange',()=>{if(document.hidden)releaseAll()})

const phases={preDrop:'下降前の待機中',carry:'左手前へ搬送中',aim:'位置を調整してください',down:'リング下降中',settle:'接地待機中',up:'巻き上げ中',hold:'保持を確認中',won:'獲得成功！',miss:'獲得失敗'}
const metrics=['台車位置 X / Z','チェーンの傾き','景品台の上昇量','板の傾き','フック最接近','試行時間','巻き上げ負荷','巻き上げ速度','チェーンのねじれ','吊り景品の傾き','ワイヤー長','ワイヤーのたるみ','リング質量','フック最大変位','板・フックの滑り','ワイヤー質量','ワイヤーとフック','巻き上げ余力']
const keyMetrics=[5,2,3,4,1,6]
const metricCell=i=>'<div>'+metrics[i]+'<strong id="metric'+i+'"></strong></div>'
$('metrics').innerHTML=keyMetrics.map(metricCell).join('')
$('metricsMore').innerHTML=metrics.map((_,i)=>i).filter(i=>!keyMetrics.includes(i)).map(metricCell).join('')

const defaultLens={...vp.angles}
for(const [key,label,min,max,unit='°'] of [
 ['eyeHeight','目線の高さ（床から）',100,200,' cm'],
 ['eyeX','立ち位置（左 − ／ 右 ＋）',-50,50,' cm'],
 ['eyeDistance','ガラスからの距離',20,120,' cm'],
 ['reflection','ガラスの映り込み',0,30,' %'],
 ['pitch','見下ろす角度',5,60],
 ['yaw','左右の角度',-35,35],
 ['fov','視野角',32,55]
]){
 const field=document.createElement('label');field.className='field'
 field.innerHTML=label+'<output></output><input type="range" min="'+min+'" max="'+max+'">'
 const input=field.querySelector('input'),out=field.querySelector('output')
 input.id='lens-'+key
 let stored
 try{stored=localStorage.getItem('riglab-eye-lens-'+key)}catch{}
 if(stored!==null && Number(stored)>=min && Number(stored)<=max)vp.angles[key]=Number(stored)
 input.value=vp.angles[key];out.textContent=input.value+unit
 input.oninput=()=>{vp.angles[key]=+input.value;out.textContent=input.value+unit;camera(0);try{localStorage.setItem('riglab-eye-lens-'+key,input.value)}catch{}}
 field.append(input);$('lens').append(field)
}
$('restoreLens').onclick=()=>{for(const [key,val] of Object.entries(defaultLens)){const input=$('lens-'+key);input.value=val;input.oninput()}}

const lab=setupLab({
 vp,getSim:()=>sim,
 play:startLoadedReplay,
 apply:patch=>{
  config={...sim.config,...patch}
  randomRingYaw=false
  selected='custom';describe();reset()
 },
 pause(){
  if(!paused)$('pauseBtn').click()
  clearTimeout(autoResetTimer);autoResetTimer=null
 },
 seek(inputs,index){
  releaseAll()
  sim.dispose()
  sim=new Simulation(currentTrialConfig)
  for(let i=0;i<index;i++){
   sim.step(...inputs[i])
   lab.sample(sim,i+1)
  }
  replayInputs=inputs.slice()
  replayIndex=index
  vp.set(sim);camera(activeView)
  carry=last=0
 },
 advance:stepOnce,
 branch(inputs){
  branchReady=true
  config={...sim.config}
  randomRingYaw=false
  selected='custom';describe()
  recordedInputs=inputs
  replayInputs=null
  const x=inputs.findLastIndex(a=>a[0])
  const z=inputs.findLastIndex(a=>a[1])
  if(config.controlMode!==2){
   if(z>=0)sim.nextButton=z===inputs.length-1?'back':config.controlMode===1?'drop_wait':'drop'
   else sim.nextButton=x>=0&&x<inputs.length-1?'back':'right'
   if(x>=0 && sim.nextButton==='back')sim.panelWait=Math.max(0,Math.round(config.axisWait/1000/dt)-(inputs.length-x-1))
  }
  buildActionBar();syncControlsFromConfig(config)
  $('phase').textContent='操作を再開できます'
 }
})
const strategyGuide=setupStrategyGuide({
 selectPreset(id){
  const p=presets.find(item=>item.id===id)
  if(!p)return
  selected=p.id
  config={...p.config,cabinetId:config.cabinetId,cabinetVariation:config.cabinetVariation}
  describe(p)
  reset(false)
 },
 runAI(){$('aiPlay').click()},
 setTargetVisible(visible,plan){
  if(!visible || !plan){vp.setTarget(null);return}
  vp.setTarget({x:plan.hook.apex.x+plan.offsetMm.x/100,z:plan.hook.apex.z+plan.offsetMm.z/100})
 }
})

// Mobile tab switching (keeps 3D stage sticky at top while switching Setup / AI Guide / Manual Play)
const layoutEl=document.querySelector('.layout')
function setMobileTab(tab){
 if(!layoutEl)return
 layoutEl.dataset.mobileTab=tab
 document.querySelectorAll('.mobile-tabs [role="tab"]').forEach(b=>b.setAttribute('aria-selected',String(b.dataset.tab===tab)))
 if(window.innerWidth<=960)window.scrollTo({top:0,behavior:'instant'})
}
document.querySelectorAll('.mobile-tabs [role="tab"]').forEach(b=>{
 b.onclick=()=>setMobileTab(b.dataset.tab)
})
const mobileRunAI=$('mobileRunAI')
if(mobileRunAI)mobileRunAI.onclick=()=>$('aiPlay').click()
const mobileAimLink=$('mobileAimLink')
if(mobileAimLink)mobileAimLink.onclick=()=>setMobileTab('guide')
let dropRecorded=false
let trialCoached=false
reset()

function stepOnce(){
 if(['won','miss'].includes(sim.phase))return
 let input
 if(replayInputs){
  input=replayInputs[replayIndex++]??[0,0,false]
 }else{
  const free=config.controlMode===2
  const x=free?Number(sim.heldDirs.has('right'))-Number(sim.heldDirs.has('left')):Number(sim.heldButton==='right')
  const z=free?Number(sim.heldDirs.has('front'))-Number(sim.heldDirs.has('back')):-Number(sim.heldButton==='back')
  const lift=pendingLift && sim.phase==='settle'
  pendingLift=false
  input=lift?[x,z,sim.nextButton==='drop',true]:[x,z,sim.nextButton==='drop']
  recordedInputs.push(input)
  if(recordedInputs.length===1)$('replay').disabled=false
 }
 const prevPhase=sim.phase
 sim.step(...input)
 if(!replayInputs && prevPhase==='aim' && sim.phase==='down' && !dropRecorded){
  dropRecorded=true
  strategyGuide.recordDrop(sim)
 }
 if(!trialCoached && (sim.phase==='won'||sim.phase==='miss')){
  trialCoached=true
  strategyGuide.finishTrial(sim,Boolean(replayInputs))
 }
 lab.tick(sim,input)
}

function frame(t){
 if(gallery.open){lab.mute();requestAnimationFrame(frame);return}
 if(!paused){
  const lowY=Math.max(.08,sim.home-sim.effectiveConfig.stroke/100)
  const liftBoost=speedScale>=1 && ((sim.phase==='up' && (sim.engaged || sim.hooked || sim.pos.y>lowY+.5)) || sim.phase==='hold' || sim.phase==='carry') ? 2.8 : 1
  carry+=last?Math.min((t-last)/1000,.08)*speedScale*liftBoost:0
  last=t
  while(carry>=dt){
   if(carry<2*dt)vp.snapshot()
   stepOnce()
   carry-=dt
  }
 }else{
  last=t
 }
 const done=sim.phase==='won'||sim.phase==='miss'
 $('result').dataset.kind=sim.phase
 if(sim.phase==='won'){
  $('result').textContent=sim.delivered?'獲得成功！（搬送完了）':sim.winReason==='drop'?'獲得成功！（落下獲得）':'獲得成功！（持ち上げ獲得）'
 }else if(sim.phase==='miss'){
  $('result').textContent=sim.overloaded?'巻き上げ停止（過負荷）':sim.timedOut?'巻き上げ時間超過':replayInputs||!$('autoReset').checked?'獲得失敗':'獲得失敗（自動でリセットします）'
  if($('autoReset').checked && !paused && !replayInputs && !autoResetTimer){
   autoResetTimer=setTimeout(()=>{autoResetTimer=null;reset(false)},900)
  }
 }else{
  $('result').textContent=''
 }
 const mode=sim.config.controlMode??0
 for(const button of document.querySelectorAll('[data-move]')){
  const mv=button.dataset.move
  if(replayInputs){
   button.disabled=true
   button.setAttribute('aria-pressed','false')
  }else if(mode===2){
   button.disabled=sim.phase!=='aim'
   button.setAttribute('aria-pressed',String(sim.heldDirs.has(mv)))
  }else{
   const enabled=!(mv==='back' && sim.panelWait>0) && sim.phase==='aim' && (mv===sim.nextButton || (mv==='drop' && sim.nextButton==='drop_wait'))
   button.disabled=!enabled
   button.setAttribute('aria-pressed',String(mv===sim.heldButton))
  }
 }
 $('liftNow').hidden=sim.phase!=='settle' || !!replayInputs
 if(replayInputs && !done){
  $('phase').textContent=(aiPlanLabel?aiPlanLabel+'　':'リプレイ再生中　')+phases[sim.phase]
 }else if(sim.phase==='aim'){
  if(mode===2)$('phase').textContent='位置と揺れを調整して下降してください'
  else if(sim.nextButton==='right')$('phase').textContent='①を長押しして右へ移動。離すと横位置が決まります'
  else if(sim.panelWait>0)$('phase').textContent='奥送りまで '+Math.ceil(sim.panelWait*dt*1000)+' ms'
  else if(sim.nextButton==='back')$('phase').textContent=mode===1?'②を長押しして奥へ移動。離すと下降を待ちます':'②を長押しして奥へ移動。離すと下降します'
  else if(sim.nextButton==='drop_wait')$('phase').textContent='揺れを見て③を押してください'
 }else if(sim.phase==='settle'){
  const rem=Math.max(0,sim.effectiveConfig.bottomWait/1000-sim.timer)
  $('phase').textContent=`接地待機中（あと ${rem.toFixed(1)} 秒）`
 }else{
  $('phase').textContent=sim.phase==='up' && sim.wireLoose?'ワイヤーのたるみを回収中':phases[sim.phase]
 }
 if((uiFrame++ & 3)===0 || done){
  const tel=sim.getTelemetry()
  const values=[
   Math.round(100*tel.pos.x)+' / '+Math.round(100*tel.pos.z)+' mm',
   tel.swingAngle.toFixed(1)+'°',
   (tel.lift*100).toFixed(1)+' mm',
   tel.boardTilt.toFixed(1)+'°',
   (tel.minHookDist*100).toFixed(1)+' mm',
   tel.time.toFixed(1)+' s',
   sim.phase==='up'||sim.phase==='hold'||sim.overloaded?tel.loadTorque.toFixed(1)+' mN·m':'—',
   Math.round(Math.max(0,tel.vel.y)*100)+' mm/s',
   tel.twistAngle.toFixed(1)+'°',
   tel.prizeAngle==null?'—':tel.prizeAngle.toFixed(1)+'°',
   sim.winchMode?(tel.cableLen*100).toFixed(1)+' mm':'—',
   sim.winchMode?(tel.cableSlack*100).toFixed(1)+' mm':'—',
   tel.ringMass.toFixed(1)+' g',
   (tel.hookFlex*100).toFixed(3)+' mm',
   tel.sliding?'滑りあり':'なし',
   sim.winchMode?(tel.wireMass*1000).toFixed(2)+' g':'—',
   sim.winchMode?(tel.wireContact?'接触中':'非接触'):'—',
   sim.phase==='up'||sim.phase==='hold'||sim.overloaded?(sim.effectiveConfig.stallTorque-tel.loadTorque).toFixed(1)+' mN·m':'—'
  ]
  values.forEach((v,i)=>$('metric'+i).textContent=v)
 }
 vp.draw(paused?1:carry/dt)
 lab.frame(sim,paused||done,speedScale)
 requestAnimationFrame(frame)
}
requestAnimationFrame(frame)
