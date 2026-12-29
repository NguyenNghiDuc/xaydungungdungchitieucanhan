import { securityPartFiveRoutes } from './security-part-five.routes.js';
import { consumeTotpLogin, factorCodeSchema } from '../services/authenticator.js';
import { googleEnabled, issueNonce, verifyGoogle } from '../services/google.js';
import { Router } from 'express';
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import fs from 'node:fs';
import multer from 'multer';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { prisma } from '../config/prisma.js';
import { authRequired, verifiedEmailRequired } from '../middleware/auth.js';
import { serialize } from '../utils/serialize.js';
import { DEFAULT_CATEGORIES } from '../utils/defaults.js';
import { createOtp, consumeOtp } from '../services/otp.service.js';
import { loginLimit, sendLimit, verifyLimit } from '../middleware/auth-limits.js';
import { idleWindow, maxLifetime, readRefreshCookie, clearRefreshCookie, sendSession } from '../services/web-session.js';
import { sendPushToUser } from '../services/push.service.js';

const router = Router();
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const avatarDirectory = path.resolve(__dirname, '../../uploads/avatars');
fs.mkdirSync(avatarDirectory, { recursive: true });

const avatarUpload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, callback) => callback(null, avatarDirectory),
    filename: (_req, file, callback) => callback(null, `${crypto.randomUUID()}${path.extname(file.originalname).toLowerCase()}`)
  }),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, callback) => callback(null, ['image/jpeg', 'image/png', 'image/webp'].includes(file.mimetype))
});

const refreshHash = (token) => crypto.createHash('sha256').update(token).digest('hex');
const userShape = (user) => ({ googleLinked: Boolean(user.googleSub), id: user.id, name: user.name, email: user.email, avatar: user.avatar, phoneNumber: user.phoneNumber, role: user.role, emailVerifiedAt: user.emailVerifiedAt, twoFactorEnabled: Boolean(user.twoFactorEnabled), totpEnabled: Boolean(user.totpEnabled) });

function createAccessToken(user, sessionId) {
  return jwt.sign({ sub: user.id, sid: sessionId }, process.env.JWT_SECRET, {
    expiresIn: process.env.JWT_ACCESS_EXPIRES_IN || '15m',
    algorithm: 'HS256'
  });
}

async function createSession(user, req, { detectNewDevice = false } = {}) {
  const userAgent = req.get('user-agent')?.slice(0, 500) || null;
  const ipAddress = req.ip?.slice(0, 64) || null;
  const historySince = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);
  const [previousSessions, previousLogins] = detectNewDevice ? await Promise.all([
    prisma.authSession.findMany({
      where: { userId: user.id, revokedAt: null, expiresAt: { gt: new Date() } },
      select: { userAgent: true, ipAddress: true }, orderBy: { createdAt: 'desc' }, take: 30
    }),
    prisma.auditLog.findMany({
      where: { actorUserId: user.id, action: { in: ['security.login', 'security.new_device_login', 'security.new_ip_login', 'security.unusual_login_time'] }, createdAt: { gte: historySince } },
      select: { metadata: true, createdAt: true }, orderBy: { createdAt: 'desc' }, take: 100
    })
  ]) : [[], []];
  const knownUserAgents = [...previousSessions.map((item) => item.userAgent), ...previousLogins.map((item) => item.metadata?.userAgent)].filter(Boolean);
  const knownIps = [...previousSessions.map((item) => item.ipAddress), ...previousLogins.map((item) => item.metadata?.ipAddress)].filter(Boolean);
  const isNewDevice = detectNewDevice && knownUserAgents.length > 0 && !knownUserAgents.includes(userAgent);
  const isNewIp = detectNewDevice && Boolean(ipAddress) && knownIps.length > 0 && !knownIps.includes(ipAddress);
  const currentUtcHour = new Date().getUTCHours();
  const unusualLoginTime = detectNewDevice && previousLogins.length >= 5 &&
    !previousLogins.some((item) => new Date(item.createdAt).getUTCHours() === currentUtcHour);

  const refreshToken = crypto.randomBytes(48).toString('base64url');
  const expiresAt = new Date(Date.now() + idleWindow);
  const session = await prisma.authSession.create({
    data: {
      userId: user.id,
      refreshTokenHash: refreshHash(refreshToken),
      expiresAt,
      userAgent,
      ipAddress
    }
  });
  if (detectNewDevice) {
    const loginMetadata = { userAgent, ipAddress, newDevice: isNewDevice, newIp: Boolean(isNewIp), unusualLoginTime, loginHourUtc: currentUtcHour };
    await prisma.auditLog.create({ data: {
      actorUserId: user.id, action: isNewDevice ? 'security.new_device_login' : isNewIp ? 'security.new_ip_login' : 'security.login',
      targetType: 'auth_session', targetId: session.id, metadata: loginMetadata
    } });
    if (unusualLoginTime) await prisma.auditLog.create({ data: {
      actorUserId: user.id, action: 'security.unusual_login_time', targetType: 'auth_session', targetId: session.id, metadata: loginMetadata
    } });
    if (isNewDevice || isNewIp || unusualLoginTime) {
      const fingerprint = crypto.createHash('sha256').update((userAgent || 'unknown') + '|' + (ipAddress || 'unknown')).digest('hex').slice(0, 24);
      const title = isNewDevice ? 'Đăng nhập từ thiết bị mới' : isNewIp ? 'Đăng nhập từ IP mới' : 'Đăng nhập vào khung giờ bất thường';
      const reasons = [isNewDevice ? 'thiết bị/trình duyệt mới' : null, isNewIp ? 'IP chưa ghi nhận trong 90 ngày' : null, unusualLoginTime ? 'khung giờ UTC chưa xuất hiện trong lịch sử' : null].filter(Boolean).join(', ');
      const body = 'SafeSpend phát hiện ' + reasons + '. IP: ' + (ipAddress || 'không xác định') + '. Nếu không phải bạn, hãy đổi mật khẩu và thu hồi phiên lạ.';
      const created = await prisma.notification.createMany({ data: [{
        userId: user.id, kind: 'system', title, body,
        dedupeKey: `security-login-anomaly:${user.id}:${fingerprint}:${new Date().toISOString().slice(0, 10)}`
      }], skipDuplicates: true });
      if (created.count) sendPushToUser(prisma, { userId: user.id, title, body, data: { kind: 'security' } })
        .catch((error) => console.error('Security push failed:', error.message));
    }
  }
  const accessToken = createAccessToken(user, session.id);
  return { token: accessToken, accessToken, refreshToken, expiresAt, user: serialize(userShape(user)) };
}

