import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { prisma } from '../config/prisma.js';

const modules = [
  ['wallets', 'Quản lý ví', ['/wallets'], []],
  ['categories', 'Quản lý danh mục', ['/categories'], []],
  ['notifications', 'Hộp thông báo', ['/notifications'], ['/notifications', '/web-push']],
  [
    'transactions',
    'Giao dịch và hóa đơn',
    ['/transactions', '/offline'],
    ['/transactions', '/receipts', '/trash', '/money/templates', '/money/transactions']
  ],
  ['transfers', 'Chuyển tiền', ['/transfers'], ['/wallets/transfers']],
  [
    'budgets',
    'Ngân sách và chuyển tháng',
    ['/budgets'],
    [
      '/budgets',
      '/advanced/budgets',
      '/ai/agent/monthly-budget-plan/apply',
      '/ai/agent/financial-optimization/apply'
    ]
  ],
  ['goals', 'Mục tiêu và thử thách', ['/goals', '/challenges'], ['/goals', '/advanced/challenges']],
  ['debts', 'Khoản nợ', ['/debts'], ['/debts']],
  ['installments', 'Trả góp', ['/installments'], ['/money/installments', '/money/periods']],
  ['cards', 'Thẻ tín dụng', ['/cards'], ['/money/cards']],
  ['assets', 'Tài sản ròng', ['/assets'], ['/assets']],
  ['reconciliation', 'Đối soát ví', ['/reconciliation'], ['/reconciliations']],
  ['investments', 'Danh mục đầu tư', ['/investments'], ['/investments']],
  ['longTermPlans', 'Kế hoạch dài hạn', ['/long-term-plans'], ['/long-term-plans']],
  ['currency', 'Quy đổi ngoại tệ', ['/currency'], ['/money/rates']],
  ['recurring', 'Chi định kỳ và gói đăng ký', ['/recurring', '/subscriptions'], ['/recurring']],
  ['groups', 'Chi tiêu nhóm và ví gia đình', ['/groups', '/family'], ['/expense-groups']],
  ['rules', 'Quy tắc phân loại', ['/rules'], ['/advanced/rules']],
  ['calendar', 'Lịch chi tiêu', ['/calendar'], ['/calendar']],
  ['reports', 'Báo cáo cá nhân', ['/reports'], ['/reports', '/ai/report']],
  ['ai', 'Trợ lý AI', ['/ai'], ['/ai']],
  [
    'support',
    'Trung tâm hỗ trợ',
    ['/support', '/admin/support'],
    ['/tickets', '/admin/tickets', '/admin/support-team']
  ],
  ['offline', 'Ghi và đồng bộ ngoại tuyến', ['/offline'], []]
].map(([key, label, pages, paths]) => ({ key, label, pages, paths }));
const catalog = modules.map(({ key, label, pages }) => ({ key, label, pages }));
const key = 'site.controls';
const defaults = {
  revision: 'initial',
  disabled: [],
  maintenance: false,
  until: null,
  message: 'SafeSpend đang bảo trì. Vui lòng quay lại sau ít phút.'
};
const inputSchema = z
  .object({
    revision: z.string().min(1).max(40),
    disabled: z.array(z.enum(modules.map((m) => m.key))).max(modules.length),
    maintenance: z.boolean(),
    until: z.string().datetime().nullable(),
    message: z.string().trim().min(1).max(300)
  })
  .strict();

export function fail(status, message) {
  throw Object.assign(new Error(message), { status });
}
const effective = (settings) =>
  settings.maintenance && settings.until && Date.parse(settings.until) <= Date.now()
    ? { ...settings, maintenance: false, until: null }
    : settings;

async function read(db) {
  const row = await db.systemSetting.findUnique({ where: { key } });
  return effective(row ? JSON.parse(row.value) : defaults);
}

export async function adminControls() {
  return { settings: await read(prisma), catalog };
}

