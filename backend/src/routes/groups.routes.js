import { verifiedEmailRequired } from '../middleware/auth.js';
import { Router } from 'express';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../config/prisma.js';
import { serialize } from '../utils/serialize.js';

const router = Router();
const amount = z.coerce.number().finite().positive().max(9_999_999_999_999.99);

const access = userId => ({ OR: [
  { ownerUserId: userId }, { members: { some: { userId, accepted: true } } }
] });

router.get('/expense-groups/invitations', verifiedEmailRequired, async (req, res, next) => {
  try {
    const invitations = await prisma.expenseGroupMember.findMany({
      where: { userId: req.userId, accepted: false },
      select: { id: true, role: true, name: true, group: { select: { isFamily: true, name: true, owner: { select: { name: true } } } } }
    });
    res.json(invitations);
  } catch (error) { next(error); }
});

router.patch('/expense-groups/:id/members/:memberId/role', verifiedEmailRequired, async (req, res, next) => {
  try {
    const { role } = z.object({ role: z.enum(['viewer', 'contributor', 'editor']) }).strict().parse(req.body);
    const result = await prisma.expenseGroupMember.updateMany({
      where: { id: req.params.memberId, groupId: req.params.id, group: { ownerUserId: req.userId, isFamily: true } },
      data: { role }
    });
    if (!result.count) return res.status(404).json({ message: 'Không tìm thấy thành viên trong gia đình của bạn.' });
    res.status(204).end();
  } catch (error) { next(error); }
});

router.post('/expense-groups/:id/members', verifiedEmailRequired, async (req, res, next) => {
  try {
    const { name } = z.object({ name: z.string().trim().min(1).max(80) }).strict().parse(req.body);
    await prisma.$transaction(async tx => {
      const group = await tx.expenseGroup.findFirst({
        where: { id: req.params.id, ownerUserId: req.userId, isFamily: true },
        include: { _count: { select: { members: true } } }
      });
      if (!group) throw Object.assign(new Error('Không tìm thấy ví gia đình.'), { status: 404 });
      if (group._count.members >= 30) throw Object.assign(new Error('Ví đã đủ 30 thành viên.'), { status: 409 });
      await tx.expenseGroupMember.create({ data: { groupId: group.id, name, role: 'viewer' } });
    }, { isolationLevel: 'Serializable' });
    res.status(204).end();
  } catch (error) { next(error); }
});

router.put('/expense-groups/:id/members/:memberId', verifiedEmailRequired, async (req, res, next) => {
  try {
    const { email } = z.object({ email: z.string().email().nullable() }).strict().parse(req.body);
    const where = { id: req.params.memberId, groupId: req.params.id, group: { ownerUserId: req.userId } };
    if (!await prisma.expenseGroupMember.findFirst({ where })) return res.sendStatus(404);
    let userId = null;
    if (email) {
      const user = await prisma.user.findFirst({
        where: { email: email.toLowerCase(), status: 'active', emailVerifiedAt: { not: null } }, select: { id: true }
      });
      if (!user || user.id === req.userId) return res.status(400).json({ message: 'Hãy nhập email đã xác thực của một người dùng khác.' });
      userId = user.id;
    }
    const result = await prisma.expenseGroupMember.updateMany({
      where: { ...where, ...(userId && { userId: null }) }, data: { userId, accepted: false }
    });
    if (!result.count) return res.status(409).json({ message: 'Thành viên đã thay đổi. Hãy tải lại nhóm.' });
    res.status(204).end();
  } catch (error) { next(error); }
});

router.patch('/expense-groups/invitations/:memberId', verifiedEmailRequired, async (req, res, next) => {
  try {
    const { accepted } = z.object({ accepted: z.boolean() }).strict().parse(req.body);
    const updated = await prisma.expenseGroupMember.updateMany({
      where: { id: req.params.memberId, userId: req.userId },
      data: { accepted, ...(!accepted && { userId: null }) }
    });
    if (!updated.count) return res.status(404).json({ message: 'Lời mời không còn hiệu lực.' });
    res.status(204).end();
  } catch (error) { next(error); }
});