async function sendEmailVerification(user) {
  await createOtp(user, 'emailVerificationCode', 'Xác thực email SafeSpend');
}

function createAccount(fields) {
  return prisma.$transaction(async (tx) => {
    const created = await tx.user.create({ data: fields });
    await tx.wallet.create({ data: { userId: created.id, name: 'Ví chính', type: 'cash', balance: 0 } });
    const defaults = await tx.defaultCategory.findMany({ where: { isActive: true } });
    const categories = defaults.length ? defaults : DEFAULT_CATEGORIES;
    await tx.category.createMany({
      data: categories.map((category) => ({
        userId: created.id,
        name: category.name,
        type: category.type,
        icon: category.icon,
        color: category.color,
        isDefault: true
      }))
    });
    return created;
  });
}

async function finishLogin(user, req, res, next) {
  if (user.status !== 'active') return res.status(403).json({ message: 'Tài khoản đã bị khóa' });
  if (user.totpEnabled) {
    const record = await prisma.$transaction(async tx=>{
      await tx.$queryRaw`SELECT id FROM User WHERE id = ${user.id} FOR UPDATE`;
      await tx.securityChallenge.updateMany({where:{userId:user.id,purpose:'totp-login',usedAt:null},data:{usedAt:new Date()}});
      return tx.securityChallenge.create({data:{userId:user.id,purpose:'totp-login',challenge:crypto.randomBytes(32).toString('base64url'),expiresAt:new Date(Date.now()+10*60000)}});
    });
    const challengeToken = jwt.sign({sub:user.id,purpose:'totp_login',jti:record.id},process.env.JWT_SECRET,{expiresIn:'10m',algorithm:'HS256'});
    return res.json({requiresTwoFactor:true,method:'totp',challengeToken,message:'Nhập mã từ ứng dụng Authenticator hoặc mã khôi phục.'});
  }
  if (user.twoFactorEnabled) {
    return sendLimit(req, res, error => {
      if (error) return next(error);
      sendLoginChallenge(user, res).catch(next);
    });
  }
  sendSession(req, res, await createSession(user, req, { detectNewDevice: true }));
}

router.use(securityPartFiveRoutes(finishLogin));

router.post('/google/nonce', googleEnabled, issueNonce);
router.post('/google/link', googleEnabled, authRequired, verifiedEmailRequired, loginLimit, verifyGoogle, async (req, res, next) => {
  try {
    const result = await prisma.user.updateMany({
      where: { id: req.userId, email: req.google.email, googleSub: null },
      data: { googleSub: req.google.googleSub }
    });
    if (!result.count) return res.status(409).json({ message: 'Hãy chọn cùng email với tài khoản chưa liên kết.' });
    res.json({ googleLinked: true });
  } catch (error) { next(error); }
});

router.post('/google', googleEnabled, loginLimit, verifyGoogle, async (req, res, next) => {
  try {
    const { googleSub, email } = req.google;
    let user = await prisma.user.findUnique({ where: { googleSub } });
    if (!user) {
      if (await prisma.user.findUnique({ where: { email } })) {
        return res.status(409).json({ message: 'Email đã đăng ký. Hãy đăng nhập bằng mật khẩu rồi liên kết Google trong Cài đặt.' });
      }
      const password = await bcrypt.hash(crypto.randomBytes(32).toString('hex'), 12);
      user = await createAccount({ ...req.google, password, emailVerifiedAt: new Date() });
    }
    if (user.email !== email) return res.status(403).json({ message: 'Email Google đã thay đổi. Hãy dùng mật khẩu SafeSpend.' });
    return await finishLogin(user, req, res, next);
  } catch (error) { next(error); }
});

