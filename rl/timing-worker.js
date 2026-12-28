import {parentPort} from 'node:worker_threads'
import {ready, Simulation, dt} from '../physics.js'
import {evaluateTiming} from '../rl-env.js'

await ready

function evaluateRobust(candidate, baseConfig, robustSamples) {
 const {rightSec, backSec, waitSec} = candidate
 if (!robustSamples || robustSamples.length === 0) {
  const r = evaluateTiming(rightSec, backSec, waitSec, baseConfig)
  return {...candidate, ...r, winRate: r.won ? 1 : 0, samples: 1}
 }
 let wins = 0
 let rewardSum = 0
 let peakSum = 0
 let minDistSum = 0
 for (const s of robustSamples) {
  const cfg = s.config ? {...baseConfig, ...s.config} : baseConfig
  const r = evaluateTiming(
   Math.max(0, rightSec + (s.dr ?? 0)),
   Math.max(0, backSec + (s.db ?? 0)),
   Math.max(0, waitSec + (s.dw ?? 0)),
   cfg
  )
  if (r.won) wins++
  rewardSum += r.reward
  peakSum += r.peak
  minDistSum += r.minHookDist
 }
 const n = robustSamples.length
 return {
  ...candidate,
  won: wins === n,
  winRate: wins / n,
  reward: rewardSum / n,
  peak: peakSum / n,
  minHookDist: minDistSum / n,
  samples: n
 }
}

parentPort.on('message', msg => {
 const {id, config, candidates, robustSamples} = msg
 const results = candidates.map(c => evaluateRobust(c, config, robustSamples))
 parentPort.postMessage({id, results})
})
