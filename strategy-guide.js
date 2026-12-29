import './strategy.css'
import {loadAIPolicy, planAIPlay} from './ai-player.js'

const PATTERN_LAWS = [
 {id:'long', name:'長いチェーン・大揺れ', wr:100, aim:'右 +4 mm / 奥 -40 mm', wait:'0.64 秒', tip:'即下降せず約0.6秒待って揺れの折り返しに合わせる'},
 {id:'produce-offset', name:'野菜・日用品・偏重心', wr:100, aim:'左右 0 mm / 奥 -22 mm', wait:'0.24 秒', tip:'奥 -22 mm固定。正面は左 -5 mm、横向きは右 +3 mm'},
 {id:'laggy-cabinet', name:'85 ms 操作遅延クセ台', wr:100, aim:'左 -4 mm / 奥 -43 mm', wait:'0.31 秒', tip:'遅延距離＋ブレーキ慣性を見込んで奥へ大きく早離し'},
 {id:'single', name:'標準1本フック・手前向き', wr:92, aim:'右 +15 mm / 奥 -10 mm', wait:'0.28 秒', tip:'正面は右 +27 mm、横向きは右 +7 mmへ左右20 mm補正'},
 {id:'reverse', name:'逆向き1本フック', wr:92, aim:'右 +18 mm / 奥 -18 mm', wait:'0.51 秒', tip:'手前向きより奥へ8 mm寄せ、正面時は右 +30 mm'},
 {id:'narrow', name:'超小型・狭い開口フック', wr:92, aim:'左右 0 mm / 奥 -14 mm', wait:'0.36 秒', tip:'左右ズレ許容±3 mm以内。横向き時は奥 -22 mmへ深く寄せる'},
 {id:'triple', name:'3本フック・端寄せ斜め', wr:83, aim:'右 +13 mm / 奥 -15 mm', wait:'0.36 秒', tip:'中央フック狙いが最安定。リング角度による差が小さい'},
 {id:'triangle-ring', name:'三角リング・横向きフック', wr:83, aim:'左 -2 mm / 奥 -11 mm', wait:'0.91 秒', tip:'約0.9秒待って揺れを鎮めてから左右±2 mmで落とす'},
 {id:'tilted-triple', name:'前傾3本・8°傾斜台', wr:58, aim:'右 +27 mm / 奥 -30 mm', wait:'0.30 秒', tip:'坂の上側（奥 -30 mm）に先置きして前傾フックへ滑らせる'},
 {id:'oval-narrow', name:'楕円リング・狭口フック', wr:42, aim:'左 -6 mm / 奥 -22 mm', wait:'0.28 秒', tip:'リングが横向き（60°〜120°）のときが狙い目'},
 {id:'d-ring-slope', name:'Dリング・12°強傾斜台', wr:8, aim:'左 -11 mm / 奥 -39 mm', wait:'0.89 秒', tip:'12°急傾斜。奥へ大きく先置き＋約0.9秒待機で滑り込み'},
 {id:'thick', name:'大径・太14 mm・重板', wr:0, aim:'右 +39 mm / 奥 -11 mm', wait:'0.40 秒', tip:'475 g重板。掛けた後のトルク限界と傾き脱落に注意'}
]

const UNIVERSAL_LAWS = [
 {title:'リングの正面（0°）と横向き（90°）で左右の狙いを約 15〜20 mm 切り替える', body:'標準フックや逆フックでは、リング面が正面を向いているときと横を向いているときで最適な横位置が変わります。リング角度を見て左右を微補正するのが高勝率の決め手です。'},
 {title:'フックの真上ではなく「慣性＋開口側」へズラす', body:'右移動→奥移動の2ボタン操作では、停止ブレーキ後にリングが右奥方向へ振り子慣性を持ちます。真上ではなく奥 -10〜-20 mm、右 +10〜+20 mm 寄せるのが基本です。'},
 {title:'長いチェーン・三角リングは「下降前の待機」が鍵', body:'265 mmの長チェーン台では約 0.64 秒待って揺れの折り返しに合わせ、三角リングでは約 0.91 秒待って揺れを鎮めてから落とすと勝率が 83〜100% に跳ね上がります。'},
 {title:'操作タイムラグがある台は「奥へ早離し」で先読みする', body:'85 ms の停止遅延がある台では、遅延距離と強いブレーキ揺れを合わせて通常台より奥へ約 -40 mm 早めにボタンを離すと安定します。'},
 {title:'傾斜板・前傾フックは「坂の上側に先置き」して滑らせる', body:'手前下がりの傾斜台では、フックの真上ではなく坂の上側（奥 -30〜-40 mm）に落として重力でフックの懐へ滑り込ませます。'}
]

