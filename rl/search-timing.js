import os from 'node:os'
import fs from 'node:fs'
import path from 'node:path'
import {Worker} from 'node:worker_threads'
import {fileURLToPath} from 'node:url'
import {presets} from '../presets.js'
import {ready, Simulation, defaults, travel} from '../physics.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const workerPath = path.join(__dirname, 'timing-worker.js')

function parseArgs(argv) {
 const args = {
  preset: 'single',
  grid: 13,
  waits: [0, 0.35, 0.7],
  workers: Math.max(1, Math.min(8, os.cpus().length - 1)),
  esGens: 8,
  esPop: 24,
  jitterMs: 25,
  yaw: null,
  randomYaw: false,
  save: true
 }
 for (let i = 0; i < argv.length; i++) {
  const k = argv[i]
  if (k === '--preset' && argv[i + 1]) args.preset = argv[++i]
  else if (k === '--grid' && argv[i + 1]) args.grid = Math.max(5, Number(argv[++i]))
  else if (k === '--workers' && argv[i + 1]) args.workers = Math.max(1, Number(argv[++i]))
  else if (k === '--waits' && argv[i + 1]) args.waits = argv[++i].split(',').map(Number).filter(Number.isFinite)
  else if (k === '--es-gens' && argv[i + 1]) args.esGens = Math.max(0, Number(argv[++i]))
  else if (k === '--yaw' && argv[i + 1]) args.yaw = Number(argv[++i])
  else if (k === '--random-yaw') args.randomYaw = true
  else if (k === '--no-save') args.save = false
  else if (k === '--list') {
   console.log(presets.map(p => `${p.id.padEnd(18)} ${p.name}`).join('\n'))
   process.exit(0)
  }
 }
 return args
}

class WorkerPool {
 constructor(size) {
  this.workers = Array.from({length: size}, () => new Worker(workerPath))
 }
 async evalBatch(config, candidates, robustSamples = null) {
  const chunks = Array.from({length: this.workers.length}, () => [])
  candidates.forEach((c, i) => chunks[i % this.workers.length].push(c))
  const promises = chunks.map((chunk, idx) => {
   if (!chunk.length) return Promise.resolve([])
   return new Promise((resolve, reject) => {
    const w = this.workers[idx]
    const onMsg = msg => {
     if (msg.id === idx) {
      w.off('message', onMsg)
      w.off('error', onErr)
      resolve(msg.results)
     }
    }
    const onErr = err => {
     w.off('message', onMsg)
     reject(err)
    }
    w.on('message', onMsg)
    w.on('error', onErr)
    w.postMessage({id: idx, config, candidates: chunk, robustSamples})
   })
  })
  const nested = await Promise.all(promises)
  // Restore original order
  const out = new Array(candidates.length)
  for (let w = 0; w < nested.length; w++) {
   for (let j = 0; j < nested[w].length; j++) {
    out[j * this.workers.length + w] = nested[w][j]
   }
  }
  return out
 }
 async close() {
  await Promise.all(this.workers.map(w => w.terminate()))
 }
}

function computeSearchBounds(config) {
 const sim = new Simulation(config)
 try {
  const hooks = sim.getHookWorldPositions()
  const v = config.speed / 100
  const pad = Math.max(0.75, sim.r * 1.45)
  const xs = hooks.map(h => h.apex.x)
  const zs = hooks.map(h => h.apex.z)
  const xMin = Math.max(travel.left + 0.1, Math.min(...xs) - pad)
  const xMax = Math.min(travel.right - 0.1, Math.max(...xs) + pad)
  const zMin = Math.max(travel.back + 0.1, Math.min(...zs) - pad)
  const zMax = Math.min(travel.front - 0.1, Math.max(...zs) + pad)
  // Carrier starts at (travel.left, travel.front), moves +x then -z
  const tRightMin = Math.max(0.1, (xMin - travel.left) / v)
  const tRightMax = Math.max(tRightMin + 0.2, (xMax - travel.left) / v)
  const tBackMin = Math.max(0.05, (travel.front - zMax) / (config.speedZ/100 || v))
  const tBackMax = Math.max(tBackMin + 0.2, (travel.front - zMin) / (config.speedZ/100 || v))
  return {hooks, tRightMin, tRightMax, tBackMin, tBackMax}
 } finally {
  sim.dispose()
 }
}

