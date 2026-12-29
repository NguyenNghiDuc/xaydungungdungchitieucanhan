import assert from 'node:assert/strict';
import crypto,{randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {test} from 'node:test';
import nodemailer from 'nodemailer';
import {isoCBOR} from '@simplewebauthn/server/helpers';
import {prisma} from '../src/config/prisma.js';
import {hotp,stepAt,decryptSecret} from '../src/services/authenticator.js';
import {runWebPush} from '../src/services/web-push.js';

const b64=b=>Buffer.from(b).toString('base64url');
const hash=b=>crypto.createHash('sha256').update(b).digest();
function virtualPasskey(rpID,origin){
  const {privateKey,publicKey}=crypto.generateKeyPairSync('ec',{namedCurve:'prime256v1'});
  const jwk=publicKey.export({format:'jwk'}),id=crypto.randomBytes(32);
  const cose=isoCBOR.encode(new Map([[1,2],[3,-7],[-1,1],[-2,Buffer.from(jwk.x,'base64url')],[-3,Buffer.from(jwk.y,'base64url')]]));
  const main=(flags,counter)=>{const count=Buffer.alloc(4);count.writeUInt32BE(counter);return Buffer.concat([hash(rpID),Buffer.from([flags]),count]);};
  const client=(type,challenge,clientOrigin=origin)=>Buffer.from(JSON.stringify({type,challenge,origin:clientOrigin,crossOrigin:false}));
  const wrapper=response=>({id:b64(id),rawId:b64(id),type:'public-key',clientExtensionResults:{},response});
  return {
    register(options){
      const len=Buffer.alloc(2);len.writeUInt16BE(id.length);
      const authData=Buffer.concat([main(0x45,0),Buffer.alloc(16),len,id,Buffer.from(cose)]);
      const attestation=isoCBOR.encode(new Map([['fmt','none'],['authData',authData],['attStmt',new Map()]]));
      return wrapper({clientDataJSON:b64(client('webauthn.create',options.challenge)),attestationObject:b64(attestation),transports:['internal']});
    },
    authenticate(options,userId,counter=1,clientOrigin=origin){
      const clientData=client('webauthn.get',options.challenge,clientOrigin),authenticatorData=main(0x05,counter);
      const signature=crypto.sign('sha256',Buffer.concat([authenticatorData,hash(clientData)]),privateKey);
      return wrapper({clientDataJSON:b64(clientData),authenticatorData:b64(authenticatorData),signature:b64(signature),userHandle:b64(userId)});
    }
  };
}

test('Authenticator, real signed WebAuthn responses, export, search, onboarding and push session ownership',async t=>{
  const origin='http://localhost:5173',emails=[randomUUID()+'@example.test',randomUUID()+'@example.test'],password=randomUUID(),inbox=new Map();
  process.env.CORS_ORIGIN=origin;process.env.MAIL_HOST='mock.example.test';process.env.NODE_ENV='test';process.env.JWT_SECRET=randomUUID();
  process.env.TOTP_ENCRYPTION_KEY=crypto.randomBytes(32).toString('hex');
  process.env.WEBAUTHN_ORIGIN=origin;process.env.WEBAUTHN_RP_ID='localhost';
  const ecdh=crypto.createECDH('prime256v1');ecdh.generateKeys();
  process.env.WEB_PUSH_PUBLIC_KEY=b64(ecdh.getPublicKey());process.env.WEB_PUSH_PRIVATE_KEY=b64(ecdh.getPrivateKey());process.env.WEB_PUSH_SUBJECT='mailto:admin@example.test';
  t.mock.method(nodemailer,'createTransport',()=>({sendMail:async msg=>inbox.set(msg.to,msg.text.match(/\b\d{6}\b/)[0])}));
  const {default:app}=await import('../src/app.js'),server=app.listen(0,'127.0.0.1');await once(server,'listening');
  t.after(async()=>{server.close();await prisma.user.deleteMany({where:{email:{in:emails}}});await prisma.$disconnect();});
  const client=()=>{let token;const api=async(method,path,body,status=200,extra={})=>{
    const response=await fetch('http://127.0.0.1:'+server.address().port+'/api'+path,{method,headers:{Origin:origin,'Content-Type':'application/json',...(token&&{Authorization:'Bearer '+token}),...extra},body:body===undefined?undefined:JSON.stringify(body)});
    const data=response.status===204?null:await response.json();assert.equal(response.status,status,method+' '+path+' '+JSON.stringify(data));return data;
  };api.token=value=>{token=value;};return api;};
  const api=client(),other=client(),anonymous=client();
  const register=async(call,email)=>{
    const r=await call('POST','/auth/register',{name:'Security test',email,password},201);call.token(r.accessToken);
    await call('POST','/auth/email/otp/verify',{code:inbox.get(email)});
    return r.user.id;
  };
  const userId=await register(api,emails[0]),otherId=await register(other,emails[1]);
  const step=async(action,factorCode)=>{await api('POST','/auth/security/step-up/request',{action});return {emailCode:inbox.get(emails[0]),...(factorCode&&{factorCode})};};
  await anonymous('GET','/search?q=wallet',undefined,401);
  const initial=await api('GET','/onboarding');assert.equal(initial.steps.transaction,false);
  await api('PUT','/onboarding',{dismissed:true});assert.equal((await api('GET','/onboarding')).dismissed,true);
  assert.equal((await other('GET','/onboarding')).dismissed,false);
  const wallet=await api('POST','/wallets',{name:'My unique wallet',balance:5000,currency:'VND'},201);
  await other('POST','/wallets',{name:'Foreign confidential wallet',balance:9000,currency:'VND'},201);
  assert.ok((await api('GET','/search?q=unique')).some(r=>r.id===wallet.id));
  assert.deepEqual(await api('GET','/search?q=confidential'),[]);
  const backupStep=await step('export');
  const backup=await api('POST','/personal-data/export',backupStep);
  assert.equal(backup.profile.id,userId);assert.ok(backup.data.wallets.some(w=>w.id===wallet.id));assert.ok(!JSON.stringify(backup).includes(otherId));assert.ok(!JSON.stringify(backup).includes('refreshTokenHash'));assert.equal(backup.profile.password,undefined);
  await api('POST','/personal-data/export',backupStep,400);

  // Real attestation and assertion using a software-generated P-256 authenticator.
  const key=virtualPasskey('localhost',origin);
  const enrollment=await api('POST','/auth/security/passkeys/options',{name:'Software passkey',...await step('passkey-add')});
  const registration={id:enrollment.id,name:enrollment.name,response:key.register(enrollment.options)};
  const saved=await api('POST','/auth/security/passkeys/verify',registration,201);
  assert.equal(saved.name,'Software passkey');assert.equal(saved.publicKey,undefined);
  await api('POST','/auth/security/passkeys/verify',registration,400);
  const loginOpts=await anonymous('POST','/auth/passkeys/options',{});
  const passkeyAuth={id:loginOpts.id,response:key.authenticate(loginOpts.options,userId)};
  const login=await anonymous('POST','/auth/passkeys/verify',passkeyAuth);
  assert.equal(login.user.id,userId);
  await anonymous('POST','/auth/passkeys/verify',passkeyAuth,400);
  const bad=await anonymous('POST','/auth/passkeys/options',{});
  await anonymous('POST','/auth/passkeys/verify',{id:bad.id,response:key.authenticate(bad.options,userId,2,'https://evil.test')},401);

  const setup=await api('POST','/auth/security/totp/setup',await step('totp-enroll'));
  assert.ok(setup.uri.startsWith('otpauth://totp/'));
  const row=await prisma.totpAuthenticator.findUnique({where:{userId}});
  assert.ok(!row.secretCipher.includes(setup.secret));
  const secret=decryptSecret(row.secretCipher,userId),current=stepAt(Date.now());
  const enabled=await api('POST','/auth/security/totp/enable',{code:hotp(secret,current)});
  assert.equal(enabled.recoveryCodes.length,8);
  assert.equal((await api('GET','/auth/security/methods')).totpEnabled,true);
  // Existing passkey still requires the selected second factor, not a bypass.
  const nextPasskey=await anonymous('POST','/auth/passkeys/options',{});
  const gated=await anonymous('POST','/auth/passkeys/verify',{id:nextPasskey.id,response:key.authenticate(nextPasskey.options,userId,2)});
  assert.equal(gated.method,'totp');assert.equal(gated.accessToken,undefined);
  await anonymous('POST','/auth/login/2fa/verify',{challengeToken:gated.challengeToken,code:hotp(secret,current)},400);
  const recovery=await anonymous('POST','/auth/login/2fa/verify',{challengeToken:gated.challengeToken,code:enabled.recoveryCodes[0]});
  assert.equal(recovery.user.id,userId);
  const challenge=await anonymous('POST','/auth/login',{email:emails[0],password});
  await anonymous('POST','/auth/login/2fa/verify',{challengeToken:challenge.challengeToken,code:enabled.recoveryCodes[0]},400);
  const enabledRow=await prisma.totpAuthenticator.findUnique({where:{userId}});
  const next=hotp(secret,Math.max(enabledRow.lastStep+1,stepAt(Date.now())));
  const valid=await anonymous('POST','/auth/login/2fa/verify',{challengeToken:challenge.challengeToken,code:next});
  assert.equal(valid.user.id,userId);
  await anonymous('POST','/auth/login/2fa/verify',{challengeToken:challenge.challengeToken,code:next},400);
  const disableStep=await step('totp-disable',enabled.recoveryCodes[1]);
  assert.equal((await api('POST','/auth/security/totp/disable',disableStep)).totpEnabled,false);
  await api('DELETE','/auth/security/passkeys/'+saved.id,await step('passkey-remove'),204);
  assert.equal((await api('GET','/auth/security/methods')).passkeys.length,0);

  // Only generic push payloads; delivery mocked, session checks use real DB.
  const subscription={endpoint:'https://fcm.googleapis.com/fcm/send/'+randomUUID(),keys:{p256dh:b64(ecdh.getPublicKey()),auth:b64(crypto.randomBytes(16))}};
  await api('POST','/web-push/subscriptions',{...subscription,endpoint:'https://127.0.0.1/a'},400);
  await api('POST','/web-push/subscriptions',subscription,201);
  await other('DELETE','/web-push/subscriptions',{endpoint:subscription.endpoint},204);
  assert.equal((await api('GET','/web-push/config')).registered,true);
  await prisma.webPushSubscription.updateMany({where:{userId},data:{checkedAt:new Date(Date.now()-120000)}});
  await prisma.notification.create({data:{userId,kind:'system',title:'Private title',body:'Private amount 9000000'}});
  let sends=0;
  const sender=async(_sub,payload)=>{sends++;assert.ok(!payload.includes('9000000'));};
  await runWebPush(new Date(Date.now()+1000),prisma,sender);
  assert.equal(sends,1);
  await runWebPush(new Date(Date.now()+1000),prisma,sender);assert.equal(sends,1);
  await api('POST','/auth/logout',{},204);
  await runWebPush(new Date(Date.now()+120000),prisma,sender);
  assert.equal(await prisma.webPushSubscription.count({where:{userId}}),0);
});