router.post('/register', sendLimit, async (req, res, next) => {
  try {
    const data = z.object({
      name: z.string().trim().min(2).max(100),
      email: z.string().email().max(254),
      password: z.string().min(8).max(128)
    }).strict().parse(req.body);
    const email = data.email.toLowerCase();
    if (await prisma.user.findUnique({ where: { email } })) {
      return res.status(409).json({ message: 'Email đã được sử dụng' });
    }
    const password = await bcrypt.hash(data.password, 12);
    const user = await createAccount({ name: data.name, email, password });
    let verificationSent = true;
    try { await sendEmailVerification(user); }
    catch (error) {
      if (error.status !== 503) throw error;
      // The account has already been committed. Let the user retry delivery
      // from the verification screen instead of registering a second time.
      verificationSent = false;
    }
    const session = await createSession(user, req);
    sendSession(req, res.status(201), { ...session, emailVerificationRequired: true, verificationSent });
  } catch (error) {
    if (error instanceof z.ZodError) return res.status(400).json({ message: error.issues[0]?.message || 'Dữ liệu không hợp lệ' });
    next(error);
  }
});

async function sendLoginChallenge(user, res) {
  const jti = await createOtp(user, 'twoFactorCode', 'Mã xác thực đăng nhập SafeSpend', 'login');
  const challengeToken = jwt.sign({ sub: user.id, purpose: 'two_factor_login', jti }, process.env.JWT_SECRET, {
    expiresIn: '10m', algorithm: 'HS256'
  });
  return res.json({ requiresTwoFactor: true, challengeToken, message: 'Mã xác thực đã được gửi tới email của bạn.' });
}

async function challengeUser(challengeToken) {
  let payload;
  try { payload = jwt.verify(challengeToken, process.env.JWT_SECRET, { algorithms: ['HS256'] }); }
  catch { return null; }
  if (payload.purpose !== 'two_factor_login' || typeof payload.sub !== 'string' || typeof payload.jti !== 'string') return null;
  const user = await prisma.user.findUnique({ where: { id: payload.sub } });
  if (user?.status !== 'active' || !user.twoFactorEnabled || user.totpEnabled) return null;
  return { user, id: payload.jti };
}

router.post('/login/2fa/resend', sendLimit, async (req, res, next) => {
  try {
    const { challengeToken } = z.object({ challengeToken: z.string().min(20) }).strict().parse(req.body);
    const challenge = await challengeUser(challengeToken);
    if (challenge) {
      const used = await prisma.twoFactorCode.updateMany({
        where: { id: challenge.id, userId: challenge.user.id, usedAt: null, expiresAt: { gt: new Date() } },
        data: { usedAt: new Date() }
      });
      if (used.count === 1) return await sendLoginChallenge(challenge.user, res);
    }
    res.status(401).json({ message: 'Phiên xác thực đã hết hạn. Hãy đăng nhập lại.' });
  } catch (error) { next(error); }
});

router.post('/login', loginLimit, async (req, res, next) => {
  try {
    const data = z.object({ email: z.string().email(), password: z.string().min(1) }).strict().parse(req.body);
    const user = await prisma.user.findUnique({ where: { email: data.email.toLowerCase() } });
    if (!user || !(await bcrypt.compare(data.password, user.password))) {
      if (user) {
        const now = new Date();
        const recentFailures = await prisma.auditLog.count({
          where: { actorUserId: user.id, action: 'security.login_failed', createdAt: { gte: new Date(now.getTime() - 15 * 60 * 1000) } }
        });
        await prisma.auditLog.create({ data: {
          actorUserId: user.id, action: 'security.login_failed', targetType: 'user', targetId: user.id,
          metadata: { ipAddress: req.ip?.slice(0, 64) || null, userAgent: req.get('user-agent')?.slice(0, 500) || null }
        } });
        if (recentFailures + 1 === 5 || (recentFailures + 1) % 10 === 0) {
          const windowKey = Math.floor(now.getTime() / (15 * 60 * 1000));
          const created = await prisma.notification.createMany({ data: [{
            userId: user.id, kind: 'system', title: 'Cảnh báo nhiều lần đăng nhập thất bại',
            body: 'Tài khoản vừa có ' + (recentFailures + 1) + ' lần đăng nhập sai trong khoảng 15 phút. Nếu không phải bạn, hãy đổi mật khẩu và kiểm tra phiên đăng nhập.',
            dedupeKey: 'security-login-failures:' + user.id + ':' + windowKey
          }], skipDuplicates: true });
          if (created.count) sendPushToUser(prisma, { userId: user.id, title: 'Nhiều lần đăng nhập thất bại', body: 'Tài khoản có nhiều lần nhập sai mật khẩu trong 15 phút. Hãy kiểm tra bảo mật.', data: { kind: 'security' } }).catch((error) => console.error('Security push failed:', error.message));
        }
      }
      return res.status(401).json({ message: 'Email hoặc mật khẩu không đúng' });
    }
    return await finishLogin(user, req, res, next);
  } catch (error) {
    if (error instanceof z.ZodError) return res.status(400).json({ message: 'Dữ liệu không hợp lệ' });
    next(error);
  }
});