function renderAsciiHeatmap(gridResults, n, tRightVals, tBackVals) {
 const lines = []
 lines.push('  奥行き時間 t_back (s) ↑   [■=獲得  ▲=リフト惜しい  ·=近接  空白=空振り]')
 for (let iz = n - 1; iz >= 0; iz--) {
  let row = `${tBackVals[iz].toFixed(2).padStart(5)}s │ `
  for (let ix = 0; ix < n; ix++) {
   const r = gridResults[iz * n + ix]
   if (r.won) row += '■ '
   else if (r.peak > 0.25) row += '▲ '
   else if (r.minHookDist < 0.75) row += '· '
   else row += '  '
  }
  lines.push(row)
 }
 lines.push('       └' + '──'.repeat(n))
 lines.push(`         ${tRightVals[0].toFixed(2)}s` + ' '.repeat(Math.max(1, n * 2 - 12)) + `${tRightVals[n - 1].toFixed(2)}s  → 右移動時間 t_right (s)`)
 return lines.join('\n')
}

export async function searchPresetTiming(presetId, options = {}) {
 await ready
 const preset = presets.find(p => p.id === presetId)
 if (!preset) throw new Error(`Unknown preset: ${presetId}`)
 const config = {...defaults, ...preset.config}
 if (options.yaw !== null && options.yaw !== undefined) config.ringYaw = options.yaw

 const n = options.grid ?? 13
 const waits = options.waits ?? (config.controlMode === 1 ? [0, 0.35, 0.7] : [0])
 const workers = options.workers ?? Math.max(1, Math.min(8, os.cpus().length - 1))
 const esGens = options.esGens ?? 8
 const esPop = options.esPop ?? 24
 const jitterSec = (options.jitterMs ?? 25) / 1000

 const {hooks, tRightMin, tRightMax, tBackMin, tBackMax} = computeSearchBounds(config)
 const tRightVals = Array.from({length: n}, (_, i) => tRightMin + ((tRightMax - tRightMin) * i) / (n - 1))
 const tBackVals = Array.from({length: n}, (_, i) => tBackMin + ((tBackMax - tBackMin) * i) / (n - 1))

 const pool = new WorkerPool(workers)
 const t0 = performance.now()
 try {
  // Stage 1: Coarse 2D grid across candidate wait times
  let bestWait = waits[0]
  let bestWaitGrid = null
  let bestWaitScore = -Infinity
  let totalEvals = 0

  for (const waitSec of waits) {
   const cands = []
   for (let iz = 0; iz < n; iz++) {
    for (let ix = 0; ix < n; ix++) {
     cands.push({rightSec: tRightVals[ix], backSec: tBackVals[iz], waitSec})
    }
   }
   const res = await pool.evalBatch(config, cands)
   totalEvals += res.length
   const wins = res.filter(r => r.won).length
   const maxRew = Math.max(...res.map(r => r.reward))
   const score = wins * 100 + maxRew
   if (score > bestWaitScore) {
    bestWaitScore = score
    bestWait = waitSec
    bestWaitGrid = res
   }
  }

  // Stage 2: Evolutionary local refinement around top-performing grid cells
  const sortedGrid = bestWaitGrid.slice().sort((a, b) => b.reward - a.reward)
  let mean = {
   rightSec: sortedGrid[0].rightSec,
   backSec: sortedGrid[0].backSec,
   waitSec: sortedGrid[0].waitSec
  }
  let sigma = {
   rightSec: (tRightMax - tRightMin) / (n - 1),
   backSec: (tBackMax - tBackMin) / (n - 1),
   waitSec: config.controlMode === 1 ? 0.18 : 0
  }

  // Robustness evaluation samples (±jitter in right/back, optionally across ringYaws)
  const robustSamples = []
  const yawList = options.randomYaw ? [0, 45, 90, 135] : [config.ringYaw]
  for (const yaw of yawList) {
   for (const [dr, db] of [[0, 0], [-jitterSec, 0], [jitterSec, 0], [0, -jitterSec], [0, jitterSec]]) {
    robustSamples.push({dr, db, dw: 0, config: {ringYaw: yaw}})
   }
  }

  let bestRobust = (await pool.evalBatch(config, [mean], robustSamples))[0]
  totalEvals += robustSamples.length

  // Seeded pseudo-random for reproducible ES refinement
  let seed = 1337
  const randn = () => {
   const u = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return (seed + 1) / 4294967297
   }
   return Math.sqrt(-2 * Math.log(u())) * Math.cos(2 * Math.PI * u())
  }

  for (let gen = 0; gen < esGens; gen++) {
   const pop = [mean]
   for (let i = 1; i < esPop; i++) {
    pop.push({
     rightSec: Math.max(0.05, mean.rightSec + randn() * sigma.rightSec),
     backSec: Math.max(0.05, mean.backSec + randn() * sigma.backSec),
     waitSec: sigma.waitSec > 0 ? Math.max(0, mean.waitSec + randn() * sigma.waitSec) : mean.waitSec
    })
   }
   const scored = await pool.evalBatch(config, pop, robustSamples)
   totalEvals += pop.length * robustSamples.length
   scored.sort((a, b) => (b.winRate - a.winRate) || (b.reward - a.reward))
   if (scored[0].winRate > bestRobust.winRate || (scored[0].winRate === bestRobust.winRate && scored[0].reward > bestRobust.reward)) {
    bestRobust = scored[0]
   }
   // Update mean to top-5 elite average and shrink sigma
   const elites = scored.slice(0, Math.min(5, scored.length))
   mean = {
    rightSec: elites.reduce((s, e) => s + e.rightSec, 0) / elites.length,
    backSec: elites.reduce((s, e) => s + e.backSec, 0) / elites.length,
    waitSec: elites.reduce((s, e) => s + e.waitSec, 0) / elites.length
   }
   sigma.rightSec *= 0.72
   sigma.backSec *= 0.72
   sigma.waitSec *= 0.75
  }

  // Compute human-readable offset relative to closest hook
  const v = config.speed / 100
  const estX = Math.min(travel.right, travel.left + bestRobust.rightSec * v)
  const estZ = Math.max(travel.back, travel.front - bestRobust.backSec * (config.speedZ/100 || v))
  let closestHook = hooks[0]
  let closestDist = Infinity
  for (const h of hooks) {
   const d = Math.hypot(estX - h.apex.x, estZ - h.apex.z)
   if (d < closestDist) {
    closestDist = d
    closestHook = h
   }
  }
  const offsetXmm = Math.round((estX - closestHook.apex.x) * 100)
  const offsetZmm = Math.round((estZ - closestHook.apex.z) * 100)
  const elapsedSec = (performance.now() - t0) / 1000

  const report = {
   presetId: preset.id,
   presetName: preset.name,
   config,
   bestTiming: {
    rightSec: +bestRobust.rightSec.toFixed(3),
    backSec: +bestRobust.backSec.toFixed(3),
    waitSec: +bestRobust.waitSec.toFixed(3)
   },
   robustWinRate: +(bestRobust.winRate * 100).toFixed(1),
   jitterMs: options.jitterMs ?? 25,
   randomYaw: Boolean(options.randomYaw),
   hookOffsetMm: {x: offsetXmm, z: offsetZmm},
   gridWins: bestWaitGrid.filter(r => r.won).length,
   gridTotal: bestWaitGrid.length,
   bestWaitSec: bestWait,
   totalEvals,
   elapsedSec: +elapsedSec.toFixed(2),
   evalsPerSec: Math.round(totalEvals / Math.max(0.01, elapsedSec)),
   heatmapAscii: renderAsciiHeatmap(bestWaitGrid, n, tRightVals, tBackVals),
   grid: {
    n,
    tRightVals: tRightVals.map(x => +x.toFixed(3)),
    tBackVals: tBackVals.map(x => +x.toFixed(3)),
    cells: bestWaitGrid.map(r => ({won: r.won, peak: +r.peak.toFixed(2), reward: +r.reward.toFixed(2)}))
   }
  }
  return report
 } finally {
  await pool.close()
 }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
 const args = parseArgs(process.argv.slice(2))
 const report = await searchPresetTiming(args.preset, args)
 console.log(`\n=== RIGLAB Phase 1 攻略探索レポート: ${report.presetName} (${report.presetId}) ===`)
 console.log(`探索評価数: ${report.totalEvals} 回 / ${report.elapsedSec} 秒 (${report.evalsPerSec} eval/s, ${args.workers} workers)\n`)
 console.log(report.heatmapAscii)
 console.log('\n--- 発見した最安定タイミング（ロバスト最適解） ---')
 console.log(`  ① 右押し時間 t_right : ${report.bestTiming.rightSec} s`)
 console.log(`  ② 奥押し時間 t_back  : ${report.bestTiming.backSec} s`)
 console.log(`  ③ 下降前待機 t_wait  : ${report.bestTiming.waitSec} s`)
 console.log(`  ズレ耐性勝率 (±${report.jitterMs}ms${report.randomYaw ? '・全向き' : ''}): ${report.robustWinRate}%`)
 const dxStr = report.hookOffsetMm.x >= 0 ? `右に +${report.hookOffsetMm.x} mm` : `左に ${report.hookOffsetMm.x} mm`
 const dzStr = report.hookOffsetMm.z >= 0 ? `手前に +${report.hookOffsetMm.z} mm` : `奥に ${report.hookOffsetMm.z} mm`
 console.log(`  攻略オフセット目安   : フック中心から ${dxStr}、${dzStr}`)
 console.log(`  UI再生用JSON         : ${JSON.stringify(report.bestTiming)}`)
 if (args.save) {
  const outDir = path.join(__dirname, 'results')
  fs.mkdirSync(outDir, {recursive: true})
  const outFile = path.join(outDir, `${report.presetId}.json`)
  fs.writeFileSync(outFile, JSON.stringify(report, null, 2))
  console.log(`\n保存先: ${outFile}`)
 }
}
