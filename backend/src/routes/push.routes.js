import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../config/prisma.js';

const router = Router();
const deviceSchema = z.object({
  token: z.string().trim().min(20).max(512),
  platform: z.enum(['android', 'ios', 'web'])
}).strict();

router.post('/devices', async (req, res, next) => {
  try {
    const data = deviceSchema.parse(req.body);
    await prisma.pushDevice.upsert({
      where: { token: data.token },
      create: { userId: req.userId, token: data.token, platform: data.platform },
      update: { userId: req.userId, platform: data.platform }
    });
    res.status(201).json({ registered: true });
  } catch (error) {
    if (error instanceof z.ZodError) return res.status(400).json({ message: 'FCM token hoặc nền tảng không hợp lệ' });
    next(error);
  }
});

router.delete('/devices', async (req, res, next) => {
  try {
    const { token } = z.object({ token: z.string().min(20).max(512) }).strict().parse(req.body);
    await prisma.pushDevice.deleteMany({ where: { userId: req.userId, token } });
    res.status(204).end();
  } catch (error) {
    if (error instanceof z.ZodError) return res.status(400).json({ message: 'FCM token không hợp lệ' });
    next(error);
  }
});

export default router;