router.post('/login/2fa/verify', verifyLimit, async (req, res, next) => {
  try {
    const { challengeToken, code } = z.object({
      challengeToken: z.string().min(20),
      code: factorCodeSchema
    }).strict().parse(req.body);
    let payload;
    try { payload = jwt.verify(challengeToken, process.env.JWT_SECRET, { algorithms: ['HS256'] }); } catch {}
    if (payload?.purpose === 'totp_login' && typeof payload.sub === 'string' && typeof payload.jti === 'string') {
      if (!await consumeTotpLogin(payload.jti,payload.sub,code)) return res.status(400).json({message:'Mã Authenticator hoặc mã khôi phục sai, hết hạn, đã dùng hoặc vượt quá số lần thử.'});
      const user = await prisma.user.findUnique({where:{id:payload.sub}});
      if (!user || user.status !== 'active' || !user.totpEnabled) return res.status(401).json({message:'Phiên xác thực đã thay đổi.'});
      return sendSession(req,res,await createSession(user,req,{detectNewDevice:true}));
    }
    if (!/^\d{6}$/.test(code)) return res.status(400).json({message:'Mã email phải có 6 số.'});
    const challenge = await challengeUser(challengeToken);
    if (!challenge) return res.status(401).json({ message: 'Phiên xác thực đã hết hạn. Hãy đăng nhập lại.' });
    const { user, id } = challenge;
    if (!(await consumeOtp(user.id, 'twoFactorCode', code, 'login', id))) {
      return res.status(400).json({ message: 'Mã OTP không hợp lệ, đã hết hạn hoặc vượt quá số lần thử' });
    }
    sendSession(req, res, await createSession(user, req, { detectNewDevice: true }));
  } catch (error) {
    if (error instanceof z.ZodError) return res.status(400).json({ message: 'Mã xác thực không hợp lệ' });
    next(error);
  }
});

router.post('/security/2fa/request', authRequired, verifiedEmailRequired, sendLimit, async (req, res, next) => {
  try {
    const { currentPassword, action } = z.object({
      currentPassword: z.string().min(1),
      action: z.enum(['enable', 'disable'])
    }).strict().parse(req.body);
    const user = await prisma.user.findUnique({ where: { id: req.userId } });
    if (!user || !(await bcrypt.compare(currentPassword, user.password))) {
      return res.status(400).json({ message: 'Mật khẩu hiện tại không đúng' });
    }
    if ((action === 'enable' && user.twoFactorEnabled) || (action === 'disable' && !user.twoFactorEnabled)) {
      return res.status(409).json({ message: 'Trạng thái xác thực hai bước đã thay đổi' });
    }
    await createOtp(user, 'twoFactorCode', action === 'enable' ? 'Bật xác thực hai bước SafeSpend' : 'Tắt xác thực hai bước SafeSpend', `settings:${action}:${req.sessionId}`);
    res.json({ message: 'Mã OTP đã được gửi tới email tài khoản.' });
  } catch (error) {
    if (error instanceof z.ZodError) return res.status(400).json({ message: 'Thông tin xác thực không hợp lệ' });
    next(error);
  }
});

router.post('/security/2fa/verify', authRequired, verifiedEmailRequired, verifyLimit, async (req, res, next) => {
  try {
    const { code, action } = z.object({
      code: z.string().regex(/^\d{6}$/),
      action: z.enum(['enable', 'disable'])
    }).strict().parse(req.body);
    const user = await prisma.user.findUnique({ where: { id: req.userId } });
    if (!user || (action === 'enable' && user.twoFactorEnabled) || (action === 'disable' && !user.twoFactorEnabled)) {
      return res.status(409).json({ message: 'Trạng thái xác thực hai bước đã thay đổi' });
    }
    if (!(await consumeOtp(user.id, 'twoFactorCode', code, `settings:${action}:${req.sessionId}`))) {
      return res.status(400).json({ message: 'Mã OTP không hợp lệ, đã hết hạn hoặc vượt quá số lần thử' });
    }
    await prisma.$transaction([
      prisma.user.update({ where: { id: user.id }, data: { twoFactorEnabled: action === 'enable' } }),
      prisma.auditLog.create({ data: {
        actorUserId: user.id, action: action === 'enable' ? 'security.two_factor_enabled' : 'security.two_factor_disabled',
        targetType: 'user', targetId: user.id, metadata: { method: 'email_otp' }
      } }),
      prisma.notification.create({ data: {
        userId: user.id, kind: 'system',
        title: action === 'enable' ? 'Đã bật xác thực hai bước' : 'Đã tắt xác thực hai bước',
        body: action === 'enable'
          ? 'Tài khoản hiện yêu cầu mã OTP email khi đăng nhập.'
          : 'Xác thực hai bước đã bị tắt. Nếu không phải bạn, hãy đổi mật khẩu và kiểm tra thiết bị.'
      } })
    ]);
    res.json({ message: action === 'enable' ? 'Đã bật xác thực hai bước' : 'Đã tắt xác thực hai bước', twoFactorEnabled: action === 'enable' });
  } catch (error) {
    if (error instanceof z.ZodError) return res.status(400).json({ message: 'Mã xác thực không hợp lệ' });
    next(error);
  }
});

