import {applyVideoFit} from './video-references.js'
import {machineDefaults,realistic} from './machine.js'
const guide='https://chiba-crane-info.com/guide/ring-hook-guide/'
const report='https://chiba-crane-info.com/report/round1-ichihara-toresugino-report/'
const opening='https://crane-game-party-next.cgp-corp.co.jp/fook/'

const base={
 ...machineDefaults,
 ringDensity:0, linkDetail:1, kineticRatio:0.78, hookModulus:200, wireDensity:12,
 cabinetId:0, cabinetVariation:8,
 loadLength:62.5, torsion:0.45, stallTorque:160, drumRadius:10,
 layout:0, beadChain:0, connector:0, finish:0, load:0, loadOffsetX:0, ringMass:85,
 diameter:100, thickness:8, ringShape:0, ringYaw:0, ringSpin:0,
 bars:1, boardWidth:215, boardDepth:170, boardSlope:0,
 count:1, angle:0, spread:0, edge:0,
 hook:48, hookThickness:6.4, hookOpening:1.0, hookTip:0.34, hookReturn:0.35, hookTilt:0,
 chain:155, damping:0.35,
 speed:165, accel:420, brakeAccel:650, stopLag:0, dropSpeed:165, liftSpeed:145,
 mass:360, friction:0.5, metalFriction:0.28, stroke:255,
 controlMode:0, winchMode:1
}

// Geometry is inferred from the supplied photograph. The variants are practice setups.
const produceBoard={
 ...base,
 layout:1, beadChain:1, connector:16, finish:1, hookModulus:100, load:0, ringMass:85,
 diameter:95, thickness:7, chain:172, damping:.34,
 count:2, hook:35, angle:0, spread:0, edge:0,
 boardWidth:250, boardDepth:130, bars:1, mass:295, friction:.4,
 speed:155, accel:390, brakeAccel:620, stroke:265
}

