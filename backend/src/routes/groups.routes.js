import { Router } from 'express';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../config/prisma.js';
import { serialize } from '../utils/serialize.js';

const router = Router();
const amount = z.coerce.number().finite().positive().max(9_999_999_999_999.99);

router.get('/expense-groups', async (req, res, next) => {
  try {
    const groups = await prisma.expenseGroup.findMany({
      where: { ownerUserId: req.userId },
      include: { members: true, expenses: { include: { paidBy: true, shares: { include: { member: true } } }, orderBy: { spentAt: 'desc' }, take: 100 } },
      orderBy: { updatedAt: 'desc' }
    });
    const result = groups.map((group) => {
      const balances = Object.fromEntries(group.members.map((member) => [member.id, 0]));
      for (const expense of group.expenses) {
        for (const share of expense.shares) {
          if (share.memberId !== expense.paidById && !share.isPaid) {
            balances[share.memberId] -= Number(share.amount);
            balances[expense.paidById] += Number(share.amount);
          }
        }
      }
      return { ...group, balances: group.members.map((member) => ({ member, balance: balances[member.id] || 0 })) };
    });
    res.json(serialize(result));
  } catch (error) { next(error); }
});

router.post('/expense-groups', async (req, res, next) => {
  try {
    const data = z.object({
      name: z.string().trim().min(1).max(100),
      members: z.array(z.string().trim().min(1).max(80)).min(1).max(30)
    }).strict().parse(req.body);
    const names = [...new Set(data.members.map((name) => name.trim()))];
    if (names.length !== data.members.length) return res.status(400).json({ message: 'Tên thành viên không được trùng' });
    const group = await prisma.expenseGroup.create({
      data: { name: data.name, ownerUserId: req.userId, members: { create: names.map((name) => ({ name })) } },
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
      include: { paidBy: true, shares: { include: { member: true } } }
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
    const result = await prisma.expenseGroup.deleteMany({ where: { id: req.params.id, ownerUserId: req.userId } });
    if (!result.count) return res.status(404).json({ message: 'Nhóm chi tiêu không tồn tại' });
    res.status(204).end();
  } catch (error) { next(error); }
});
export default router;
