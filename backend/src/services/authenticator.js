// RFC 4226 / RFC 6238: SHA-1, 6 digits, 30-second period (Google Authenticator).
import crypto from 'node:crypto';
import { prisma } from '../config/prisma.js';
import { fail } from './site.js';
import { z } from 'zod';

const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export const factorCodeSchema = z.string().regex(/^(?:\d{6}|[A-Fa-f0-9]{16})$/, 'Nhập mã 6 số hoặc mã khôi phục 16 ký tự.');
export function base32(bytes) {
  let bits=0,value=0,out='';
  for(const byte of bytes){value=(value<<8)|byte;bits+=8;while(bits>=5){out+=alphabet[(value>>>(bits-5))&31];bits-=5;}}
  if(bits)out+=alphabet[(value<<(5-bits))&31];
  return out;
}
export const newSecret = () => crypto.randomBytes(20);
export const stepAt = now => Math.floor(+now/30000);
export function hotp(secret, step) {
  const buffer=Buffer.alloc(8);buffer.writeBigUInt64BE(BigInt(step));
  const hash=crypto.createHmac('sha1',secret).update(buffer).digest();
  const offset=hash[hash.length-1]&15;
  return String((hash.readUInt32BE(offset)&0x7fffffff)%1000000).padStart(6,'0');
}
export function matchingStep(secret, code, now = Date.now()) {
  if(!/^\d{6}$/.test(code))return null;
  const current=stepAt(now);
  for(const step of [current,current-1,current+1]){
    if(step>=0&&crypto.timingSafeEqual(Buffer.from(hotp(secret,step)),Buffer.from(code)))return step;
  }
  return null;
}
function encryptionKey() {
  const raw=process.env.TOTP_ENCRYPTION_KEY || '';
  return /^[0-9a-f]{64}$/i.test(raw)?Buffer.from(raw,'hex'):null;
}
export const totpConfigured = () => Boolean(encryptionKey());
export function encryptSecret(secret,userId) {
  const key=encryptionKey();if(!key)fail(503,'Máy chủ chưa cấu hình khóa bảo mật Authenticator.');
  const iv=crypto.randomBytes(12), cipher=crypto.createCipheriv('aes-256-gcm',key,iv);
  cipher.setAAD(Buffer.from('safespend-totp-v1:'+userId));
  return [iv,cipher.update(secret),cipher.final(),cipher.getAuthTag()].map(b=>b.toString('base64url')).join('.');
}
export function decryptSecret(value,userId) {
  const key=encryptionKey();if(!key)fail(503,'Máy chủ chưa cấu hình khóa bảo mật Authenticator.');
  try {
    const [iv,data,final,tag]=value.split('.').map(x=>Buffer.from(x,'base64url'));
    const decipher=crypto.createDecipheriv('aes-256-gcm',key,iv);
    decipher.setAAD(Buffer.from('safespend-totp-v1:'+userId));decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(Buffer.concat([data,final])),decipher.final()]);
  }catch {fail(503,'Không thể mở cấu hình Authenticator. Liên hệ hỗ trợ.');}
}
export function recoveryDigest(code,userId) {
  return crypto.createHmac('sha256',process.env.JWT_SECRET).update('safespend-recovery-v1:'+userId+':'+code.toUpperCase()).digest('hex');
}
export function makeRecoveryCodes(userId) {
  const codes=Array.from({length:8},()=>crypto.randomBytes(8).toString('hex').toUpperCase());
  return {codes,hashes:codes.map(c=>recoveryDigest(c,userId))};
}
export async function lockUser(tx,userId){await tx.$queryRaw`SELECT id FROM User WHERE id = ${userId} FOR UPDATE`;}
export async function consumeFactor(tx,userId,code,now=new Date()) {
  const row=await tx.totpAuthenticator.findUnique({where:{userId}});
  if(!row?.enabledAt)return false;
  if(/^\d{6}$/.test(code)){
    const step=matchingStep(decryptSecret(row.secretCipher,userId),code,now);
    if(step===null||step<=row.lastStep)return false;
    return (await tx.totpAuthenticator.updateMany({where:{userId,lastStep:{lt:step},enabledAt:{not:null}},data:{lastStep:step}})).count===1;
  }
  if(!/^[A-Fa-f0-9]{16}$/.test(code))return false;
  // Caller holds a row lock on User; recovery hash can be consumed only once.
  const digest=recoveryDigest(code,userId), hashes=Array.isArray(row.recoveryHashes)?row.recoveryHashes:[];
  if(!hashes.includes(digest))return false;
  await tx.totpAuthenticator.update({where:{userId},data:{recoveryHashes:hashes.filter(v=>v!==digest)}});
  return true;
}
export function consumeAccountFactor(userId,code) {
  return prisma.$transaction(async tx=>{await lockUser(tx,userId);return consumeFactor(tx,userId,code);});
}
export async function consumeTotpLogin(id,userId,code) {
  return prisma.$transaction(async tx=>{
    await lockUser(tx,userId);
    const where={id,userId,purpose:'totp-login',usedAt:null,attempts:{lt:5},expiresAt:{gt:new Date()}};
    const row=await tx.securityChallenge.findFirst({where});
    if(!row)return false;
    const attempts=await tx.securityChallenge.aggregate({where:{userId,purpose:'totp-login',createdAt:{gte:new Date(Date.now()-10*60000)}},_sum:{attempts:true}});
    if((attempts._sum.attempts||0)>=10)return false;
    const user=await tx.user.findUnique({where:{id:userId}});
    if(user?.status!=='active'||!user.totpEnabled)return false;
    const valid=await consumeFactor(tx,userId,code);
    await tx.securityChallenge.updateMany({where,data:valid?{usedAt:new Date()}:{attempts:{increment:1}}});
    return valid;
  });
}