function fmtX(mm){return mm>0?`右 +${mm} mm`:mm<0?`左 ${mm} mm`:'中央 0 mm'}
function fmtZ(mm){return mm>0?`手前 +${mm} mm`:mm<0?`奥 ${mm} mm`:'中央 0 mm'}

function buildReasons(sim, plan, presetId){
 const c = sim.effectiveConfig ?? sim.config
 const reasons = []
 const yaw = ((c.ringYaw ?? 0) % 180 + 180) % 180
 const isSide = yaw >= 55 && yaw <= 125

 // 1) Known preset rule or general opening/inertia rule
 const known = PATTERN_LAWS.find(p => p.id === presetId)
 if (known) {
  reasons.push(`このパターンの要点：${known.tip}。`)
 }
 // 2) Ring orientation insight
 reasons.push(
  isSide
   ? `現在のリング角度は ${Math.round(yaw)}°（横向き寄り）です。正面時より左右のズレを控えめにして奥行きを合わせます。`
   : `現在のリング角度は ${Math.round(yaw)}°（正面寄り）です。輪の縁をフックの口へ導くため、横方向へ少しオフセットします。`
 )
 // 3) Specific physical features active on this machine
 if ((c.boardSlope ?? 0) >= 5) {
  reasons.push(`板が手前に ${c.boardSlope}° 傾いています。フックの真上ではなく坂の上側（奥側）へ落として滑らせるのが有効です。`)
 }
 if ((c.stopLag ?? 0) >= 30) {
  const lagDist = Math.round((c.speed ?? 165) * (c.stopLag / 1000))
  reasons.push(`操作タイムラグ（${c.stopLag} ms）により離してから約 ${lagDist} mm 進みます。早めにボタンを離して先読みします。`)
 }
 if ((c.chain ?? 155) >= 210) {
  reasons.push(`チェーンが長い（${c.chain} mm）ため揺れが大きく残ります。停止後 ${plan.timing.waitSec.toFixed(2)} 秒ほど待って揺れの折り返しで落とすと安定します。`)
 }
 if ((c.diameter ?? 100) >= 120 && Math.abs((c.angle ?? 0) % 180 - 90) <= 25) {
  reasons.push(`大径リング（${c.diameter} mm）×横向きフックです。輪の半径が大きいため、フックの開口方向へ大きくズラして縁を掛けます。`)
 }
 return reasons.slice(0, 3)
}

