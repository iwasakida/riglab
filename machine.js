// Zero selects the original fixed setting or links an axis to the X drive.
export const machineDefaults = {
 speedZ:0, accelZ:0, brakeZ:0, axisWait:0, dropWait:0, releaseLag:0,
 bottomWait:550,contactStop:0, ripple:0, liftRamp:0, shock:0, transport:0,
 plateDensity:0, plateThickness:13, supportMu:0, wallContact:0,
 play:0, swivelDrag:0, mountPlay:0, mountTilt:0, airDrag:0, softSeat:0
}

export const realistic = {
 speedZ:145,accelZ:360,brakeZ:570,axisWait:140,dropWait:150,releaseLag:35,
 wallContact:1,contactStop:1,ripple:1.5,liftRamp:30,shock:.8,transport:1,
 plateDensity:1.18,plateThickness:10,supportMu:.42,play:.35,
 swivelDrag:.6,mountPlay:.3,mountTilt:1,airDrag:1,softSeat:1
}

export function timingInputs(right,back,wait=0,config={}) {
 if(![right,back,wait].every(n=>Number.isFinite(n)&&n>=0&&n<=120))throw new Error('Invalid timing')
 const inputs=[]
 const add=(seconds,x,z)=>{for(let i=0;i<Math.round(seconds*180);i++)inputs.push([x,z,false])}
 add(right,1,0)
 add(config.controlMode===2?0:Math.min(config.axisWait||0,2000)/1000,0,0)
 add(back,0,-1)
 add(wait,0,0)
 inputs.push([0,0,true])
 return inputs
}
