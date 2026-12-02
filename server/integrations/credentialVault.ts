import crypto from 'node:crypto';
export interface EncryptedSecret {version:1;keyId:string;iv:string;tag:string;ciphertext:string}
function decodeKey(encoded:string):Buffer{const key=Buffer.from(encoded,'base64');if(key.length!==32)throw new Error('Integration encryption key must be 32 bytes encoded as base64.');return key;}
export function encryptIntegrationSecret(plainText:string,keyB64:string,keyId='primary'):EncryptedSecret{
 if(!plainText||plainText.length>65536)throw new Error('Secret is empty or too large.');
 const iv=crypto.randomBytes(12),cipher=crypto.createCipheriv('aes-256-gcm',decodeKey(keyB64),iv);cipher.setAAD(Buffer.from('expertos:integration-credential:v1'));
 const ciphertext=Buffer.concat([cipher.update(plainText,'utf8'),cipher.final()]);return {version:1,keyId,iv:iv.toString('base64'),tag:cipher.getAuthTag().toString('base64'),ciphertext:ciphertext.toString('base64')};
}
export function decryptIntegrationSecret(envelope:EncryptedSecret,keyB64:string):string{
 if(envelope.version!==1)throw new Error('Unsupported integration credential envelope version.');
 const decipher=crypto.createDecipheriv('aes-256-gcm',decodeKey(keyB64),Buffer.from(envelope.iv,'base64'));decipher.setAAD(Buffer.from('expertos:integration-credential:v1'));decipher.setAuthTag(Buffer.from(envelope.tag,'base64'));
 return Buffer.concat([decipher.update(Buffer.from(envelope.ciphertext,'base64')),decipher.final()]).toString('utf8');
}
export function signOAuthState(payload:string,secret:string):string{
 if(secret.length<32)throw new Error('OAuth state secret must be at least 32 characters.');
 const encoded=Buffer.from(payload).toString('base64url'),signature=crypto.createHmac('sha256',secret).update(encoded).digest('base64url');return encoded+'.'+signature;
}
export function verifyOAuthState(token:string,secret:string,nowSeconds=Math.floor(Date.now()/1000)):string|null{
 const [encoded,signature,...extra]=token.split('.');if(!encoded||!signature||extra.length)return null;
 const expected=crypto.createHmac('sha256',secret).update(encoded).digest();let actual:Buffer;try{actual=Buffer.from(signature,'base64url');}catch{return null;}
 if(actual.length!==expected.length||!crypto.timingSafeEqual(actual,expected))return null;
 try{const payload=JSON.parse(Buffer.from(encoded,'base64url').toString('utf8')) as {exp?:unknown};if(typeof payload.exp!=='number'||payload.exp<nowSeconds||payload.exp>nowSeconds+600)return null;return JSON.stringify(payload);}catch{return null;}
}
export function opaqueIdempotencyKey(providerId:string,deliveryId:string):string{return crypto.createHash('sha256').update(providerId+'\\0'+deliveryId).digest('hex');}