function drawAimSvg(svg, sim, plan, userDropOffset = null){
 const w = 220, h = 156
 const bw = Math.max(100, sim.config.boardWidth ?? 180)
 const bd = Math.max(80, sim.config.boardDepth ?? 140)
 const scale = Math.min((w - 36) / bw, (h - 36) / bd)
 const cx = w / 2, cy = h / 2
 const rectW = bw * scale, rectH = bd * scale

 // Board center in world dm is (0.42, -0.16)
 const toSvg = (wx, wz) => [
  cx + (wx - 0.42) * 100 * scale,
  cy + (wz + 0.16) * 100 * scale
 ]

 const hooks = sim.getHookWorldPositions()
 const targetHook = plan.hook
 const [hx, hy] = toSvg(targetHook.apex.x, targetHook.apex.z)
 const [ax, ay] = toSvg(targetHook.apex.x + plan.offsetMm.x / 100, targetHook.apex.z + plan.offsetMm.z / 100)

 // Ring yaw indicator line at AI target point
 const yawRad = ((sim.config.ringYaw ?? 0) * Math.PI) / 180
 const rr = Math.min(28, ((sim.config.diameter ?? 100) / 2) * scale)
 const rx = Math.cos(yawRad) * rr
 const rz = -Math.sin(yawRad) * rr

 // Hook opening direction arrow
 const ox = Math.sin(targetHook.yaw) * 14
 const oz = Math.cos(targetHook.yaw) * 14

 let userMark = ''
 if (userDropOffset) {
  const [ux, uy] = toSvg(targetHook.apex.x + userDropOffset.x / 100, targetHook.apex.z + userDropOffset.z / 100)
  userMark = `<circle cx="${ux.toFixed(1)}" cy="${uy.toFixed(1)}" r="4.5" fill="#e25a17" stroke="#fff" stroke-width="1.5"/>`
 }

 const otherHooks = hooks.map(hk => {
  const [px, py] = toSvg(hk.apex.x, hk.apex.z)
  return `<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="3.5" fill="#5a676e"/>`
 }).join('')

 svg.innerHTML = `
  <text x="${cx}" y="12" text-anchor="middle" font-size="10" fill="#5a676e">奥（−Z）</text>
  <text x="${cx}" y="${h - 4}" text-anchor="middle" font-size="10" fill="#5a676e">手前（＋Z）</text>
  <rect x="${(cx - rectW / 2).toFixed(1)}" y="${(cy - rectH / 2).toFixed(1)}" width="${rectW.toFixed(1)}" height="${rectH.toFixed(1)}" rx="3" fill="#ffffff" stroke="#9aa6ac" stroke-width="1.2"/>
  ${otherHooks}
  <line x1="${hx.toFixed(1)}" y1="${hy.toFixed(1)}" x2="${(hx + ox).toFixed(1)}" y2="${(hy + oz).toFixed(1)}" stroke="#162026" stroke-width="2" stroke-linecap="round"/>
  <circle cx="${hx.toFixed(1)}" cy="${hy.toFixed(1)}" r="4.5" fill="#162026"/>
  <line x1="${hx.toFixed(1)}" y1="${hy.toFixed(1)}" x2="${ax.toFixed(1)}" y2="${ay.toFixed(1)}" stroke="#17837d" stroke-width="1.4" stroke-dasharray="3 2"/>
  <line x1="${(ax - rx).toFixed(1)}" y1="${(ay - rz).toFixed(1)}" x2="${(ax + rx).toFixed(1)}" y2="${(ay + rz).toFixed(1)}" stroke="#17837d" stroke-width="2" opacity="0.55"/>
  <circle cx="${ax.toFixed(1)}" cy="${ay.toFixed(1)}" r="5" fill="#17837d" stroke="#fff" stroke-width="1.5"/>
  ${userMark}
 `
}

