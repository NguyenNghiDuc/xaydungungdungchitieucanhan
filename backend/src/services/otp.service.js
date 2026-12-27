import crypto from 'node:crypto';
import { prisma } from '../config/prisma.js';
import { sendOtpEmail } from './email.service.js';

function otpDigest(recordId, purpose, code) {
  return crypto.createHmac('sha256', process.env.JWT_SECRET)
    .update(JSON.stringify(['safespend-otp-v1', recordId, purpose, code])).digest('hex');
}

export async function createOtp(user, modelName, subject, purpose = modelName) {
  const code = String(crypto.randomInt(100000, 1000000));
  const id = crypto.randomUUID();
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000);
  await prisma.$transaction(async tx => {
    // Serialize issuance per user, including concurrent resend requests.
    await tx.$queryRaw`SELECT id FROM User WHERE id = ${user.id} FOR UPDATE`;
    const model = tx[modelName];
    await model.updateMany({ where: { userId: user.id, usedAt: null }, data: { usedAt: new Date() } });
    await model.create({ data: { id, userId: user.id, codeHash: otpDigest(id, purpose, code), expiresAt } });
  });
  try {
    await sendOtpEmail({ to: user.email, subject, code });
  } catch {
    throw Object.assign(new Error('Chưa gửi được email. Vui lòng thử lại sau.'), { status: 503 });
  }
  return id;
}

export async function consumeOtp(userId, modelName, code, purpose = modelName, id) {
  const model = prisma[modelName];
  const active = { userId, usedAt: null, attempts: { lt: 5 } };
  const record = await model.findFirst({
    where: { ...active, id, expiresAt: { gt: new Date() } },
    orderBy: { createdAt: 'desc' }
  });
  if (!record) return false;
  const valid = crypto.timingSafeEqual(
    Buffer.from(record.codeHash, 'hex'), Buffer.from(otpDigest(record.id, purpose, code), 'hex')
  );
  // One conditional write decides which request consumes the code.
  const result = await model.updateMany({
    where: { ...active, id: record.id, expiresAt: { gt: new Date() } },
    data: valid ? { usedAt: new Date() } : { attempts: { increment: 1 } }
  });
  return valid && result.count === 1;
}
