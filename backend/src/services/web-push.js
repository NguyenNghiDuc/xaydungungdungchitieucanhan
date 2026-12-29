import crypto from 'node:crypto';
import webpush from 'web-push';
import {z} from 'zod';
import {prisma} from '../config/prisma.js';
import {maxLifetime} from './web-session.js';

// Only established browser push service origins can receive server-side requests.
// Reject credentials, alternate ports, fragments and arbitrarily supplied hosts.
export function isPushEndpoint(input){
  try{
    const u=new URL(input);
    const host=u.hostname.toLowerCase();
    const allowed=['fcm.googleapis.com','updates.push.services.mozilla.com','push.services.mozilla.com','web.push.apple.com'].includes(host)||host.endsWith('.push.apple.com')||host.endsWith('.notify.windows.com');
    return allowed&&u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&!u.hash&&u.pathname.length>1;
  }catch{return false;}
}
const key=(length)=>z.string().regex(/^[A-Za-z0-9_-]+$/).refine(v=>Buffer.from(v,'base64url').length===length && Buffer.from(v,'base64url').toString('base64url')===v);
export const endpointSchema=z.string().max(2048).refine(isPushEndpoint,'Dịch vụ push không được hỗ trợ.');
export const subscriptionSchema=z.object({endpoint:endpointSchema,keys:z.object({p256dh:key(65),auth:key(16)}).strict()}).strict();
export const hashEndpoint=endpoint=>crypto.createHash('sha256').update(endpoint).digest('hex');
export function webPushConfig(){
  const {WEB_PUSH_PUBLIC_KEY:publicKey,WEB_PUSH_PRIVATE_KEY:privateKey,WEB_PUSH_SUBJECT:subject}=process.env;
  if(!publicKey||!privateKey||!subject||!(/^(mailto:[^\s@]+@[^\s@]+|https:\/\/[^\s]+)$/.test(subject)))return null;
  try{
    const pub=Buffer.from(publicKey,'base64url'), priv=Buffer.from(privateKey,'base64url');
    const ecdh=crypto.createECDH('prime256v1');ecdh.setPrivateKey(priv);
    if(priv.length!==32||pub.length!==65||!ecdh.getPublicKey().equals(pub))return null;
    return {publicKey,privateKey,subject};
  }catch{return null;}
}
let running=false;
export async function runWebPush(now=new Date(),db=prisma,send=webpush.sendNotification){
  const config=webPushConfig();
  if(!config||running)return 0;
  running=true;
  try{
    const controls=await db.systemSetting.findUnique({where:{key:'site.controls'}});
    const site=controls?JSON.parse(controls.value):null;
    if(site?.disabled?.includes('notifications')||(site?.maintenance&&(!site.until||Date.parse(site.until)>+now)))return 0;
    const activeSession={revokedAt:null,expiresAt:{gt:now},createdAt:{gt:new Date(+now-maxLifetime)}};
    // Never deliver after account disable, session expiry, or logout. Do not send
    // any financial/private content to the OS notification screen.
    await db.webPushSubscription.deleteMany({where:{OR:[{session:{isNot:activeSession}},{user:{status:{not:'active'}}}]}});
    const cutoff=new Date(+now-60000);
    const subscriptions=await db.webPushSubscription.findMany({where:{checkedAt:{lte:cutoff},session:activeSession,user:{status:'active'}},orderBy:[{checkedAt:'asc'},{id:'asc'}],take:80});
    let sent=0;
    await Promise.allSettled(subscriptions.map(async sub=>{
      const notification=await db.notification.findFirst({where:{userId:sub.userId,readAt:null,createdAt:{gt:sub.checkedAt,lte:now}},orderBy:{createdAt:'desc'},select:{id:true}});
      // Claim this interval once, even when multiple API processes run.
      const claimed=await db.webPushSubscription.updateMany({where:{id:sub.id,checkedAt:sub.checkedAt,session:activeSession,user:{status:'active'}},data:{checkedAt:now}});
      if(!claimed.count||!notification)return;
      const parsed=subscriptionSchema.safeParse({endpoint:sub.endpoint,keys:{p256dh:sub.p256dh,auth:sub.auth}});
      if(!parsed.success){await db.webPushSubscription.deleteMany({where:{id:sub.id}});return;}
      try{
        await send(parsed.data,JSON.stringify({title:'SafeSpend',body:'Bạn có thông báo mới. Mở SafeSpend để xem.'}),{vapidDetails:config,TTL:300,timeout:8000,urgency:'normal'});
        sent++;
      }catch(error){
        if([404,410].includes(error.statusCode))await db.webPushSubscription.deleteMany({where:{id:sub.id}});
        // A transient failure can be retried; the conditional write prevents
        // resetting a new subscription created since this attempt.
        else await db.webPushSubscription.updateMany({where:{id:sub.id,checkedAt:now},data:{checkedAt:sub.checkedAt}});
      }
    }));
    return sent;
  }finally{running=false;}
}