export function setupStrategyGuide(api){
 const anchor = document.querySelector('.tele')
 if (!anchor) return {update(){}, recordDrop(){}, finishTrial(){}}

 anchor.insertAdjacentHTML('beforebegin', `
  <section class="guide" id="strategyGuide">
   <div class="guide-head">
    <h2>攻略法則と最適狙いガイド</h2>
    <div class="guide-head-actions">
     <label class="check"><input type="checkbox" id="targetGuideToggle" checked> 3Dに推奨狙いを表示</label>
     <button id="guideRunAI" type="button" class="btn-primary">この狙いをAIで実演</button>
    </div>
   </div>

   <div class="guide-live">
    <div class="aim-map-wrap">
     <svg id="aimMapSvg" class="aim-map" viewBox="0 0 220 156" role="img" aria-label="フックとAI推奨狙い位置の上面図"></svg>
     <div class="aim-legend">
      <span><i class="aim-dot hook"></i>フック</span>
      <span><i class="aim-dot ai"></i>AI推奨狙い</span>
      <span><i class="aim-dot user"></i>前回の落下</span>
     </div>
    </div>
    <div class="guide-summary">
     <div class="aim-numbers">
      <div>左右オフセット<strong id="aimX">—</strong></div>
      <div>前後オフセット<strong id="aimZ">—</strong></div>
      <div>下降前の待機<strong id="aimWait">—</strong></div>
     </div>
     <ul id="guideReasons" class="guide-reasons"></ul>
     <p id="guideCoach" class="guide-coach"></p>
    </div>
   </div>

   <details class="guide-section">
    <summary>パターン別 攻略早見表（クリックでその台を試す）</summary>
    <div class="pattern-table-wrap">
     <table class="pattern-table">
      <thead>
       <tr><th>パターン</th><th>全向き勝率</th><th>基本の狙い</th><th>待機</th><th>攻略のポイント</th><th></th></tr>
      </thead>
      <tbody id="patternTableBody"></tbody>
     </table>
    </div>
   </details>

   <details class="guide-section">
    <summary>実機全般に通じる5つの攻略法則</summary>
    <ol id="universalLawsList" class="laws-list"></ol>
   </details>
  </section>
 `)

 const $ = id => document.getElementById(id)
 const tbody = $('patternTableBody')
 for (const row of PATTERN_LAWS) {
  const tr = document.createElement('tr')
  tr.dataset.preset = row.id
  const wrClass = row.wr >= 80 ? 'wr-high' : row.wr >= 40 ? 'wr-mid' : 'wr-low'
  tr.innerHTML = `<td><strong>${row.name}</strong></td><td class="num ${wrClass}">${row.wr}%</td><td class="num">${row.aim}</td><td class="num">${row.wait}</td><td>${row.tip}</td><td class="try-cue">試す</td>`
  tr.onclick = () => {
   api.selectPreset(row.id)
   window.scrollTo({top:0, behavior:'smooth'})
  }
  tbody.append(tr)
 }

 const lawsList = $('universalLawsList')
 for (const law of UNIVERSAL_LAWS) {
  const li = document.createElement('li')
  li.innerHTML = `<strong>${law.title}</strong><br>${law.body}`
  lawsList.append(li)
 }

 let lastPlan = null
 let lastUserDrop = null
 let cachedPolicy = null

 $('targetGuideToggle').onchange = e => {
  api.setTargetVisible(e.target.checked, lastPlan)
 }
 $('guideRunAI').onclick = () => api.runAI()

 async function update(sim, presetId, keepCoach = false){
  for (const tr of tbody.children) {
   tr.setAttribute('aria-current', String(tr.dataset.preset === presetId))
  }
  if (!keepCoach) {
   lastUserDrop = null
   $('guideCoach').textContent = ''
   $('guideCoach').dataset.kind = ''
  }
  try {
   if (!cachedPolicy) cachedPolicy = await loadAIPolicy('./ai-policy.json')
   const plan = planAIPlay(cachedPolicy, sim)
   lastPlan = plan
   $('aimX').textContent = fmtX(plan.offsetMm.x)
   $('aimZ').textContent = fmtZ(plan.offsetMm.z)
   $('aimWait').textContent = `${plan.timing.waitSec.toFixed(2)} 秒`
   const mobileAim = $('mobileAimText')
   if (mobileAim) mobileAim.textContent = `${fmtX(plan.offsetMm.x)} / ${fmtZ(plan.offsetMm.z)} / 待機 ${plan.timing.waitSec.toFixed(2)}秒`

   const ul = $('guideReasons')
   ul.replaceChildren()
   for (const text of buildReasons(sim, plan, presetId)) {
    const li = document.createElement('li')
    li.textContent = text
    ul.append(li)
   }
   drawAimSvg($('aimMapSvg'), sim, plan, lastUserDrop)
   api.setTargetVisible($('targetGuideToggle').checked, plan)
  } catch {
   $('aimX').textContent = '読込中'
  }
 }

 function recordDrop(sim){
  if (!lastPlan) return
  const h = lastPlan.hook.apex
  lastUserDrop = {
   x: Math.round((sim.pos.x - h.x) * 100),
   z: Math.round((sim.pos.z - h.z) * 100)
  }
  drawAimSvg($('aimMapSvg'), sim, lastPlan, lastUserDrop)
 }

 function finishTrial(sim, isReplay){
  if (isReplay || !lastPlan || !lastUserDrop) return
  const coach = $('guideCoach')
  if (sim.phase === 'won') {
   coach.dataset.kind = 'ok'
   coach.textContent = `獲得成功。落下位置はフック基準で ${fmtX(lastUserDrop.x)} / ${fmtZ(lastUserDrop.z)} でした。`
   return
  }
  const errX = lastUserDrop.x - lastPlan.offsetMm.x
  const errZ = lastUserDrop.z - lastPlan.offsetMm.z
  const hints = []
  if (Math.abs(errX) >= 8) hints.push(errX > 0 ? `右へ ${errX} mm 行き過ぎ（①を少し早めに離す）` : `左に ${-errX} mm 足りない（①を少し長めに押す）`)
  if (Math.abs(errZ) >= 8) hints.push(errZ < 0 ? `奥へ ${-errZ} mm 行き過ぎ（②を少し早めに離す）` : `手前に ${errZ} mm 足りない（②を少し長めに押す）`)
  coach.dataset.kind = 'tip'
  coach.textContent = hints.length
   ? `今回の落下位置は推奨より ${hints.join('、')} でした。`
   : `位置は推奨に近いです（ズレ X:${errX >= 0 ? '+' : ''}${errX} mm, Z:${errZ >= 0 ? '+' : ''}${errZ} mm）。リングの揺れ位相や待機時間を変えて試してください。`
 }

 return {update, recordDrop, finishTrial}
}
