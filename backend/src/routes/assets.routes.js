import { creditBalances } from '../services/credit.js';
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../config/prisma.js';
import { serialize } from '../utils/serialize.js';

const router = Router();
const amount = z.coerce.number().finite().min(0).max(9_999_999_999_999.99);
const assetInput = z.object({
  name: z.string().trim().min(1).max(100),
  kind: z.enum(['cash_equivalent', 'vehicle', 'property', 'equipment', 'other']).default('other'),
  currentValue: amount,
  acquiredAt: z.coerce.date().nullable().optional(),
  note: z.string().trim().max(500).nullable().optional()
}).strict();

router.get('/assets', async (req, res, next) => {
  try {
    const [items, credit] = await Promise.all([
      prisma.asset.findMany({ where: { userId: req.userId }, orderBy: { updatedAt: 'desc' } }),
      creditBalances(prisma, req.userId)
    ]);
    res.json(serialize({ items, credit, total: items.reduce((sum, item) => sum + Number(item.currentValue), 0) }));
  } catch (error) { next(error); }
});
router.post('/assets', async (req, res, next) => {
  try {
    const data = assetInput.parse(req.body);
    res.status(201).json(serialize(await prisma.asset.create({ data: { ...data, userId: req.userId } })));
  } catch (error) { next(error); }
});
router.put('/assets/:id', async (req, res, next) => {
  try {
    const data = assetInput.partial().parse(req.body);
    const result = await prisma.asset.updateMany({ where: { id: req.params.id, userId: req.userId }, data });
    if (!result.count) return res.status(404).json({ message: 'Tài sản không tồn tại' });
    res.json(serialize(await prisma.asset.findFirst({ where: { id: req.params.id, userId: req.userId } })));
  } catch (error) { next(error); }
});
router.delete('/assets/:id', async (req, res, next) => {
  try {
    const result = await prisma.asset.deleteMany({ where: { id: req.params.id, userId: req.userId } });
    if (!result.count) return res.status(404).json({ message: 'Tài sản không tồn tại' });
    res.status(204).end();
  } catch (error) { next(error); }
});
export default router;
