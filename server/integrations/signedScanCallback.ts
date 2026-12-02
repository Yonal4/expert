import crypto from 'node:crypto';

export function createScanCallbackSignature(secret:string,timestamp:string,rawBody:Buffer):string {
 return 'sha256='+crypto.createHmac('sha256',secret).update(timestamp+'.').update(rawBody).digest('hex');
}
export function verifyScanCallbackSignature(secret:string,timestamp:string,rawBody:Buffer|null|undefined,signature:string,nowMs=Date.now()):boolean {
 const seconds=Number(timestamp);
 if(!rawBody||!Number.isInteger(seconds)||Math.abs(nowMs/1000-seconds)>300||!/^sha256=[a-f0-9]{64}$/i.test(signature))return false;
 const expected=Buffer.from(createScanCallbackSignature(secret,timestamp,rawBody).slice(7),'hex');
 const provided=Buffer.from(signature.slice(7),'hex');
 return provided.length===expected.length&&crypto.timingSafeEqual(provided,expected);
}
