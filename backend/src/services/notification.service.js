import { categorySum } from './transaction-parts.js';
import { sendPushToUser } from './push.service.js';
import { prisma } from '../config/prisma.js';

function queuePush(userId, kind, title, body) {
  setTimeout(() => sendPushToUser(prisma, { userId, title, body, data: { kind } })
    .catch((error) => console.error('FCM delivery failed:', error.message)), 0).unref?.();
}

async function pushAfterCommit(_tx, notification) {
  if (notification) queuePush(notification.userId, notification.kind, notification.title, notification.body);
}

export async function createNotification(tx, { userId, kind, title, body, dedupeKey = null }) {
  const settings = await tx.userSettings.findUnique({
    where: { userId },
    select: { notificationPreferences: true }
  });
  if (settings?.notificationPreferences?.[kind] === false) return null;
  const notification = await tx.notification.create({ data: { userId, kind, title, body, dedupeKey } });
  await pushAfterCommit(tx, notification);
  return notification;
}

export async function notifyBudgetThresholds(tx, { userId, categoryId, transactionDate }) {
  if (!categoryId) return;
  const settings = await tx.userSettings.findUnique({
    where: { userId },
    select: { notificationPreferences: true }
  });
  if (settings?.notificationPreferences?.budget === false) return;
  const budgets = await tx.budget.findMany({
    where: {
      userId,
      categoryId,
      startDate: { lte: transactionDate },
      endDate: { gte: transactionDate }
    },
    include: { category: true }
  });
  for (const budget of budgets) {
    const spent = await categorySum(tx, {
      where: {
        userId,
        categoryId,
        type: 'expense',
        date: { gte: budget.startDate, lte: budget.endDate }
      },
      _sum: { amount: true }
    });
    const percentage = Number(spent._sum.amount || 0) / Number(budget.amount);
    for (const threshold of [0.5, 0.8, 1]) {
      if (percentage >= threshold) {
        const label = `${Math.round(threshold * 100)}%`;
        const created = await tx.notification.createMany({
          data: [{
            userId,
            kind: 'budget',
            title: threshold === 1 ? 'Bạn đã vượt ngân sách' : `Đã dùng ${label} ngân sách`,
            body: `${budget.category.name}: đã chi ${Math.round(percentage * 100)}% hạn mức.`,
            dedupeKey: `budget:${budget.id}:${label}`
          }],
          skipDuplicates: true
        });
        if (created.count) queuePush(userId, 'budget', threshold === 1 ? 'Bạn đã vượt ngân sách' : 'Đã dùng ' + label + ' ngân sách', budget.category.name + ': đã chi ' + Math.round(percentage * 100) + '% hạn mức.');
      }
    }
  }
}

const LOW_BALANCE_LIMIT = 100_000;

export async function notifyLowWalletBalance(tx, { userId, walletId, now = new Date() }) {
  const settings = await tx.userSettings.findUnique({
    where: { userId }, select: { notificationPreferences: true }
  });
  if (settings?.notificationPreferences?.wallet === false) return null;
  const wallet = await tx.wallet.findFirst({ where: { id: walletId, userId } });
  if (!wallet || wallet.currency !== 'VND' || Number(wallet.balance) >= LOW_BALANCE_LIMIT) return null;
  const day = now.toISOString().slice(0, 10);
  const body = 'Ví "' + wallet.name + '" còn ' + Math.round(Number(wallet.balance)).toLocaleString('vi-VN') + ' ' + wallet.currency + '. Hãy kiểm tra các khoản chi sắp tới.';
  const created = await tx.notification.createMany({
    data: [{
      userId,
      kind: 'wallet',
      title: 'Số dư ví sắp cạn',
      body,
      dedupeKey: `wallet-low:${wallet.id}:${day}`
    }],
    skipDuplicates: true
  });
  if (created.count) queuePush(userId, 'wallet', 'Số dư ví sắp cạn', body);
  return created;
}

export async function notifySpendingAnomaly(tx, { userId, categoryId, transactionDate = new Date() }) {
  if (!categoryId) return null;
  const settings = await tx.userSettings.findUnique({
    where: { userId }, select: { notificationPreferences: true }
  });
  if (settings?.notificationPreferences?.anomaly === false) return null;

  const monthStart = new Date(Date.UTC(transactionDate.getUTCFullYear(), transactionDate.getUTCMonth(), 1));
  const nextMonth = new Date(Date.UTC(transactionDate.getUTCFullYear(), transactionDate.getUTCMonth() + 1, 1));
  const priorStart = new Date(Date.UTC(transactionDate.getUTCFullYear(), transactionDate.getUTCMonth() - 3, 1));
  const [current, prior] = await Promise.all([
    categorySum(tx, {
      where: { userId, categoryId, type: 'expense', date: { gte: monthStart, lt: nextMonth }, wallet: { currency: 'VND' } },
      _sum: { amount: true }
    }),
    categorySum(tx, {
      where: { userId, categoryId, type: 'expense', date: { gte: priorStart, lt: monthStart }, wallet: { currency: 'VND' } },
      _sum: { amount: true }
    })
  ]);
  const currentSpend = Number(current._sum.amount || 0);
  const monthlyAverage = Number(prior._sum.amount || 0) / 3;
  if (currentSpend < 100_000 || monthlyAverage <= 0 || currentSpend < monthlyAverage * 1.5) return null;
  const category = await tx.category.findFirst({ where: { id: categoryId, userId }, select: { name: true } });
  const ratio = Math.round(currentSpend / monthlyAverage * 100);
  const body = 'Danh mục "' + (category?.name || 'Khác') + '" đã chi ' + Math.round(currentSpend).toLocaleString('vi-VN') + ' VND trong tháng, bằng ' + ratio + '% mức trung bình 3 tháng trước.';
  const created = await tx.notification.createMany({
    data: [{
      userId,
      kind: 'anomaly',
      title: 'Chi tiêu tăng bất thường',
      body,
      dedupeKey: `spending-anomaly:${categoryId}:${monthStart.toISOString().slice(0, 7)}`
    }],
    skipDuplicates: true
  });
  if (created.count) queuePush(userId, 'anomaly', 'Chi tiêu tăng bất thường', body);
  return created;
}
