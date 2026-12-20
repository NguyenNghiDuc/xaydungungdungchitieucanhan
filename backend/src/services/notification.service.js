export async function createNotification(tx, { userId, kind, title, body, dedupeKey = null }) {
  const settings = await tx.userSettings.findUnique({
    where: { userId },
    select: { notificationPreferences: true }
  });
  if (settings?.notificationPreferences?.[kind] === false) return null;
  return tx.notification.create({
    data: { userId, kind, title, body, dedupeKey }
  });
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
    const spent = await tx.transaction.aggregate({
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
        await tx.notification.createMany({
          data: [{
            userId,
            kind: 'budget',
            title: threshold === 1 ? 'Bạn đã vượt ngân sách' : `Đã dùng ${label} ngân sách`,
            body: `${budget.category.name}: đã chi ${Math.round(percentage * 100)}% hạn mức.`,
            dedupeKey: `budget:${budget.id}:${label}`
          }],
          skipDuplicates: true
        });
      }
    }
  }
}