router.post('/expense-groups/:id/entries', verifiedEmailRequired, async (req, res, next) => {
  try {
    const data = z.object({
      type: z.enum(['income', 'expense']), amount: amount.int(), note: z.string().trim().min(1).max(255)
    }).strict().parse(req.body);
    const entry = await prisma.$transaction(async tx => {
      const groupId = req.params.id;
      const where = { id: groupId, ...access(req.userId) };
      const group = await tx.expenseGroup.findFirst({
        where, select: { ownerUserId: true, members: { where: { userId: req.userId, accepted: true }, select: { name: true, role: true } } }
      });
      if (!group) throw Object.assign(new Error('Không tìm thấy ví chung.'), { status: 404 });
      const income = data.type === 'income';
      const role = group.ownerUserId === req.userId ? 'editor' : group.members[0]?.role;
      if (role !== 'editor' && !(role === 'contributor' && income)) {
        throw Object.assign(new Error('Quyền của bạn không cho phép ghi khoản này.'), { status: 403 });
      }
      const result = await tx.expenseGroup.updateMany({
        where: { id: groupId, ...(!income && { balance: { gte: data.amount } }) },
        data: { balance: income ? { increment: data.amount } : { decrement: data.amount } }
      });
      if (!result.count) throw Object.assign(new Error('Ví chung không đủ tiền.'), { status: 409 });
      const actor = group.ownerUserId === req.userId ? 'Chủ nhóm' : group.members[0].name;
      return tx.groupEntry.create({ data: { ...data, groupId, actor } });
    }, { isolationLevel: 'Serializable' });
    res.status(201).json(serialize(entry));
  } catch (error) { next(error); }
});

router.get('/expense-groups', async (req, res, next) => {
  try {
    const groups = await prisma.expenseGroup.findMany({
      where: {
        ...(req.emailVerified ? access(req.userId) : { ownerUserId: req.userId }),
        ...(req.query.family !== undefined && { isFamily: req.query.family === 'true' })
      },
      include: { members: true, entries: { orderBy: { createdAt: 'desc' }, take: 100 }, expenses: { include: { paidBy: { select: { id: true, name: true } }, shares: { include: { member: { select: { id: true, name: true } } } } }, orderBy: { spentAt: 'desc' } } },
      orderBy: { updatedAt: 'desc' }
    });
    const now = new Date(Date.now() + 7 * 3600000);
    const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, -7));
    const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1, -7));
    const ids = groups.filter(g => g.isFamily).map(g => g.id);
    const totals = ids.length ? await prisma.groupEntry.groupBy({
      by: ['groupId', 'type'], where: { groupId: { in: ids }, createdAt: { gte: start, lt: end } }, _sum: { amount: true }
    }) : [];
    const result = groups.map((group) => {
      if (group.isFamily) group.month = Object.fromEntries(totals.filter(row => row.groupId === group.id)
        .map(row => [row.type, row._sum.amount]));
      group.members = group.members.map(({ userId, accepted, ...member }) => ({
        ...member, linked: Boolean(userId), accepted: Boolean(userId && accepted), isMe: userId === req.userId
      }));
      const balances = Object.fromEntries(group.members.map((member) => [member.id, 0]));
      for (const expense of group.expenses) {
        for (const share of expense.shares) {
          if (share.memberId !== expense.paidById && !share.isPaid) {
            balances[share.memberId] -= Number(share.amount);
            balances[expense.paidById] += Number(share.amount);
          }
        }
      }
      return { ...group, isOwner: group.ownerUserId === req.userId, balances: group.members.map((member) => ({ member, balance: balances[member.id] || 0 })) };
    });
    res.json(serialize(result));
  } catch (error) { next(error); }
});