router.post('/refresh', async (req, res, next) => {
  try {
    const refreshToken = req.webSession ? readRefreshCookie(req)
      : z.object({ refreshToken: z.string().min(32) }).strict().parse(req.body).refreshToken;
    if (!refreshToken) return res.status(401).json({ message: 'Chưa đăng nhập' });
    const session = await prisma.authSession.findUnique({
      where: { refreshTokenHash: refreshHash(refreshToken) },
      include: { user: true }
    });
    if (!session || session.revokedAt || session.expiresAt <= new Date() ||
        session.createdAt.getTime() + maxLifetime <= Date.now() || session.user.status !== 'active') {
      return res.status(401).json({ message: 'Refresh token không hợp lệ hoặc đã hết hạn' });
    }
    const expiresAt = new Date(Math.min(Date.now() + idleWindow, session.createdAt.getTime() + maxLifetime));
    const nextRefreshToken = crypto.randomBytes(48).toString('base64url');
    const updated = await prisma.authSession.updateMany({
      where: { id: session.id, refreshTokenHash: session.refreshTokenHash, revokedAt: null, expiresAt: { gt: new Date() } },
      data: { refreshTokenHash: refreshHash(nextRefreshToken), expiresAt }
    });
    if (!updated.count) return res.status(401).json({ message: 'Refresh token đã được sử dụng hoặc bị thu hồi' });
    const accessToken = createAccessToken(session.user, session.id);
    sendSession(req, res, { token: accessToken, accessToken, expiresAt, refreshToken: nextRefreshToken, user: serialize(userShape(session.user)) });
  } catch (error) {
    if (error instanceof z.ZodError) return res.status(400).json({ message: 'Dữ liệu không hợp lệ' });
    next(error);
  }
});

router.post('/logout', authRequired, async (req, res, next) => {
  try {
    await prisma.authSession.updateMany({ where: { id: req.sessionId, userId: req.userId, revokedAt: null }, data: { revokedAt: new Date() } });
    clearRefreshCookie(req, res);
    res.status(204).end();
  } catch (error) { next(error); }
});

router.get('/security/risk', authRequired, async (req, res, next) => {
  try {
    const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const since30d = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const since90d = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);
    const [failures, recentEvents, loginHistory] = await Promise.all([
      prisma.auditLog.findMany({ where: { actorUserId: req.userId, action: 'security.login_failed', createdAt: { gte: since24h } }, select: { metadata: true, createdAt: true }, orderBy: { createdAt: 'desc' }, take: 200 }),
      prisma.auditLog.findMany({ where: { actorUserId: req.userId, action: { in: ['security.new_device_login', 'security.new_ip_login'] }, createdAt: { gte: since30d } }, select: { action: true, createdAt: true }, orderBy: { createdAt: 'desc' }, take: 100 }),
      prisma.auditLog.findMany({ where: { actorUserId: req.userId, action: { in: ['security.login', 'security.new_device_login', 'security.new_ip_login'] }, createdAt: { gte: since90d } }, select: { action: true, metadata: true, createdAt: true }, orderBy: { createdAt: 'desc' }, take: 100 })
    ]);
    const failureIps = [...new Set(failures.map((item) => item.metadata?.ipAddress).filter(Boolean))];
    const latestLogin = loginHistory[0] || null;
    const priorLoginHours = loginHistory.slice(1).map((item) => new Date(item.createdAt).getUTCHours());
    const usualLoginHoursUtc = [...new Set(priorLoginHours)].sort((a, b) => a - b);
    const latestLoginHourUtc = latestLogin ? new Date(latestLogin.createdAt).getUTCHours() : null;
    const unusualLoginTime = Boolean(latestLogin && priorLoginHours.length >= 5 && !priorLoginHours.includes(latestLoginHourUtc));
    const unusualTimeEvents = await prisma.auditLog.count({ where: { actorUserId: req.userId, action: 'security.unusual_login_time', createdAt: { gte: since30d } } });
    const unfamiliarIpEvents = recentEvents.filter((event) => event.action === 'security.new_ip_login').length;
    const highRisk = failures.length >= 5 || failureIps.length >= 3 || (unusualLoginTime && unfamiliarIpEvents > 0);
    const signals = [
      ...(failures.length ? [{ code: 'failed_attempts', count: failures.length, severity: failures.length >= 5 ? 'high' : 'medium' }] : []),
      ...(failureIps.length >= 2 ? [{ code: 'multiple_failure_ips', count: failureIps.length, severity: failureIps.length >= 3 ? 'high' : 'medium' }] : []),
      ...(recentEvents.length ? [{ code: 'unfamiliar_device_or_ip', count: recentEvents.length, severity: 'medium' }] : []),
      ...(unusualLoginTime ? [{ code: 'unusual_login_time_utc', hourUtc: latestLoginHourUtc, severity: 'medium' }] : [])
    ];
    res.json({
      failedAttempts24h: failures.length, distinctFailureIps24h: failureIps.length,
      unfamiliarLogins30d: recentEvents.length, unusualTimeEvents30d: unusualTimeEvents,
      unusualLoginTime, latestLoginHourUtc, usualLoginHoursUtc, loginHistoryDays: 90,
      signals, highRisk,
      level: highRisk ? 'warning' : signals.length ? 'review' : 'normal',
      latestFailureAt: failures[0]?.createdAt || null,
      message: highRisk ? 'Có nhiều tín hiệu bất thường về đăng nhập. Hãy kiểm tra lịch sử và thiết bị; SafeSpend không tự khóa tài khoản.' : signals.length ? 'Có tín hiệu cần kiểm tra. IP và giờ UTC có thể thay đổi theo mạng hoặc lịch sinh hoạt.' : 'Chưa phát hiện dấu hiệu đăng nhập rủi ro theo các quy tắc hiện tại.'
    });
  } catch (error) { next(error); }
});
router.get('/security/activity', authRequired, async (req, res, next) => {
  try {
    const events = await prisma.auditLog.findMany({
      where: { actorUserId: req.userId, action: { startsWith: 'security.' } },
      select: { id: true, action: true, targetId: true, metadata: true, createdAt: true },
      orderBy: { createdAt: 'desc' }, take: 30
    });
    res.json(events.map((event) => ({
      id: event.id, action: event.action, createdAt: event.createdAt,
      ipAddress: event.metadata?.ipAddress || null,
      userAgent: event.metadata?.userAgent || null,
      newDevice: Boolean(event.metadata?.newDevice), newIp: Boolean(event.metadata?.newIp),
      unusualLoginTime: Boolean(event.metadata?.unusualLoginTime), failed: event.action === 'security.login_failed',
      current: event.targetId === req.sessionId
    })));
  } catch (error) { next(error); }
});

