import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../config/prisma.js';
import { activitySummary, adminControls, updateControls, dayInVietnam, fail } from '../services/site.js';

const router = Router();
const handle =
  (fn, status = 200) =>
  async (req, res, next) => {
    try {
      res
        .set('Cache-Control', 'no-store')
        .status(status)
        .json(await fn(req));
    } catch (error) {
      next(error);
    }
  };

router.get('/controls', handle(adminControls));
router.put(
  '/controls',
  handle((req) => updateControls(req.userId, req.body))
);
router.get(
  '/activity',
  handle((req) => activitySummary(req.query))
);

const eligible = { status: 'active', role: { in: ['support', 'operator'] }, emailVerifiedAt: { not: null } };
const waiting = { status: { not: 'closed' } };

router.get(
  '/support-team',
  handle(async () => {
    const [staff, unassigned] = await Promise.all([
      prisma.user.findMany({
        where: eligible,
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          _count: { select: { assignedTickets: { where: waiting } } }
        }
      }),
      prisma.ticket.count({ where: { ...waiting, assigneeId: null } })
    ]);
    return {
      unassigned,
      staff: staff.map(({ _count, ...person }) => ({ ...person, workload: _count.assignedTickets }))
    };
  })
);

router.patch(
  '/tickets/:id/assignment',
  handle(async (req) => {
    const member = z.string().min(1).max(191).nullable();
    const { assigneeId, expectedAssigneeId } = z
      .object({ assigneeId: member, expectedAssigneeId: member })
      .strict()
      .parse(req.body);
    return prisma.$transaction(
      async (tx) => {
        const ticket = await tx.ticket.findUnique({ where: { id: req.params.id } });
        if (!ticket) fail(404, 'Không tìm thấy yêu cầu.');
        if (ticket.status === 'closed') fail(409, 'Hãy mở lại yêu cầu trước khi phân công.');
        if (ticket.assigneeId !== expectedAssigneeId) fail(409, 'Yêu cầu vừa được phân công lại. Hãy làm mới.');
        if (assigneeId === ticket.assigneeId) return { assigneeId };
        if (assigneeId) {
          if (ticket.userId === assigneeId) fail(400, 'Không giao việc cho chính người gửi yêu cầu.');
          const staff = await tx.user.findFirst({ where: { id: assigneeId, ...eligible }, select: { id: true } });
          if (!staff) fail(400, 'Chọn nhân viên đang hoạt động và đã xác minh email.');
        }
        await tx.ticket.update({ where: { id: ticket.id }, data: { assigneeId } });
        if (assigneeId)
          await tx.notification.create({
            data: {
              userId: assigneeId,
              kind: 'system',
              title: 'Bạn có yêu cầu hỗ trợ mới',
              body: ticket.subject
            }
          });
        await tx.auditLog.create({
          data: {
            actorUserId: req.userId,
            action: 'ticket.assignment',
            targetType: 'Ticket',
            targetId: ticket.id,
            metadata: { previous: ticket.assigneeId, assigneeId }
          }
        });
        return { assigneeId };
      },
      { isolationLevel: 'Serializable' }
    );
  })
);

const audience = z
  .enum(['all', 'verified', 'unverified', 'user', 'operator', 'support', 'admin', 'active7'])
  .default('all');
function recipients(group) {
  const where = { status: 'active' };
  if (group === 'verified') where.emailVerifiedAt = { not: null };
  else if (group === 'unverified') where.emailVerifiedAt = null;
  else if (group === 'active7')
    where.activityDays = { some: { day: { gte: new Date(+dayInVietnam() - 6 * 86400000), lte: dayInVietnam() } } };
  else if (group !== 'all') where.role = group;
  return where;
}

router.get(
  '/notifications/preview',
  handle(async (req) => {
    const group = audience.parse(req.query.audience);
    return { audience: group, recipients: await prisma.user.count({ where: recipients(group) }) };
  })
);

router.post(
  '/notifications',
  handle(async (req) => {
    const {
      title,
      body,
      audience: group,
      expectedCount
    } = z
      .object({
        title: z.string().trim().min(1).max(180),
        body: z.string().trim().min(1).max(1000),
        audience,
        expectedCount: z.number().int().nonnegative().optional()
      })
      .strict()
      .parse(req.body);
    const broadcastId = randomUUID();
    const createdAt = new Date();
    return prisma.$transaction(
      async (tx) => {
        const where = recipients(group);
        const count = await tx.user.count({ where });
        if (expectedCount !== undefined && count !== expectedCount)
          fail(409, 'Số người nhận vừa thay đổi. Hãy xem lại trước khi gửi.');
        if (!count) fail(409, 'Nhóm đã chọn không có người nhận.');
        let cursor;
        let sent = 0;
        do {
          const users = await tx.user.findMany({
            where,
            select: { id: true },
            orderBy: { id: 'asc' },
            take: 500,
            ...(cursor && { cursor: { id: cursor }, skip: 1 })
          });
          if (!users.length) break;
          await tx.notification.createMany({
            data: users.map(({ id }) => ({
              userId: id,
              kind: 'system',
              title,
              body,
              broadcastId,
              audience: group,
              createdAt
            }))
          });
          sent += users.length;
          cursor = users.at(-1).id;
        } while (sent < count);
        if (sent !== count) fail(409, 'Danh sách người nhận vừa thay đổi. Hãy thử lại.');
        await tx.auditLog.create({
          data: {
            actorUserId: req.userId,
            action: 'notification.broadcast',
            targetType: 'Notification',
            targetId: broadcastId,
            metadata: { recipients: sent, audience: group }
          }
        });
        return { recipients: sent, audience: group, broadcastId };
      },
      { isolationLevel: 'RepeatableRead', timeout: 30000 }
    );
  }, 201)
);
export default router;