router.post('/expense-groups', async (req, res, next) => {
  try {
    const data = z.object({
      name: z.string().trim().min(1).max(100),
      isFamily: z.boolean().default(false),
      members: z.array(z.string().trim().min(1).max(80)).min(1).max(30)
    }).strict().parse(req.body);
    if (data.isFamily && !req.emailVerified) return res.status(403).json({ message: 'Hãy xác minh email.' });
    const names = [...new Set(data.members.map((name) => name.trim()))];
    if (names.length !== data.members.length) return res.status(400).json({ message: 'Tên thành viên không được trùng' });
    const group = await prisma.expenseGroup.create({
      data: { name: data.name, isFamily: data.isFamily, ownerUserId: req.userId,
        members: { create: names.map(name => ({ name, role: data.isFamily ? 'viewer' : 'editor' })) } },
      include: { members: true }
    });
    res.status(201).json(serialize(group));
  } catch (error) { next(error); }
});

router.post('/expense-groups/:id/expenses', async (req, res, next) => {
  try {
    const data = z.object({
      title: z.string().trim().min(1).max(120),
      amount,
      paidById: z.string().min(1),
      spentAt: z.coerce.date().optional(),
      note: z.string().trim().max(500).nullable().optional(),
      shares: z.array(z.object({ memberId: z.string().min(1), amount }).strict()).min(1).max(30)
    }).strict().parse(req.body);
    const group = await prisma.expenseGroup.findFirst({
      where: { id: req.params.id, ownerUserId: req.userId },
      include: { members: { select: { id: true } } }
    });
    if (!group) return res.status(404).json({ message: 'Nhóm chi tiêu không tồn tại' });
    const memberIds = new Set(group.members.map((member) => member.id));
    if (!memberIds.has(data.paidById) || data.shares.some((share) => !memberIds.has(share.memberId))) {
      return res.status(400).json({ message: 'Thành viên không thuộc nhóm này' });
    }
    if (new Set(data.shares.map((share) => share.memberId)).size !== data.shares.length) {
      return res.status(400).json({ message: 'Mỗi thành viên chỉ được có một phần chia' });
    }
    const splitTotal = data.shares.reduce((sum, share) => sum + share.amount, 0);
    if (Math.abs(splitTotal - data.amount) > 0.01) return res.status(400).json({ message: 'Tổng các phần chia phải bằng tổng hóa đơn' });
    const expense = await prisma.$transaction(async (tx) => tx.groupExpense.create({
      data: {
        groupId: group.id, title: data.title, amount: data.amount, paidById: data.paidById,
        spentAt: data.spentAt, note: data.note,
        shares: { create: data.shares.map((share) => ({ memberId: share.memberId, amount: share.amount, isPaid: share.memberId === data.paidById })) }
      },
      include: { paidBy: { select: { id: true, name: true } }, shares: { include: { member: { select: { id: true, name: true } } } } }
    }), { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    res.status(201).json(serialize(expense));
  } catch (error) { next(error); }
});

router.patch('/expense-groups/:groupId/shares/:shareId/paid', async (req, res, next) => {
  try {
    const { isPaid } = z.object({ isPaid: z.boolean() }).strict().parse(req.body);
    const share = await prisma.groupExpenseShare.findFirst({
      where: { id: req.params.shareId, expense: { group: { id: req.params.groupId, ownerUserId: req.userId } } }
    });
    if (!share) return res.status(404).json({ message: 'Khoản chia không tồn tại' });
    res.json(serialize(await prisma.groupExpenseShare.update({ where: { id: share.id }, data: { isPaid } })));
  } catch (error) { next(error); }
});

router.delete('/expense-groups/:id', async (req, res, next) => {
  try {
    const where = { id: req.params.id, ownerUserId: req.userId };
    const [, result] = await prisma.$transaction([
      prisma.groupExpense.deleteMany({ where: { group: where } }),
      prisma.expenseGroup.deleteMany({ where })
    ]);
    if (!result.count) return res.status(404).json({ message: 'Nhóm chi tiêu không tồn tại' });
    res.status(204).end();
  } catch (error) { next(error); }
});
export default router;