router.get('/sessions', authRequired, async (req, res, next) => {
  try {
    const sessions = await prisma.authSession.findMany({
      where: { userId: req.userId, revokedAt: null, expiresAt: { gt: new Date() } },
      select: { id: true, userAgent: true, ipAddress: true, createdAt: true, expiresAt: true },
      orderBy: { createdAt: 'desc' }
    });
    res.json(sessions.map((session) => ({ ...session, current: session.id === req.sessionId })));
  } catch (error) { next(error); }
});

router.delete('/sessions/:id', authRequired, async (req, res, next) => {
  try {
    const session = await prisma.authSession.findFirst({
      where: { id: req.params.id, userId: req.userId, revokedAt: null },
      select: { id: true }
    });
    if (!session) return res.status(404).json({ message: 'Phiên đăng nhập không tồn tại' });
    await prisma.$transaction([
      prisma.authSession.update({ where: { id: session.id }, data: { revokedAt: new Date() } }),
      prisma.auditLog.create({ data: {
        actorUserId: req.userId, action: 'security.session_revoked', targetType: 'auth_session', targetId: session.id,
        metadata: { byCurrentSession: true, revokedCurrent: session.id === req.sessionId }
      } })
    ]);
    res.status(204).end();
  } catch (error) { next(error); }
});

router.post('/sessions/revoke-others', authRequired, async (req, res, next) => {
  try {
    const now = new Date();
    const result = await prisma.$transaction(async (tx) => {
      const revoked = await tx.authSession.updateMany({
        where: { userId: req.userId, id: { not: req.sessionId }, revokedAt: null, expiresAt: { gt: now } },
        data: { revokedAt: now }
      });
      await tx.auditLog.create({ data: {
        actorUserId: req.userId, action: 'security.sessions_revoked_others',
        targetType: 'auth_session', targetId: req.sessionId,
        metadata: { revokedSessions: revoked.count }
      } });
      return revoked;
    });
    res.json({ message: 'Đã đăng xuất các thiết bị khác', revokedSessions: result.count });
  } catch (error) { next(error); }
});

router.get('/me', authRequired, async (req, res, next) => {
  try {
    const user = await prisma.user.findUnique({ where: { id: req.userId }, select: { id: true, name: true, email: true, avatar: true, phoneNumber: true, role: true, emailVerifiedAt: true, twoFactorEnabled: true, totpEnabled: true, createdAt: true } });
    res.json(serialize(user));
  } catch (error) { next(error); }
});

