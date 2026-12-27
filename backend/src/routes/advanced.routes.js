import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../config/prisma.js';
import { serialize } from '../utils/serialize.js';
import { challengeDeadline, challengeStats, fail, rolloverBudget } from '../services/advanced.js';

const router = Router();
const route =
  (fn, status = 200) =>
  async (req, res, next) => {
    try {
      const result = await fn(req);
      if (status === 204) return res.status(204).end();
      res.status(status).json(serialize(result));
    } catch (error) {
      next(error);
    }
  };

const ruleSchema = z
  .object({
    keyword: z
      .string()
      .trim()
      .min(1)
      .max(80)
      .regex(/[\p{L}\p{N}]/u),
    categoryId: z.string().min(1),
    active: z.boolean().optional()
  })
  .strict();

router.get(
  '/rules',
  route((req) =>
    prisma.categoryRule.findMany({
      where: { userId: req.userId },
      include: { category: true },
      orderBy: { createdAt: 'desc' }
    })
  )
);

async function saveRule(req) {
  const { userId } = req;
  const id = req.params.id;
  const data = (id ? ruleSchema.partial() : ruleSchema).parse(req.body);
  if (data.categoryId && !(await prisma.category.findFirst({ where: { id: data.categoryId, userId } })))
    fail(400, 'Danh mục không thuộc tài khoản này.');
  try {
    if (!id) return await prisma.categoryRule.create({ data: { ...data, userId } });
    const result = await prisma.categoryRule.updateMany({ where: { id, userId }, data });
    if (!result.count) fail(404, 'Không tìm thấy quy tắc.');
    return prisma.categoryRule.findFirst({ where: { id, userId } });
  } catch (error) {
    if (error.code === 'P2002') fail(409, 'Từ khóa đã được sử dụng.');
    throw error;
  }
}
router.post('/rules', route(saveRule, 201));
router.patch('/rules/:id', route(saveRule));
router.delete(
  '/rules/:id',
  route(async (req) => {
    const result = await prisma.categoryRule.deleteMany({ where: { id: req.params.id, userId: req.userId } });
    if (!result.count) fail(404, 'Không tìm thấy quy tắc.');
  }, 204)
);

router.post(
  '/budgets/:id/rollover',
  route((req) => rolloverBudget(req.userId, req.params.id))
);
router.get(
  '/challenges',
  route(async (req) => {
    const goals = await prisma.savingGoal.findMany({
      where: { userId: req.userId, challengeDays: { not: null } },
      include: { contributions: { select: { createdAt: true } } },
      orderBy: { createdAt: 'desc' }
    });
    return goals.map((goal) => challengeStats(goal));
  })
);
router.post(
  '/challenges',
  route(async (req) => {
    const data = z
      .object({
        name: z.string().trim().min(1).max(100),
        targetAmount: z.coerce.number().finite().positive().max(9999999999999.99).multipleOf(0.01),
        challengeDays: z
          .number()
          .int()
          .refine((n) => [7, 30, 60, 90].includes(n))
      })
      .strict()
      .parse(req.body);
    return prisma.savingGoal.create({
      data: { ...data, userId: req.userId, deadline: challengeDeadline(data.challengeDays) }
    });
  }, 201)
);
export default router;
