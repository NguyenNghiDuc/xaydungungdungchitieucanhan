import {Router} from 'express';
import {z} from 'zod';
import crypto from 'node:crypto';
import {generateRegistrationOptions,verifyRegistrationResponse,generateAuthenticationOptions,verifyAuthenticationResponse} from '@simplewebauthn/server';
import {prisma} from '../config/prisma.js';
import {authRequired,verifiedEmailRequired} from '../middleware/auth.js';
import {sendLimit,verifyLimit,loginLimit} from '../middleware/auth-limits.js';
import {fail} from '../services/site.js';
import {base32,newSecret,encryptSecret,decryptSecret,totpConfigured,matchingStep,makeRecoveryCodes,lockUser} from '../services/authenticator.js';
import {sensitiveActions,stepFields,requestStep,authorizeStep} from '../services/security-step.js';

const handle=fn=>async(req,res,next)=>{try{await fn(req,res,next);}catch(error){next(error);}};
const protectedRoute=[authRequired,verifiedEmailRequired];
const opts=z.object(stepFields).strict();
const passkeyMeta={id:true,name:true,createdAt:true,lastUsedAt:true};
const idSchema=z.string().min(1).max(191);
const responseSchema=z.object({id:z.string().min(1).max(700),rawId:z.string().min(1).max(700),type:z.literal('public-key'),response:z.record(z.string(),z.unknown()),clientExtensionResults:z.record(z.string(),z.unknown()),authenticatorAttachment:z.string().optional()}).strict();
export function passkeyConfiguration() {
  const origin=process.env.WEBAUTHN_ORIGIN, rpID=process.env.WEBAUTHN_RP_ID;
  if(!origin||!rpID)return null;
  try{
    const url=new URL(origin);
    if(url.origin!==origin||url.hostname!==rpID||(url.protocol!=='https:'&&!(url.hostname==='localhost'&&url.protocol==='http:')))return null;
    return {origin,rpID,rpName:'SafeSpend'};
  }catch{return null;}
}
function requirePasskey(req){
  const config=passkeyConfiguration();
  if(!config)fail(503,'Máy chủ chưa cấu hình Passkey.');
  if(req.get('origin')!==config.origin)fail(403,'Passkey chỉ hoạt động trên địa chỉ web đã cấu hình.');
  return config;
}
async function challenge(purpose,value,userId=null,sessionId=null){
  return prisma.securityChallenge.create({data:{purpose,challenge:value,userId,sessionId,expiresAt:new Date(Date.now()+5*60000)}});
}
async function consumeChallenge(id,purpose,userId=null,sessionId=null){
  const where={id,purpose,userId,sessionId,usedAt:null,expiresAt:{gt:new Date()}};
  const row=await prisma.securityChallenge.findFirst({where});
  if(!row||!(await prisma.securityChallenge.updateMany({where,data:{usedAt:new Date()}})).count)fail(400,'Yêu cầu xác thực đã hết hạn hoặc đã sử dụng.');
  return row.challenge;
}
async function audit(tx,userId,action,body){
  await tx.auditLog.create({data:{actorUserId:userId,action:'security.'+action,targetType:'user',targetId:userId}});
  await tx.notification.create({data:{userId,kind:'system',title:'Cài đặt bảo mật đã thay đổi',body}});
}
async function invalidateChallenges(tx,userId,sessionId){
  await tx.securityChallenge.updateMany({where:{userId,usedAt:null},data:{usedAt:new Date()}});
  await tx.twoFactorCode.updateMany({where:{userId,usedAt:null},data:{usedAt:new Date()}});
  await tx.securityStepCode.updateMany({where:{userId,usedAt:null},data:{usedAt:new Date()}});
  await tx.authSession.updateMany({where:{userId,id:{not:sessionId},revokedAt:null},data:{revokedAt:new Date()}});
}