export async function updateControls(actorUserId, input) {
  const data = inputSchema.parse(input);
  if (data.maintenance && data.until && Date.parse(data.until) <= Date.now())
    fail(400, 'Thời điểm kết thúc phải ở tương lai.');
  const settings = {
    ...data,
    disabled: [...new Set(data.disabled)],
    until: data.maintenance ? data.until : null,
    revision: randomUUID()
  };
  return prisma.$transaction(
    async (tx) => {
      // Serialize the first save as well as edits by concurrent administrators.
      await tx.systemSetting.upsert({
        where: { key },
        create: { key, value: JSON.stringify(defaults) },
        update: {}
      });
      const before = await read(tx);
      if (before.revision !== data.revision) fail(409, 'Cài đặt vừa thay đổi. Hãy tải lại trước khi cập nhật.');
      await tx.systemSetting.update({ where: { key }, data: { value: JSON.stringify(settings) } });
      await tx.auditLog.create({
        data: {
          actorUserId,
          action: 'site.controls.update',
          targetType: 'SystemSetting',
          targetId: key,
          metadata: { before, after: settings }
        }
      });
      return { settings, catalog };
    },
    { isolationLevel: 'Serializable' }
  );
}

export async function publicSite(_req, res, next) {
  try {
    const { maintenance, until, message, disabled } = await read(prisma);
    const disabledPages = [
      ...new Set(modules.filter((item) => disabled.includes(item.key)).flatMap((item) => item.pages))
    ];
    res
      .set('Cache-Control', 'no-store')
      .json({ maintenance, until, message: maintenance ? message : null, disabledPages });
  } catch (error) {
    next(error);
  }
}

const dayMs = 86400000;
export const dayInVietnam = (date = new Date()) => new Date(Math.floor((+date + 7 * 3600000) / dayMs) * dayMs);
const seen = new Set();
let seenDay;
async function recordActivity(userId) {
  const day = dayInVietnam();
  if (seenDay !== +day || seen.size >= 10000) {
    seen.clear();
    seenDay = +day;
  }
  if (seen.has(userId)) return;
  await prisma.userActivityDay.createMany({ data: [{ day, userId }], skipDuplicates: true });
  if (seenDay === +day) seen.add(userId);
}

export async function activitySummary(query) {
  const days = z.coerce
    .number()
    .int()
    .refine((n) => [7, 14, 30, 90].includes(n))
    .parse(query.days ?? 30);
  const end = dayInVietnam();
  const start = new Date(+end - (days - 1) * dayMs);
  const [daily, unique] = await Promise.all([
    prisma.userActivityDay.groupBy({
      by: ['day'],
      where: { day: { gte: start, lte: end } },
      _count: { _all: true }
    }),
    prisma.$queryRaw`SELECT COUNT(DISTINCT userId) AS total FROM UserActivityDay WHERE day BETWEEN ${start} AND ${end}`
  ]);
  const counts = new Map(daily.map((row) => [+row.day, row._count._all]));
  const series = Array.from({ length: days }, (_, i) => {
    const date = new Date(+start + i * dayMs);
    return { date: date.toISOString().slice(0, 10), users: counts.get(+date) || 0 };
  });
  return { series, unique: Number(unique[0].total), timezone: 'Asia/Ho_Chi_Minh' };
}

// This middleware runs after authentication, before every business router.
// Authentication, public site status and health have their own routes above it.
export async function siteAccess(req, res, next) {
  try {
    const settings = await read(prisma);
    if (settings.maintenance && req.userRole !== 'admin') {
      return res.status(503).json({ code: 'MAINTENANCE', message: settings.message, until: settings.until });
    }
    const path = req.path.toLowerCase();
    req.disabledModules = new Set(settings.disabled);
    const blocked = modules.find(
      (m) =>
        req.disabledModules.has(m.key) &&
        m.paths.some((prefix) => path === prefix || path.startsWith(prefix + '/'))
    );
    // The wallet/category lists are shared inputs for other pages. Only their editors are switched off.
    const editing = !['GET', 'HEAD'].includes(req.method);
    const walletEdit =
      editing &&
      req.disabledModules.has('wallets') &&
      /^\/wallets(?:\/|$)/.test(path) &&
      !/^\/wallets\/transfers(?:\/|$)/.test(path);
    const categoryEdit = editing && req.disabledModules.has('categories') && /^\/categories(?:\/|$)/.test(path);
    const draft =
      req.method === 'POST' &&
      /^\/transactions\/?$/.test(path) &&
      req.body?.draftId &&
      req.disabledModules.has('offline');
    if (blocked || draft || walletEdit || categoryEdit)
      return res.status(403).json({ code: 'FEATURE_DISABLED', message: 'Chức năng này đang tạm tắt.' });
    // Metric failures must never prevent a user from recording an expense.
    await recordActivity(req.userId).catch((error) => console.warn('Daily activity unavailable', error.code));
    next();
  } catch (error) {
    next(error);
  }
}
