import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../config/prisma.js';

const router = Router();
const text = z.string().trim().min(1).max(3000);
const staff = req => ['support', 'operator', 'admin'].includes(req.userRole);
const scope = req => staff(req) ? {} : { userId: req.userId };
const missing = res => res.status(404).json({ message: 'Không tìm thấy yêu cầu.' });

router.get('/', async (req, res, next) => {
  try {
    const { inbox, page } = z.object({
      inbox: z.enum(['team', 'mine']).default('mine'),
      page: z.coerce.number().int().min(1).max(100000).default(1)
    }).parse(req.query);
    if (inbox === 'team' && !staff(req)) return res.status(403).json({ message: 'Bạn không có quyền hỗ trợ.' });
    const items = await prisma.ticket.findMany({
      where: inbox === 'team' ? {} : { userId: req.userId },
      orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }], skip: (page - 1) * 20, take: 21,
      select: { id: true, subject: true, status: true, updatedAt: true, user: { select: { name: true } } }
    });
    res.json({ items: items.slice(0, 20), more: items.length > 20 });
  } catch (error) { next(error); }
});

router.post('/', async (req, res, next) => {
  try {
    const body = z.object({ subject: z.string().trim().min(1).max(150), text }).strict().parse(req.body);
    const ticket = await prisma.ticket.create({
      data: { subject: body.subject, userId: req.userId, messages: { create: { text: body.text } } },
      select: { id: true }
    });
    res.status(201).json(ticket);
  } catch (error) { next(error); }
});

router.get('/:id', async (req, res, next) => {
  try {
    const ticket = await prisma.ticket.findFirst({
      where: { id: req.params.id, ...scope(req) },
      include: { messages: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] } }
    });
    if (!ticket) return missing(res);
    res.json(ticket);
  } catch (error) { next(error); }
});

router.patch('/:id', async (req, res, next) => {
  try {
    const data = z.union([z.object({ text }).strict(), z.object({ closed: z.boolean() }).strict()]).parse(req.body);
    const status = await prisma.$transaction(async tx => {
      const ticket = await tx.ticket.findFirst({ where: { id: req.params.id, ...scope(req) } });
      if (!ticket) return null;
      if (data.text && ticket.status === 'closed') throw Object.assign(new Error('Hãy mở lại yêu cầu trước khi trả lời.'), { status: 409 });
      const fromStaff = ticket.userId !== req.userId;
      const status = data.text ? (fromStaff ? 'replied' : 'open') : (data.closed ? 'closed' : 'open');
      await tx.ticket.update({
        where: { id: ticket.id },
        data: { status, ...(data.text && { messages: { create: { text: data.text, fromStaff } } }) }
      });
      if (fromStaff) await tx.notification.create({ data: {
        userId: ticket.userId, kind: 'system', title: 'Cập nhật yêu cầu hỗ trợ', body: ticket.subject
      } });
      return status;
    }, { isolationLevel: 'Serializable' });
    if (!status) return missing(res);
    res.json({ status });
  } catch (error) { next(error); }
});

export default router;
