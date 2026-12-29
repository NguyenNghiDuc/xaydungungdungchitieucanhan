import { Router } from 'express';
import { prisma } from '../config/prisma.js';

const router = Router();
const scope = req => ({ userId: req.userId, expiresAt: { gt: new Date() } });
const missing = res => res.status(404).json({ message: 'Giao dịch không còn trong thùng rác.' });

router.get('/', async (req, res, next) => {
  try {
    const records = await prisma.deletedTransaction.findMany({
      where: scope(req), orderBy: { deletedAt: 'desc' },
      select: { id: true, snapshot: true, deletedAt: true, expiresAt: true }
    });
    res.json(records.map(({ snapshot, ...row }) => ({
      ...row, type: snapshot.type, amount: snapshot.amount, date: snapshot.date,
      note: snapshot.note, merchant: snapshot.merchant, walletId: snapshot.walletId
    })));
  } catch (error) { next(error); }
});

router.delete('/:id', async (req, res, next) => {
  try {
    const deleted = await prisma.deletedTransaction.deleteMany({ where: { ...scope(req), id: req.params.id } });
    if (!deleted.count) return missing(res);
    res.status(204).end();
  } catch (error) { next(error); }
});

router.post('/:id/restore', async (req, res, next) => {
  try {
    const restored = await prisma.$transaction(async tx => {
      const where = { ...scope(req), id: req.params.id };
      const record = await tx.deletedTransaction.findFirst({ where });
      if (!record || !(await tx.deletedTransaction.deleteMany({ where })).count) return false;
      const { walletId, amount, type, categoryId, recurringId, merchant, note, date,
        receiptId, runId, aiClassified, createdAt, parts = [], edits = [], labels = [] } = record.snapshot;
      const { userId, id } = record;
      const wallet = await tx.wallet.updateMany({
        where: { id: walletId, userId, ...(type === 'expense' && { balance: { gte: amount } }) },
        data: { balance: type === 'expense' ? { decrement: amount } : { increment: amount } }
      });
      if (!wallet.count) throw Object.assign(new Error('Ví gốc đã bị xóa hoặc không đủ số dư để khôi phục.'), { status: 409 });
      const category = categoryId && await tx.category.findFirst({ where: { id: categoryId, userId, type } });
      const recurring = recurringId && await tx.recurringTransaction.findFirst({ where: { id: recurringId, userId } });
      const categories = await tx.category.findMany({
        where: { userId, type, id: { in: parts.map(p => p.categoryId).filter(Boolean) } }, select: { id: true }
      });
      const valid = new Set(categories.map(c => c.id));
      await tx.transaction.create({ data: {
        ...(parts.length && { parts: { create: parts.map(p => ({
          amount: p.amount, categoryId: valid.has(p.categoryId) ? p.categoryId : null
        })) } }),
        ...(labels.length && { labels: { create: labels.map(({ name }) => ({ name })) } }),
        ...(edits.length && { edits: { create: edits.map(({ before, after, createdAt }) => ({ before, after, createdAt })) } }),
        id, userId, walletId, amount, type, date, note, merchant, createdAt, aiClassified,
        categoryId: category?.id || null, recurringId: recurring?.id || null
      } });
      if (receiptId) await tx.receipt.updateMany({
        where: { id: receiptId, userId, transactionId: null }, data: { transactionId: id }
      });
      if (runId && recurring) await tx.recurringRun.updateMany({
        where: { id: runId, recurringId, transactionId: null }, data: { transactionId: id }
      });
      return true;
    }, { isolationLevel: 'Serializable' });
    if (!restored) return missing(res);
    res.json({ id: req.params.id });
  } catch (error) { next(error); }
});

export default router;