router.put('/me', authRequired, async (req, res, next) => {
  try {
    const phoneSchema = z.string().trim().max(20).refine((value) => value === '' || /^(?:\+84|0)(?:3|5|7|8|9)\d{8}$/.test(value), 'Số điện thoại Việt Nam không hợp lệ').transform((value) => value || null);
    const data = z.object({
      name: z.string().trim().min(2).max(100),
      phoneNumber: phoneSchema.optional()
    }).strict().parse(req.body);
    const previous = await prisma.user.findUnique({ where: { id: req.userId }, select: { name: true, phoneNumber: true } });
    const user = await prisma.user.update({
      where: { id: req.userId },
      data,
      select: { id: true, name: true, email: true, avatar: true, phoneNumber: true, role: true, emailVerifiedAt: true }
    });
    const changedFields = [];
    if (previous?.name !== user.name) changedFields.push('name');
    if (previous?.phoneNumber !== user.phoneNumber) changedFields.push('phoneNumber');
    if (changedFields.length) {
      await prisma.auditLog.create({ data: {
        actorUserId: req.userId, action: 'security.profile_updated', targetType: 'user', targetId: req.userId,
        metadata: { changedFields }
      } });
    }
    res.json(serialize(user));
  } catch (error) {
    if (error instanceof z.ZodError) return res.status(400).json({ message: 'Tên hoặc số điện thoại không hợp lệ. Số điện thoại Việt Nam gồm 10 số hoặc bắt đầu bằng +84.' });
    next(error);
  }
});

router.post('/me/avatar', authRequired, avatarUpload.single('avatar'), async (req, res, next) => {
  try {
    if (!req.file) return res.status(400).json({ message: 'Ảnh phải là JPEG, PNG hoặc WebP và không quá 5MB' });
    const previous = await prisma.user.findUnique({ where: { id: req.userId }, select: { avatar: true } });
    const avatar = `/api/auth/me/avatar/${req.file.filename}`;
    await prisma.user.update({ where: { id: req.userId }, data: { avatar } });
    if (previous?.avatar) {
      const avatarPrefix = '/api/auth/me/avatar/';
      const previousFile = previous.avatar.startsWith(avatarPrefix) ? previous.avatar.slice(avatarPrefix.length) : '';
      if (previousFile && path.basename(previousFile) === previousFile) {
        await fs.promises.rm(path.join(avatarDirectory, previousFile), { force: true });
      }
    }
    res.status(201).json({ avatar });
  } catch (error) {
    if (req.file?.path) await fs.promises.rm(req.file.path, { force: true });
    next(error);
  }
});

router.get('/me/avatar/:filename', authRequired, async (req, res, next) => {
  try {
    const user = await prisma.user.findUnique({ where: { id: req.userId }, select: { avatar: true } });
    if (!user?.avatar || path.basename(user.avatar) !== req.params.filename) {
      return res.status(404).json({ message: 'Ảnh hồ sơ không tồn tại' });
    }
    res.sendFile(path.join(avatarDirectory, req.params.filename), (error) => {
      if (error) next(error);
    });
  } catch (error) { next(error); }
});

router.post('/email/otp/request', authRequired, sendLimit, async (req, res, next) => {
  try {
    const user = await prisma.user.findUnique({ where: { id: req.userId } });
    if (!user.emailVerifiedAt) await sendEmailVerification(user);
    res.json({ message: 'Nếu email chưa xác thực, mã sẽ được gửi và có hiệu lực trong 10 phút.' });
  } catch (error) { next(error); }
});

router.post('/email/otp/verify', authRequired, verifyLimit, async (req, res, next) => {
  try {
    const { code } = z.object({ code: z.string().regex(/^\d{6}$/) }).strict().parse(req.body);
    const verified = await consumeOtp(req.userId, 'emailVerificationCode', code);
    if (!verified) return res.status(400).json({ message: 'Mã OTP không hợp lệ, đã hết hạn hoặc vượt quá số lần thử' });
    const emailVerifiedAt = new Date();
    await prisma.user.update({ where: { id: req.userId }, data: { emailVerifiedAt } });
    res.json({ message: 'Email đã được xác thực', emailVerifiedAt });
  } catch (error) {
    if (error instanceof z.ZodError) return res.status(400).json({ message: 'Mã OTP phải gồm 6 chữ số' });
    next(error);
  }
});

router.post('/forgot-password', sendLimit, async (req, res, next) => {
  try {
    const { email } = z.object({ email: z.string().email() }).strict().parse(req.body);
    const user = await prisma.user.findUnique({ where: { email: email.toLowerCase() } });
    if (user?.status === 'active') await createOtp(user, 'passwordResetCode', 'Đặt lại mật khẩu SafeSpend');
    res.json({ message: 'Nếu email tồn tại, hướng dẫn đặt lại mật khẩu sẽ được gửi.' });
  } catch (error) {
    if (error instanceof z.ZodError) return res.status(400).json({ message: 'Email không hợp lệ' });
    next(error);
  }
});

