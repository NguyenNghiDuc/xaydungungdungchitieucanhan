import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../config/prisma.js';
import { serialize } from '../utils/serialize.js';

const router = Router();
router.get('/calendar', async (req, res, next) => {
  try {
    const { year, month } = z.object({
      year: z.coerce.number().int().min(2000).max(2100).default(new Date().getFullYear()),
      month: z.coerce.number().int().min(1).max(12).optional()
    }).parse(req.query);
    const from = new Date(Date.UTC(year, month ? month - 1 : 0, 1));
    const to = month ? new Date(Date.UTC(year, month, 1)) : new Date(Date.UTC(year + 1, 0, 1));
    const rows = await prisma.transaction.findMany({
      where: { userId: req.userId, date: { gte: from, lt: to } },
      select: { date: true, type: true, amount: true },
      orderBy: { date: 'asc' },
      take: 10000
    });
    const days = new Map();
    for (const row of rows) {
      const key = row.date.toISOString().slice(0, 10);
      const item = days.get(key) || { date: key, income: 0, expense: 0, count: 0 };
      item[row.type] += Number(row.amount);
      item.count += 1;
      days.set(key, item);
    }
    res.json(serialize([...days.values()]));
  } catch (error) { next(error); }
});
export default router;