export function securityPartFiveRoutes(finishLogin){
  const router=Router();
  router.get('/passkeys/available',handle(async(_req,res)=>res.json({enabled:!!passkeyConfiguration()})));
  router.get('/security/methods',...protectedRoute,handle(async(req,res)=>{
    const [user,authenticator,passkeys]=await Promise.all([
      prisma.user.findUnique({where:{id:req.userId},select:{totpEnabled:true,twoFactorEnabled:true}}),
      prisma.totpAuthenticator.findUnique({where:{userId:req.userId},select:{enabledAt:true,recoveryHashes:true}}),
      prisma.passkey.findMany({where:{userId:req.userId},select:passkeyMeta,orderBy:{createdAt:'desc'}})
    ]);
    res.json({...user,totpConfigured:totpConfigured(),passkeyConfigured:!!passkeyConfiguration(),remainingRecoveryCodes:authenticator?.enabledAt?authenticator.recoveryHashes.length:0,passkeys});
  }));
  router.post('/security/step-up/request',...protectedRoute,sendLimit,handle(async(req,res)=>{
    const {action}=z.object({action:z.enum(sensitiveActions)}).strict().parse(req.body);
    if(action.startsWith('totp-')&&!totpConfigured())fail(503,'Authenticator chưa được cấu hình trên máy chủ.');
    if(action==='passkey-add')requirePasskey(req);
    await requestStep(req,action);res.json({message:'Đã gửi mã xác nhận qua email.'});
  }));
  router.post('/security/totp/setup',...protectedRoute,verifyLimit,handle(async(req,res)=>{
    if(!totpConfigured())fail(503,'Authenticator chưa được cấu hình.');
    const user=await authorizeStep(req,'totp-enroll',opts.parse(req.body));
    if(user.totpEnabled)fail(409,'Authenticator đã bật.');
    const secret=newSecret(), key=base32(secret), setupExpiresAt=new Date(Date.now()+10*60000);
    await prisma.$transaction(async tx=>{
      await lockUser(tx,user.id);
      if((await tx.user.findUnique({where:{id:user.id}})).totpEnabled)fail(409,'Authenticator đã bật.');
      const data={secretCipher:encryptSecret(secret,user.id),setupExpiresAt,setupSessionId:req.sessionId,setupAttempts:0,enabledAt:null,lastStep:-1,recoveryHashes:[]};
      await tx.totpAuthenticator.upsert({where:{userId:user.id},create:{userId:user.id,...data},update:data});
    });
    // A pending setup cannot be used to sign in until its first valid code is confirmed.
    const uri='otpauth://totp/'+encodeURIComponent('SafeSpend:'+user.email)+'?secret='+key+'&issuer=SafeSpend&algorithm=SHA1&digits=6&period=30';
    res.json({secret:key,uri,expiresAt:setupExpiresAt});
  }));
  router.post('/security/totp/enable',...protectedRoute,verifyLimit,handle(async(req,res)=>{
    const {code}=z.object({code:z.string().regex(/^\d{6}$/)}).strict().parse(req.body);
    const result=await prisma.$transaction(async tx=>{
      await lockUser(tx,req.userId);
      const row=await tx.totpAuthenticator.findUnique({where:{userId:req.userId}});
      if(!row||row.enabledAt||row.setupSessionId!==req.sessionId||!row.setupExpiresAt||row.setupExpiresAt<=new Date()||row.setupAttempts>=5)fail(409,'Thiết lập đã hết hạn hoặc Authenticator đã bật.');
      const step=matchingStep(decryptSecret(row.secretCipher,req.userId),code);
      if(step===null){await tx.totpAuthenticator.update({where:{userId:req.userId},data:{setupAttempts:{increment:1}}});return null;}
      const {codes,hashes}=makeRecoveryCodes(req.userId);
      await tx.totpAuthenticator.update({where:{userId:req.userId},data:{enabledAt:new Date(),setupExpiresAt:null,setupSessionId:null,lastStep:step,recoveryHashes:hashes}});
      await tx.user.update({where:{id:req.userId},data:{totpEnabled:true}});
      await invalidateChallenges(tx,req.userId,req.sessionId);
      await audit(tx,req.userId,'totp_enabled','Đã bật Authenticator. Các phiên khác đã bị thu hồi.');
      return codes;
    });
    if(!result)fail(400,'Mã Authenticator không đúng. Kiểm tra giờ trên thiết bị.');
    res.json({totpEnabled:true,recoveryCodes:result});
  }));
  router.post('/security/totp/disable',...protectedRoute,verifyLimit,handle(async(req,res)=>{
    const user=await authorizeStep(req,'totp-disable',opts.parse(req.body));
    if(!user.totpEnabled)fail(409,'Authenticator chưa bật.');
    await prisma.$transaction(async tx=>{
      await lockUser(tx,req.userId);
      await tx.totpAuthenticator.deleteMany({where:{userId:req.userId}});
      await tx.user.update({where:{id:req.userId},data:{totpEnabled:false}});
      await invalidateChallenges(tx,req.userId,req.sessionId);
      await audit(tx,req.userId,'totp_disabled','Authenticator đã bị tắt. Nếu không phải bạn, hãy kiểm tra bảo mật.');
    });
    res.json({totpEnabled:false});
  }));

  router.post('/security/totp/recovery',...protectedRoute,verifyLimit,handle(async(req,res)=>{
    const user=await authorizeStep(req,'totp-recovery',opts.parse(req.body));
    if(!user.totpEnabled)fail(409,'Authenticator chưa bật.');
    const codes=await prisma.$transaction(async tx=>{
      await lockUser(tx,req.userId);
      const {codes,hashes}=makeRecoveryCodes(req.userId);
      if(!(await tx.totpAuthenticator.updateMany({where:{userId:req.userId,enabledAt:{not:null}},data:{recoveryHashes:hashes}})).count)fail(409,'Authenticator chưa bật.');
      await audit(tx,req.userId,'recovery_codes_rotated','Đã tạo bộ mã khôi phục Authenticator mới. Mã cũ không còn hiệu lực.');
      return codes;
    });
    res.json({recoveryCodes:codes});
  }));

  router.post('/security/passkeys/options',...protectedRoute,verifyLimit,handle(async(req,res)=>{
    const config=requirePasskey(req);
    const {name,...step}=z.object({name:z.string().trim().min(1).max(80),...stepFields}).strict().parse(req.body);
    const user=await authorizeStep(req,'passkey-add',step);
    const existing=await prisma.passkey.findMany({where:{userId:user.id}});
    if(existing.length>=10)fail(409,'Tối đa 10 passkey cho mỗi tài khoản.');
    const options=await generateRegistrationOptions({rpName:config.rpName,rpID:config.rpID,userName:user.email,userDisplayName:user.name,userID:new TextEncoder().encode(user.id),attestationType:'none',authenticatorSelection:{residentKey:'required',userVerification:'required'},excludeCredentials:existing.map(row=>({id:row.credentialId}))});
    // Bind the server challenge to the current account and session.
    const row=await challenge('passkey-register',options.challenge,user.id,req.sessionId);
    res.json({id:row.id,options,name});
  }));
  router.post('/security/passkeys/verify',...protectedRoute,verifyLimit,handle(async(req,res)=>{
    const config=requirePasskey(req);
    const {id,name,response}=z.object({id:idSchema,name:z.string().trim().min(1).max(80),response:responseSchema}).strict().parse(req.body);
    const expectedChallenge=await consumeChallenge(id,'passkey-register',req.userId,req.sessionId);
    let result;
    try{result=await verifyRegistrationResponse({response,expectedChallenge,expectedOrigin:config.origin,expectedRPID:config.rpID,requireUserVerification:true});}catch{fail(400,'Passkey không hợp lệ hoặc thiết bị đã hủy xác thực.');}
    if(!result.verified||!result.registrationInfo)fail(400,'Không xác minh được passkey.');
    const credential=result.registrationInfo.credential;
    const saved=await prisma.$transaction(async tx=>{
      await lockUser(tx,req.userId);
      if(await tx.passkey.count({where:{userId:req.userId}})>=10)fail(409,'Tối đa 10 passkey.');
      if(await tx.passkey.findUnique({where:{credentialId:credential.id}}))fail(409,'Passkey đã tồn tại.');
      const row=await tx.passkey.create({data:{userId:req.userId,name,credentialId:credential.id,publicKey:Buffer.from(credential.publicKey),counter:BigInt(credential.counter),transports:credential.transports||[]},select:passkeyMeta});
      await audit(tx,req.userId,'passkey_added','Đã thêm passkey đăng nhập mới.');
      return row;
    });
    res.status(201).json(saved);
  }));
  router.delete('/security/passkeys/:id',...protectedRoute,verifyLimit,handle(async(req,res)=>{
    await authorizeStep(req,'passkey-remove',opts.parse(req.body));
    await prisma.$transaction(async tx=>{
      await lockUser(tx,req.userId);
      if(!(await tx.passkey.deleteMany({where:{id:req.params.id,userId:req.userId}})).count)fail(404,'Passkey không tồn tại.');
      await audit(tx,req.userId,'passkey_removed','Đã xóa một passkey đăng nhập.');
    });
    res.status(204).end();
  }));
  router.post('/passkeys/options',loginLimit,handle(async(req,res)=>{
    const config=requirePasskey(req);
    const options=await generateAuthenticationOptions({rpID:config.rpID,userVerification:'required'});
    const row=await challenge('passkey-login',options.challenge);
    res.json({id:row.id,options});
  }));
  router.post('/passkeys/verify',verifyLimit,handle(async(req,res,next)=>{
    const config=requirePasskey(req);
    const {id,response}=z.object({id:idSchema,response:responseSchema}).strict().parse(req.body);
    const expectedChallenge=await consumeChallenge(id,'passkey-login');
    const row=await prisma.passkey.findUnique({where:{credentialId:response.id},include:{user:true}});
    if(!row||row.user.status!=='active'||!row.user.emailVerifiedAt||response.response.userHandle!==Buffer.from(row.userId).toString('base64url'))fail(401,'Không xác minh được passkey.');
    let result;
    try{result=await verifyAuthenticationResponse({response,expectedChallenge,expectedOrigin:config.origin,expectedRPID:config.rpID,requireUserVerification:true,credential:{id:row.credentialId,publicKey:new Uint8Array(row.publicKey),counter:Number(row.counter),transports:row.transports}});}catch{fail(401,'Không xác minh được passkey.');}
    if(!result.verified)fail(401,'Không xác minh được passkey.');
    if(!(await prisma.passkey.updateMany({where:{id:row.id,counter:row.counter},data:{counter:BigInt(result.authenticationInfo.newCounter),lastUsedAt:new Date()}})).count)fail(409,'Passkey đã thay đổi. Thử lại.');
    // Preserve the existing account's second-factor policy after WebAuthn.
    const user=await prisma.user.findUnique({where:{id:row.userId}});
    if(!user)fail(401,'Không xác minh được passkey.');
    return finishLogin(user,req,res,next);
  }));
  return router;
}
