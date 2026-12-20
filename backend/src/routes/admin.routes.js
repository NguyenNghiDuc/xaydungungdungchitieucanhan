import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../config/prisma.js';
import { serialize } from '../utils/serialize.js';

const router = Router();

router.get('/dashboard', async (_req, res, next) => {
  try {
    const [users, activeUsers, lockedUsers, transactions, recentUsers] = await Promise.all([
      prisma.user.count(),
      prisma.user.count({ where: { status: 'active' } }),
      prisma.user.count({ where: { status: 'locked' } }),
      prisma.transaction.count(),
      prisma.user.findMany({
        select: { id: true, name: true, email: true, status: true, role: true, createdAt: true },
        orderBy: { createdAt: 'desc' },
        take: 8
      })
    ]);
    res.json({ users, activeUsers, lockedUsers, transactions, recentUsers });
  } catch (error) { next(error); }
});

router.get('/users', async (req, res, next) => {
  try {
    const query = z.object({
      search: z.string().trim().max(100).optional(),
      status: z.enum(['active', 'locked']).optional(),
      page: z.coerce.number().int().min(1).default(1),
      limit: z.coerce.number().int().min(1).max(100).default(25)
    }).parse(req.query);
    const where = {
      ...(query.status ? { status: query.status } : {}),
      ...(query.search ? { OR: [
        { name: { contains: query.search } },
        { email: { contains: query.search } }
      ] } : {})
    };
    const [items, total] = await Promise.all([
      prisma.user.findMany({
        where,
        select: { id: true, name: true, email: true, role: true, status: true, emailVerifiedAt: true, createdAt: true },
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.limit,
        take: query.limit
      }),
      prisma.user.count({ where })
    ]);
    res.json({ items, page: query.page, limit: query.limit, total });
  } catch (error) { next(error); }
});

router.get('/users/:id', async (req, res, next) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.params.id },
      select: {
        id: true, name: true, email: true, role: true, status: true,
        emailVerifiedAt: true, createdAt: true,
        _count: { select: { transactions: true, wallets: true, budgets: true, savingGoals: true } }
      }
    });
    if (!user) return res.status(404).json({ message: 'Người dùng không tồn tại' });
    res.json(user);
  } catch (error) { next(error); }
});

router.patch('/users/:id/status', async (req, res, next) => {
  try {
    const { status } = z.object({ status: z.enum(['active', 'locked']) }).strict().parse(req.body);
    if (req.params.id === req.userId && status === 'locked') {
      return res.status(400).json({ message: 'Không thể tự khóa tài khoản quản trị đang sử dụng' });
    }
    const user = await prisma.user.findUnique({ where: { id: req.params.id }, select: { id: true, status: true } });
    if (!user) return res.status(404).json({ message: 'Người dùng không tồn tại' });
    await prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: user.id }, data: { status } });
      if (status === 'locked') {
        await tx.authSession.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: new Date() } });
      }
      await tx.auditLog.create({
        data: {
          actorUserId: req.userId,
          action: status === 'locked' ? 'user.lock' : 'user.unlock',
          targetType: 'User',
          targetId: user.id,
          metadata: { previousStatus: user.status, status }
        }
      });
    });
    res.json({ id: user.id, status });
  } catch (error) { next(error); }
});

router.get('/default-categories', async (_req, res, next) => {
  try {
    res.json(serialize(await prisma.defaultCategory.findMany({ orderBy: [{ type: 'asc' }, { name: 'asc' }] })));
  } catch (error) { next(error); }
});

router.post('/default-categories', async (req, res, next) => {
  try {
    const data = z.object({
      name: z.string().trim().min(1).max(80),
      type: z.enum(['income', 'expense']),
      icon: z.string().trim().max(40).optional(),
      color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional()
    }).strict().parse(req.body);
    const category = await prisma.defaultCategory.create({ data });
    res.status(201).json(serialize(category));
  } catch (error) { next(error); }
});

router.put('/default-categories/:id', async (req, res, next) => {
  try {
    const data = z.object({
      name: z.string().trim().min(1).max(80).optional(),
      icon: z.string().trim().max(40).optional(),
      color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
      isActive: z.boolean().optional()
    }).strict().parse(req.body);
    const result = await prisma.defaultCategory.updateMany({ where: { id: req.params.id }, data });
    if (!result.count) return res.status(404).json({ message: 'Danh mục mặc định không tồn tại' });
    res.json(serialize(await prisma.defaultCategory.findUnique({ where: { id: req.params.id } })));
  } catch (error) { next(error); }
});

router.delete('/default-categories/:id', async (req, res, next) => {
  try {
    const result = await prisma.defaultCategory.updateMany({ where: { id: req.params.id }, data: { isActive: false } });
    if (!result.count) return res.status(404).json({ message: 'Danh mục mặc định không tồn tại' });
    res.status(204).end();
  } catch (error) { next(error); }
});

router.get('/audit-logs', async (req, res, next) => {
  try {
    const limit = z.coerce.number().int().min(1).max(100).default(50).parse(req.query.limit);
    const logs = await prisma.auditLog.findMany({
      include: { actor: { select: { id: true, name: true, email: true } } },
      orderBy: { createdAt: 'desc' },
      take: limit
    });
    res.json(serialize(logs));
  } catch (error) { next(error); }
});

router.get('/settings', async (_req, res, next) => {
  try {
    const item = await prisma.systemSetting.findUnique({ where: { key: 'ai.model' } });
    res.json({ aiModel: item?.value || process.env.OLLAMA_MODEL || 'qwen2.5:3b', aiUrl: process.env.OLLAMA_URL || 'http://localhost:11434' });
  } catch (error) { next(error); }
});

router.put('/settings', async (req, res, next) => {
  try {
    const { aiModel } = z.object({ aiModel: z.string().trim().min(1).max(100) }).strict().parse(req.body);
    const setting = await prisma.systemSetting.upsert({
      where: { key: 'ai.model' },
      create: { key: 'ai.model', value: aiModel },
      update: { value: aiModel }
    });
    await prisma.auditLog.create({
      data: { actorUserId: req.userId, action: 'system.ai-model.update', targetType: 'SystemSetting', targetId: setting.key }
    });
    res.json({ aiModel: setting.value });
  } catch (error) { next(error); }
});

router.post('/notifications', async (req, res, next) => {
  try {
    const { title, body } = z.object({
      title: z.string().trim().min(1).max(180),
      body: z.string().trim().min(1).max(1000)
    }).strict().parse(req.body);
    const users = await prisma.user.findMany({ where: { status: 'active' }, select: { id: true } });
    await prisma.notification.createMany({
      data: users.map((user) => ({ userId: user.id, kind: 'system', title, body }))
    });
    await prisma.auditLog.create({
      data: { actorUserId: req.userId, action: 'notification.broadcast', targetType: 'Notification', metadata: { recipients: users.length } }
    });
    res.status(201).json({ recipients: users.length });
  } catch (error) { next(error); }
});

export default router;