router.post('/reset-password', verifyLimit, async (req, res, next) => {
  try {
    const data = z.object({
      email: z.string().email(),
      code: z.string().regex(/^\d{6}$/),
      password: z.string().min(8).max(128)
    }).strict().parse(req.body);
    const user = await prisma.user.findUnique({ where: { email: data.email.toLowerCase() } });
    if (!user || !(await consumeOtp(user.id, 'passwordResetCode', data.code))) {
      return res.status(400).json({ message: 'Mã OTP không hợp lệ, đã hết hạn hoặc vượt quá số lần thử' });
    }
    const password = await bcrypt.hash(data.password, 12);
    await prisma.$transaction([
      prisma.user.update({ where: { id: user.id }, data: { password } }),
      prisma.twoFactorCode.updateMany({ where: { userId: user.id, usedAt: null }, data: { usedAt: new Date() } }),
      prisma.securityStepCode.updateMany({where:{userId:user.id,usedAt:null},data:{usedAt:new Date()}}),
      prisma.securityChallenge.updateMany({where:{userId:user.id,usedAt:null},data:{usedAt:new Date()}}),
      prisma.totpAuthenticator.deleteMany({where:{userId:user.id,enabledAt:null}}),
      prisma.authSession.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: new Date() } }),
      prisma.auditLog.create({ data: {
        actorUserId: user.id, action: 'security.password_reset', targetType: 'user', targetId: user.id,
        metadata: { method: 'email_otp', sessionsRevoked: true }
      } })
    ]);
    await prisma.notification.create({ data: {
      userId: user.id, kind: 'system', title: 'Mật khẩu đã được đặt lại',
      body: 'Mật khẩu tài khoản vừa được đặt lại và tất cả phiên đăng nhập đã bị thu hồi. Nếu không phải bạn, hãy liên hệ hỗ trợ.'
    } });
    res.json({ message: 'Mật khẩu đã được đặt lại. Hãy đăng nhập lại.' });
  } catch (error) {
    if (error instanceof z.ZodError) return res.status(400).json({ message: 'Thông tin đặt lại mật khẩu không hợp lệ' });
    next(error);
  }
});

router.put('/password', authRequired, verifiedEmailRequired, async (req, res, next) => {
  try {
    const { currentPassword, newPassword } = z.object({
      currentPassword: z.string().min(1),
      newPassword: z.string().min(8).max(128)
    }).strict().parse(req.body);
    const user = await prisma.user.findUnique({ where: { id: req.userId } });
    if (!user || !(await bcrypt.compare(currentPassword, user.password))) {
      return res.status(400).json({ message: 'Mật khẩu hiện tại không đúng' });
    }
    const password = await bcrypt.hash(newPassword, 12);
    const revoked = await prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: user.id }, data: { password } });
      await tx.twoFactorCode.updateMany({ where: { userId: user.id, usedAt: null }, data: { usedAt: new Date() } });
      await tx.securityStepCode.updateMany({where:{userId:user.id,usedAt:null},data:{usedAt:new Date()}});
      await tx.securityChallenge.updateMany({where:{userId:user.id,usedAt:null},data:{usedAt:new Date()}});
      await tx.totpAuthenticator.deleteMany({where:{userId:user.id,enabledAt:null}});
      await tx.passwordResetCode.updateMany({ where: { userId: user.id, usedAt: null }, data: { usedAt: new Date() } });
      const result = await tx.authSession.updateMany({
        where: { userId: user.id, id: { not: req.sessionId }, revokedAt: null },
        data: { revokedAt: new Date() }
      });
      await tx.auditLog.create({ data: {
        actorUserId: user.id, action: 'security.password_changed', targetType: 'user', targetId: user.id,
        metadata: { sessionsRevoked: result.count }
      } });
      await tx.notification.create({ data: {
        userId: user.id, kind: 'system', title: 'Mật khẩu tài khoản đã thay đổi',
        body: 'Mật khẩu vừa được thay đổi. Tất cả phiên đăng nhập khác đã bị thu hồi; nếu không phải bạn, hãy kiểm tra tài khoản ngay.'
      } });
      return result;
    });
    res.json({ message: 'Đã đổi mật khẩu và đăng xuất các phiên khác', revokedSessions: revoked.count });
  } catch (error) {
    if (error instanceof z.ZodError) return res.status(400).json({ message: 'Thông tin đổi mật khẩu không hợp lệ' });
    next(error);
  }
});

router.delete('/me', authRequired, async (req, res, next) => {
  try {
    const { password } = z.object({ password: z.string().min(1) }).strict().parse(req.body);
    const user = await prisma.user.findUnique({ where: { id: req.userId } });
    if (!user || !(await bcrypt.compare(password, user.password))) {
      return res.status(400).json({ message: 'Mật khẩu không đúng' });
    }
    // Remove bills first because their payer references a member with ON DELETE RESTRICT.
    await prisma.$transaction([
      prisma.groupExpense.deleteMany({ where: { group: { ownerUserId: user.id } } }),
      prisma.user.delete({ where: { id: user.id } })
    ]);
    clearRefreshCookie(req, res);
    res.status(204).end();
  } catch (error) {
    if (error instanceof z.ZodError) return res.status(400).json({ message: 'Cần mật khẩu để xác nhận xóa tài khoản' });
    next(error);
  }
});

export default router;
