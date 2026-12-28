// Timestamps are seconds on the source video's playback clock. The extrema,
// contact window and pixel widths are manual readings, not cabinet specs.
const small={
 video:'7w5kk0pJb_w',from:46,to:57,peaks:[46.70,47.52,48.36,49.19,49.98],
 contact:[52.10,56.30],pixels:[20,94],
 settings:{winchMode:0,beadChain:1,diameter:55,thickness:4,boardWidth:250,
  chain:140,dropSpeed:140,liftSpeed:150,bottomWait:3100}
}
const compact={
 video:'XSP9uStpHNI',from:35,to:42,peaks:[35.66,36.56,37.55,38.46],
 contact:[39.07,41.67],pixels:[34,146],
 settings:{winchMode:0,beadChain:1,diameter:62,boardWidth:270,dropSpeed:115,bottomWait:2000}
}
const wood={
 video:'N5JeF8HAIYg',from:43,to:48,contact:[43.78,47.38],pixels:[80,206],
 settings:{winchMode:0,beadChain:1,diameter:105,boardWidth:275,
  dropSpeed:185,liftSpeed:195,bottomWait:3000}
}
const wide={
 video:'NS4MUjaC-Ao',from:191,to:205,contact:[200.30,204.10],pixels:[103,114],
 settings:{diameter:165,boardWidth:185,dropSpeed:115,liftSpeed:245,bottomWait:3000}
}
const hanging={
 video:'7xYjKPU5rz4',from:28,to:33,contact:[29.55,32.10],pixels:[74,165],
 settings:{winchMode:0,beadChain:1,diameter:94,boardWidth:205,dropSpeed:115,bottomWait:1900}
}
const produce={
 video:'962U57uvHz8',from:45,to:60,peaks:[45.98,47.02,48.02,49.04,50.06,51.03],
 spans:[69,46],contact:[56.45,59.55],pixels:[80,230],
 settings:{diameter:90,boardWidth:250,beadChain:0,connector:0,chain:216,damping:.90,bottomWait:2200}
}

export const videoFits={
 'video-cross':[small,{stroke:297}],
 rails:[small,{stroke:288}],
 'video-compact':[compact,{chain:194,stroke:260}],
 'large-hook':[compact,{chain:190,stroke:254}],
 'video-swivel':[wood,{stroke:259}],
 wood:[wood,{stroke:257}],
 'video-wide':[wide,{}],
 hanging:[hanging,{stroke:258}],
 'produce-offset':[produce,{}]
}

export function targets(ref){
 const {peaks,contact,pixels,spans}=ref
 return {
  period:peaks?(peaks.at(-1)-peaks[0])/(peaks.length-1):null,
  contact:contact[1]-contact[0],
  ratio:pixels[0]/pixels[1],
  decay:spans?spans[1]/spans[0]:null
 }
}

function stamp(t){return Math.floor(t/60)+':'+String(t%60).padStart(2,'0')}
export function applyVideoFit(preset){
 const fit=videoFits[preset.id]
 if(!fit)return
 const [ref,patch]=fit
 const goal=targets(ref)
 preset.config={...preset.config,...ref.settings,...patch}
 preset.source='https://www.youtube.com/watch?v='+ref.video+'&t='+ref.from+'s'
 preset.sourceLabel='校正区間 '+stamp(ref.from)+'–'+stamp(ref.to)
 preset.motion=[goal.period?'横揺れ 約'+goal.period.toFixed(2)+' 秒／往復':'', '接地 約'+goal.contact.toFixed(1)+' 秒'].filter(Boolean).join(' · ')
 preset.measurement=preset.motion+'。映像の輪径は板幅の約'+Math.round(goal.ratio*100)+'%。'+(ref.spans?'約5往復後の振れ幅は初めの約67%。':'')
}
