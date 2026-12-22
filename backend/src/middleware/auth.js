import jwt from 'jsonwebtoken';
import { prisma } from '../config/prisma.js';

export async function authRequired(req, res, next) {
  const token = req.headers.authorization?.replace(/^Bearer\s+/i, '');
  if (!token) return res.status(401).json({ message: 'Chưa đăng nhập' });

  let payload;
  try {
    payload = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] });
  } catch {
    return res.status(401).json({ message: 'Phiên đăng nhập không hợp lệ' });
  }
  if (typeof payload === 'string' || typeof payload.sub !== 'string' || typeof payload.sid !== 'string') {
    return res.status(401).json({ message: 'Phiên đăng nhập không hợp lệ' });
  }
  try {
    const user = await prisma.user.findFirst({
      where: {
        id: payload.sub,
        status: 'active',
        sessions: { some: { id: payload.sid, revokedAt: null, expiresAt: { gt: new Date() } } }
      },
      select: { id: true, role: true }
    });
    if (!user) return res.status(401).json({ message: 'Phiên đăng nhập đã hết hạn hoặc bị thu hồi' });
    req.userId = payload.sub;
    req.sessionId = payload.sid;
    req.userRole = user.role;
    next();
  } catch (error) {
    next(error);
  }
}

export function adminRequired(req, res, next) {
  if (req.userRole !== 'admin') return res.status(403).json({ message: 'Bạn không có quyền quản trị' });
  next();
}

