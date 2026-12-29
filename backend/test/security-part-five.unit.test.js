import assert from 'node:assert/strict';
import {test} from 'node:test';
import crypto from 'node:crypto';
import {base32,hotp,matchingStep,encryptSecret,decryptSecret,makeRecoveryCodes,recoveryDigest,stepAt} from '../src/services/authenticator.js';
import {isPushEndpoint,subscriptionSchema,webPushConfig} from '../src/services/web-push.js';
import {passkeyConfiguration} from '../src/routes/security-part-five.routes.js';

test('RFC HOTP vectors and TOTP drift window',()=>{
  const secret=Buffer.from('12345678901234567890');
  assert.equal(base32(secret),'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
  assert.deepEqual(Array.from({length:10},(_,i)=>hotp(secret,i)),['755224','287082','359152','969429','338314','254676','287922','162583','399871','520489']);
  assert.equal(matchingStep(secret,'287082',59000),1);
  assert.equal(matchingStep(secret,hotp(secret,stepAt(90000)-1),90000),2);
  assert.equal(matchingStep(secret,hotp(secret,0),90000),null);
});
test('TOTP secret is encrypted, authenticated and bound to the account',()=>{
  process.env.TOTP_ENCRYPTION_KEY=crypto.randomBytes(32).toString('hex');
  process.env.JWT_SECRET=crypto.randomBytes(32).toString('hex');
  const secret=crypto.randomBytes(20),cipher=encryptSecret(secret,'alice');
  assert.deepEqual(decryptSecret(cipher,'alice'),secret);
  assert.notEqual(cipher,encryptSecret(secret,'alice'));
  assert.throws(()=>decryptSecret(cipher,'bob'),{status:503});
  const parts=cipher.split('.');parts[1]=Buffer.alloc(20).toString('base64url');
  assert.throws(()=>decryptSecret(parts.join('.'),'alice'),{status:503});
  const codes=makeRecoveryCodes('alice');
  assert.equal(codes.codes.length,8);assert.equal(new Set(codes.codes).size,8);
  assert.equal(codes.hashes[0],recoveryDigest(codes.codes[0],'alice'));
  assert.notEqual(codes.hashes[0],recoveryDigest(codes.codes[0],'bob'));
});
test('Push accepts only known HTTPS push endpoints and valid keys; WebAuthn exact RP origin',()=>{
  assert.ok(isPushEndpoint('https://fcm.googleapis.com/fcm/send/example'));
  for(const bad of ['http://fcm.googleapis.com/send/a','https://localhost/a','https://127.0.0.1/a','https://fcm.googleapis.com.evil.test/a','https://evil.test@fcm.googleapis.com/a','https://fcm.googleapis.com:444/a','https://fcm.googleapis.com/a#secret']) assert.equal(isPushEndpoint(bad),false,bad);
  const ecdh=crypto.createECDH('prime256v1');ecdh.generateKeys();
  const keys={p256dh:ecdh.getPublicKey().toString('base64url'),auth:crypto.randomBytes(16).toString('base64url')};
  assert.ok(subscriptionSchema.safeParse({endpoint:'https://fcm.googleapis.com/send/a',keys}).success);
  assert.equal(subscriptionSchema.safeParse({endpoint:'https://fcm.googleapis.com/send/a',keys:{...keys,auth:'abc'}}).success,false);
  process.env.WEB_PUSH_PUBLIC_KEY=keys.p256dh;process.env.WEB_PUSH_PRIVATE_KEY=ecdh.getPrivateKey().toString('base64url');process.env.WEB_PUSH_SUBJECT='mailto:admin@example.test';
  assert.ok(webPushConfig());
  process.env.WEBAUTHN_ORIGIN='https://app.example.test';process.env.WEBAUTHN_RP_ID='app.example.test';
  assert.equal(passkeyConfiguration().rpID,'app.example.test');
  process.env.WEBAUTHN_RP_ID='example.test';assert.equal(passkeyConfiguration(),null);
  process.env.WEBAUTHN_RP_ID='app.example.test';process.env.WEBAUTHN_ORIGIN='http://app.example.test';assert.equal(passkeyConfiguration(),null);
});
