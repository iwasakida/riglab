import {ready} from './physics.js'
import {evalOffsetCandidate} from './ai-player.js'

const initPromise = ready

self.onmessage = async e => {
 const {id, jobId, config, hook, effConfig, cand} = e.data
 try {
  await initPromise
  const result = evalOffsetCandidate(config, hook, effConfig, cand[0], cand[1], cand[2])
  self.postMessage({id, jobId, type: 'done', result})
 } catch (err) {
  self.postMessage({id, jobId, type: 'error', error: err?.message ?? String(err)})
 }
}