const definitions=[
 {id:'video-cross',name:'小台・横揺れを奥送りに残す',note:'横送り停止後に輪が左へ戻る時刻を追い、鎖の長さを合わせました。奥送りの後、白いヘッドが最下点にとどまる時間も反映しています。',
  config:{...produceBoard,layout:0,count:1,angle:90,diameter:76,thickness:6,chain:110,connector:0,ringMass:72,
   boardWidth:230,boardDepth:130,hook:35,mass:265,speed:180,accel:610,brakeAccel:880,damping:.45,stroke:258}},
 {id:'sensor-drive',demo:[1.67,.835,.24],name:'接地停止・搬送付きアクリル台',sourceLabel:'動作比較用',
  note:'接地を検知すると下降を止め、上昇後は左手前まで搬送します。奥行き側の速度、操作待ち、取り付け誤差を設定した仮想機です。',
  config:{...base,...realistic,finish:1,controlMode:1}},
 {id:'video-compact',name:'大フック・小リングの振り戻し',note:'横揺れが残ったまま下降し、板の片側が持ち上がる直前までを測定。小径の輪と長めの鎖を組み合わせました。',
  config:{...produceBoard,layout:0,count:1,angle:90,diameter:60,thickness:5,chain:215,connector:0,ringMass:52,
   boardWidth:270,boardDepth:140,hook:56,hookThickness:7.5,mass:245,speed:155,accel:510,brakeAccel:760,damping:.32,stroke:275}},
 {id:'video-swivel',name:'木板・接地で向きが変わる細リング',note:'43〜48秒に輪が木板へ斜めに触れ、縁が移動しながら輪の面が回ります。接地付近の輪は板幅の約4割。細い線材と回転を妨げにくい減衰を採用しました。鎖長と板の摩擦は推定です。',
  config:{...produceBoard,layout:0,count:1,angle:90,diameter:92,thickness:4,chain:158,connector:0,ringMass:55,
   boardWidth:275,boardDepth:135,finish:2,hook:32,mass:220,friction:.55,speed:165,accel:440,brakeAccel:660,damping:.16,stroke:280}},
 {id:'video-wide',name:'白い小板・特大リングの横振り（自由移動）',note:'横振り後の下降と、輪が白い板の上で回ってから上昇する区間を測定。自由移動で振ってから任意のタイミングで下降できます。',
  config:{...produceBoard,layout:0,count:1,angle:90,diameter:152,thickness:5,chain:145,connector:0,ringMass:95,
   boardWidth:210,boardDepth:125,hook:34,mass:240,speed:185,accel:550,brakeAccel:850,damping:.18,stroke:270,controlMode:2}},

 {id:'melon',name:'青果台・左手前と右奥の2本',sourceLabel:'添付写真',note:'メロンの写真で見える横長の透明板と、左右で奥行きの違う2本の根元を参考にしました。取り付け角・間隔・駆動条件は推定です。',config:{...produceBoard}},
 {id:'corner-left',name:'小板・左手前角の1本',note:'角の外へ落ちやすい小板を想定。横移動を早めに止め、手前側の開口を狙います。',config:{...produceBoard,layout:2,count:1,boardWidth:160,boardDepth:115,diameter:82,chain:140,hook:30,hookTip:0.40}},
 {id:'far-right',name:'深い板・右奥に寄せた1本',note:'奥行きのある板の奥端にフックを寄せた想定台。左手前の開始位置から長く移動します。',config:{...produceBoard,layout:3,count:1,boardWidth:235,boardDepth:185,diameter:105,chain:185,stroke:275}},
 {id:'tandem',name:'細長い板・前後縦列の2本',note:'横の位置合わせが近い2本を前後に並べた想定台。手前と奥でフックの口も反対を向きます。',config:{...produceBoard,layout:4,boardWidth:125,boardDepth:205,hook:38,chain:160,diameter:88}},
 {id:'offset-triangle',name:'幅広板・ずれた三角の3本',note:'左奥・中央手前・右寄りの3点を結ぶ不等辺三角形。異なる奥行きと口の向きを比較する練習用です。',config:{...produceBoard,layout:5,count:3,boardWidth:260,boardDepth:160,chain:180,diameter:98,hook:43}},
 {id:'elbow',name:'端寄せ・L字の3本',note:'左辺に2本、奥辺の右側に1本を置く想定台です。空いている右手前側ではリングが板の外へ抜けやすくなります。',config:{...produceBoard,layout:6,count:3,boardWidth:215,boardDepth:175,chain:150,diameter:90,hook:36}},

 {id:'photo',name:'ボールチェーン・太リングと透明板',sourceLabel:'添付写真',note:'写真に見える太い金属リング、小さな連結環、透明板、金色のフックを参考にしています。見えている2本を配置し、寸法・材質・間隔・板の支持方法は仮定しました。',config:{
  ...base,
  layout:0, beadChain:1, connector:24, finish:1, hookModulus:100, load:0, ringMass:120,
  diameter:110, thickness:13, chain:150, damping:.28,
  count:2, hook:42, hookTip:0.42, angle:85, spread:0, edge:0,
  boardWidth:235, boardDepth:160, bars:1, mass:315, friction:.35,
  speed:155, accel:400, stroke:270
 }},
 {id:'hanging',name:'横棒ブリッジ・板下の吊り景品',note:'輪が板の上で傾いてから再び立ち上がるまでを測定。吊り景品の質量と支点位置は推定です。',config:{
  ...base,
  layout:0, beadChain:1, connector:0, finish:0, load:160, ringMass:90,
  diameter:102, thickness:6, chain:168, damping:.31,
  count:1, hook:39, angle:90, spread:0, edge:0,
  boardWidth:205, boardDepth:145, bars:1, mass:225, friction:.45,
  speed:155, accel:400, stroke:267
 }},
 {id:'wood',name:'木目の長方形板・細い大径リング',note:'木板に接する前後の移動量と、縁が離れるまでの時間を目安に設定。板の質量と摩擦は推定です。',config:{
  ...base,
  layout:0, beadChain:0, connector:0, finish:2, load:0, ringMass:65,
  diameter:125, thickness:5, chain:155, damping:.24,
  count:1, hook:34, angle:90, spread:0, edge:0,
  boardWidth:240, boardDepth:130, bars:1, mass:245, friction:.55,
  speed:165, accel:420, stroke:280
 }},
 {id:'rails',name:'横棒2本・小台に1本',note:'小台の横送り・接地の映像を基準にしています。横棒の間と板の外は下段まで開いています。',config:{
  ...base,
  layout:0, beadChain:0, connector:0, finish:0, load:0, ringMass:85,
  diameter:88, thickness:7, chain:135, damping:0.43,
  count:1, hook:42, angle:90, spread:0, edge:0,
  boardWidth:160, boardDepth:115, bars:1, mass:240, friction:0.45,
  speed:150, accel:370, stroke:255
 }},
 {id:'large-hook',name:'横棒2本・大フックと小リング',note:'大フックの実演で、輪が同じ側に戻る間隔と板に触れている時間を測定。高いフックを残した比較用の設定です。',config:{
  ...base,
  layout:0, beadChain:0, connector:0, finish:0, load:0, ringMass:85,
  diameter:73, thickness:6, chain:145, damping:0.38,
  count:1, hook:69, hookThickness:8.5, hookOpening:1.05, angle:90, spread:0, edge:0,
  boardWidth:185, boardDepth:130, bars:1, mass:285, friction:0.5,
  speed:145, accel:390, stroke:258
 }},
 {id:'single',name:'1本フック・手前向き',note:'板の中央で、リングが手前側の先端を越えて掛かるかを観察できます。',source:guide,config:{
  ...base,
  diameter:100, thickness:8, chain:155, damping:0.35,
  count:1, hook:48, angle:0, spread:0, edge:0,
  boardWidth:215, boardDepth:170, bars:1, mass:360, friction:0.5,
  speed:165, accel:420, stroke:255
 }},
 {id:'reverse',name:'1本フック・逆向き',note:'フックの口が奥を向く逆フックです。正面から見た位置が同じでも、リングを落とす奥行きが変わります。',source:guide,config:{
  ...base,
  diameter:96, thickness:7, chain:175, damping:0.32,
  count:1, hook:48, angle:180, spread:0, edge:0,
  boardWidth:200, boardDepth:150, bars:1, mass:320, friction:0.45,
  speed:160, accel:415, stroke:260
 }},
 {id:'narrow',name:'小型フック・狭い開口',note:'フックの口が狭いタイプです。開口倍率を絞っており、リングの線径に対する隙間が小さく、ふちの通り方を観察できます。',source:opening,config:{
  ...base,
  diameter:82, thickness:8, chain:115, damping:0.48,
  count:1, hook:32, hookOpening:0.95, hookTip:0.40, hookReturn:0.20, angle:0, spread:0, edge:0,
  boardWidth:140, boardDepth:110, bars:1, mass:205, friction:0.55,
  speed:130, accel:330, stroke:250
 }},
 {id:'spring-hook',name:'細い黄銅フック・鋼リング',sourceLabel:'材質の比較用',
  note:'鋼の丸棒を曲げたリングと、直径3.2 mmの黄銅フックを想定。フックを鋼や剛体に切り替え、接触時の変位を比較できます。',
  config:{...base,ringDensity:7.85,hook:56,hookThickness:3.2,hookModulus:100,hookOpening:1.05,stroke:275}},
 {id:'sliding-sheet',name:'滑り出すと動きやすい傾斜板',sourceLabel:'摩擦の比較用',
  note:'初めは動きにくく、滑り始めると摩擦が下がるシートを想定。アルミ製リングの質量は外径と線径から計算します。',
  config:{...base,ringDensity:2.7,thickness:10,boardSlope:10,friction:.65,kineticRatio:.5,stroke:285,hook:50}},
 {id:'wire-slack',name:'短い鎖・ワイヤーのたるみ観察',sourceLabel:'比較練習用',
  note:'短い鎖と深い下降量を組み合わせた観察用の台です。板の中央付近に下ろすと先端金具が板に載り、巻き上げ始めは余ったワイヤーだけを回収します。側面・0.25倍速で確認できます。',
  config:{...base,diameter:55,thickness:6,chain:80,stroke:370,boardWidth:240,boardDepth:175}},
 {id:'deep',name:'深く下ろす滑り込み台',note:'接地後も台車が下がるタイプです。チェーンがたるみ、リングが倒れながら板の上を滑ります。',source:guide,config:{
  ...base,
  diameter:108, thickness:8, chain:185, damping:0.28,
  count:1, hook:46, angle:0, spread:0, edge:0,
  boardWidth:275, boardDepth:210, bars:1, mass:450, friction:0.3,
  speed:170, accel:435, stroke:294
 }},
 {id:'triple',name:'3本フック・端寄せ斜め配置',note:'店舗写真で確認できる配置です。板の端に寄せ、外側の2本を斜めにして、狙うフックごとに進入方向が変わるようにしました。',source:report,config:{
  ...base,
  diameter:94, thickness:7, chain:165, damping:0.34,
  count:3, hook:48, angle:0, spread:40, edge:1,
  boardWidth:180, boardDepth:110, bars:1, mass:280, friction:0.5,
  speed:160, accel:405, stroke:285
 }},
 {id:'grip',name:'3本フック・滑りにくい板',note:'店舗レポートのシート付きの板を参考に、板の摩擦のみを高めた設定です（金属フックの摩擦は独立して低く維持）。',source:report,config:{
  ...base,
  diameter:102, thickness:9, chain:150, damping:0.42,
  count:3, hook:50, angle:0, spread:0, edge:0,
  boardWidth:220, boardDepth:140, bars:1, mass:380, friction:0.85, metalFriction:0.22,
  speed:150, accel:395, stroke:267
 }},
 {id:'long',name:'長いチェーン・揺れ残り（3ボタン待機）',note:'長いチェーンと弱い減衰を組み合わせた練習例です。3ボタンモードにより、②を離した後で揺れの位相を待ってから③で下降できます。',config:{
  ...base,
  diameter:98, thickness:7, chain:265, damping:0.12,
  count:1, hook:45, angle:0, spread:0, edge:0,
  boardWidth:210, boardDepth:160, bars:1, mass:335, friction:0.45,
  speed:185, accel:500, brakeAccel:820, stroke:260, controlMode:1
 }},
 {id:'thick',name:'大径リング・太い線材',note:'リング外径と線径を大きくした練習例です。輪の内側にフックが入っても、太いふちが先端を通るかを観察できます。',config:{
  ...base,
  diameter:132, thickness:14, chain:195, damping:0.4,
  count:1, hook:60, hookOpening:1.12, angle:0, spread:0, edge:0,
  boardWidth:250, boardDepth:190, bars:1, mass:475, friction:0.55,
  speed:155, accel:400, stroke:270
 }},
 {id:'d-ring-slope',name:'Dリング・傾斜板の滑り込み台',sourceLabel:'実機定番パターン',
  motion:'坂を滑らせてフックの懐へ',
  note:'Dリングと12°前傾スロープ板の組み合わせ。フックの真上ではなく奥側（上り側）に落とし、傾斜で手前へ滑らせてフックの口に滑り込ませる実戦パターンです。',
  config:{
   ...base,
   ringShape:1, diameter:104, thickness:7, ringMass:85, beadChain:1, chain:170, damping:0.26,
   boardWidth:230, boardDepth:175, boardSlope:12, finish:1, friction:0.32,
   count:1, hook:44, hookTilt:10, angle:0, stroke:280
  }},
 {id:'triangle-ring',name:'三角リング・横向きフック台',sourceLabel:'実機定番パターン',
  motion:'向きで通り方が激変する三角輪',
  note:'上端が尖り底辺が平らな三角リングと横向きフックの組み合わせ。接地時に底辺で安定しやすく、リングの向き（ヨー角）によって掛かりやすさが大きく変わります。',
  config:{
   ...base,
   ringShape:2, diameter:102, thickness:7, ringMass:80, beadChain:0, chain:165, damping:0.3,
   boardWidth:220, boardDepth:155, finish:2, friction:0.45,
   count:1, hook:46, angle:90, stroke:272
  }},
 {id:'oval-narrow',name:'楕円リング・狭い開口の精密台',sourceLabel:'高難度パターン',
  motion:'縦長リング×狭口フック',
  note:'幅が狭い楕円リングと狭口フックの組み合わせ。リングが横を向くと物理的に通らないため、向きと揺れの折り返しを読む精密操作が求められます。',
  config:{
   ...base,
   ringShape:3, diameter:106, thickness:7, ringMass:75, beadChain:1, chain:180, damping:0.22,
   boardWidth:190, boardDepth:145, finish:1, friction:0.4,
   count:1, hook:40, hookOpening:0.78, angle:0, stroke:270, controlMode:1
  }},
 {id:'produce-offset',name:'野菜・日用品・偏重心吊り下げ台',note:'青果台の輪の揺れと接地を参考にした応用設定です。2本のフックと右に35 mmずらした荷重は練習用の仮定です。',
  config:{
   ...base,
   layout:1, count:2, finish:1, beadChain:1, connector:16,
   load:190, loadLength:85, loadOffsetX:35, mass:260, boardWidth:250, boardDepth:145,
   diameter:96, thickness:7, chain:175, hook:40, stroke:272
  }},
 {id:'laggy-cabinet',name:'クセ強筐体・停止タイムラグ＋大揺れ',sourceLabel:'実機クセ台パターン',
  motion:'ボタン離し後 85 ms の遅延＋強ブレーキ',
  note:'ボタンを離してから85 ms遅れてブレーキが掛かる実機特有のタイムラグを再現。1手目でズレ量を測り、手前で離して逆算する実戦的な攻略練習ができます。',
  config:{
   ...base,
   diameter:94, thickness:7, chain:220, damping:0.16, beadChain:1,
   speed:185, accel:460, brakeAccel:900, stopLag:85,
   boardWidth:210, boardDepth:155, count:1, hook:44, angle:0, stroke:270
  }},
 {id:'tilted-triple',name:'前傾3本フック・傾斜ブリッジ台',sourceLabel:'マルチフック実戦パターン',
  motion:'8°傾斜板＋前傾18°の3本フック',
  note:'8°傾いた景品板に前傾18°のフックを3本配置。手前・奥・左右のどのフックを狙うかで進入角度と滑り込み方が変わる実戦向け設定です。',
  config:{
   ...base,
   layout:5, count:3, boardWidth:260, boardDepth:170, boardSlope:8, finish:1, friction:0.38,
   diameter:98, thickness:7, ringShape:1, chain:180, damping:0.28,
   hook:44, hookTilt:18, hookTip:0.46, stroke:278
  }}
]

// The original estimates form the baseline for the reproducible video comparison.
export const presets=definitions.map(definition=>{
 const preset={...definition}
 applyVideoFit(preset)
 return preset
})
export function originalSettings(id){
 return {...definitions.find(p=>p.id===id).config}
}
