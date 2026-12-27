import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import nodemailer from 'nodemailer';
import { prisma } from '../src/config/prisma.js';

test('Browser sessions, email verification, OTP rotation and logout', async t => {
  const origin = 'http://localhost:5173';
  const email = `web-${randomUUID()}@example.test`;
  const password = randomUUID();
  const inbox = [];
  process.env.CORS_ORIGIN = origin;
  process.env.MAIL_HOST = 'mock.example.test';
  process.env.NODE_ENV = 'test';
  process.env.JWT_SECRET = randomUUID();
  t.mock.method(nodemailer, 'createTransport', () => ({
    sendMail: async message => {
      assert.equal(message.to, email);
      inbox.push(message.text.match(/\b\d{6}\b/)[0]);
    }
  }));
  const { default: app } = await import('../src/app.js');
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    server.close();
    await prisma.user.deleteMany({ where: { email } });
    await prisma.$disconnect();
  });

  let token;
  let cookie;
  const call = async (path, body = {}, method = 'POST', headers = {}) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api${path}`, {
      method,
      headers: {
        Origin: origin, 'X-SafeSpend-Client': 'web', 'Content-Type': 'application/json',
        ...(token && { Authorization: `Bearer ${token}` }), ...(cookie && { Cookie: cookie }), ...headers
      },
      body: method === 'GET' ? undefined : JSON.stringify(body)
    });
    const data = response.status === 204 ? null : await response.json();
    return { status: response.status, data, setCookie: response.headers.get('set-cookie') };
  };
  function saveSession(response) {
    assert.ok(response.data.accessToken);
    assert.equal(response.data.refreshToken, undefined);
    assert.match(response.setCookie, /HttpOnly/);
    assert.match(response.setCookie, /SameSite=Strict/);
    assert.match(response.setCookie, /Path=\/api\/auth/);
    token = response.data.accessToken;
    cookie = response.setCookie.split(';')[0];
  }

  const registered = await call('/auth/register', { name: 'Web Test', email, password });
  assert.equal(registered.status, 201);
  assert.equal(registered.data.verificationSent, true);
  saveSession(registered);
  const userId = registered.data.user.id;
  const blocked = await call('/wallets/transfers');
  assert.equal(blocked.status, 403);
  assert.equal(blocked.data.code, 'EMAIL_VERIFICATION_REQUIRED');
  assert.equal((await call('/reports/export', {}, 'GET')).status, 403);
  const verify = () => call('/auth/email/otp/verify', { code: inbox.at(-1) });
  const concurrent = await Promise.all([verify(), verify()]);
  assert.deepEqual(concurrent.map(r => r.status).sort(), [200, 400]);
  assert.ok(concurrent.find(r => r.status === 200).data.emailVerifiedAt);

  assert.equal((await call('/auth/refresh', {}, 'POST', { Origin: 'https://unrelated.example' })).status, 403);
  const original = cookie;
  const rotated = await call('/auth/refresh');
  assert.equal(rotated.status, 200);
  saveSession(rotated);
  assert.ok(cookie !== original);
  assert.equal((await call('/auth/refresh', {}, 'POST', { Cookie: original })).status, 401);
  assert.equal((await call('/auth/security/2fa/request', { currentPassword: password, action: 'enable' })).status, 200);
  assert.equal((await call('/auth/security/2fa/verify', { code: inbox.at(-1), action: 'enable' })).status, 200);

  const challenge = await call('/auth/login', { email, password });
  assert.equal(challenge.data.requiresTwoFactor, true);
  assert.equal(challenge.data.accessToken, undefined);
  assert.equal(challenge.setCookie, null);
  const oldChallenge = challenge.data.challengeToken;
  const resent = await call('/auth/login/2fa/resend', { challengeToken: oldChallenge });
  assert.equal(resent.status, 200);
  assert.ok(resent.data.challengeToken !== oldChallenge);
  const code = inbox.at(-1);
  const settingsResponse = await call('/auth/security/2fa/verify', { code, action: 'disable' });
  assert.equal(settingsResponse.status, 400, 'A login OTP must not approve a settings change');
  const complete = challengeToken => call('/auth/login/2fa/verify', { challengeToken, code });
  assert.equal((await complete(oldChallenge)).status, 400);
  const result = await complete(resent.data.challengeToken);
  assert.equal(result.status, 200);
  saveSession(result);
  assert.equal((await complete(resent.data.challengeToken)).status, 400);
  const logout = await call('/auth/logout');
  assert.equal(logout.status, 204);
  assert.match(logout.setCookie, /^safespend_refresh=;/);
  assert.equal((await call('/auth/me', {}, 'GET')).status, 401);
  assert.equal((await call('/auth/refresh')).status, 401);

  // A session with an old creation date cannot be extended past the cap.
  await prisma.authSession.updateMany({
    where: { userId, revokedAt: null }, data: { createdAt: new Date(Date.now() - 91 * 86400000) }
  });
  saveSession(rotated);
  assert.equal((await call('/auth/refresh')).status, 401);
  assert.equal((await call('/auth/me', {}, 'GET')).status, 401);
});
