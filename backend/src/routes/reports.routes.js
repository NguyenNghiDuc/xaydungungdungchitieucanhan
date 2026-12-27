import { creditBalances } from '../services/credit.js';
import { categoryTotals, withDetails, allocatedRows } from '../services/transaction-parts.js';
import { verifiedEmailRequired } from '../middleware/auth.js';
import { Router } from 'express';
import { zipSync } from 'fflate';
import PDFDocument from 'pdfkit';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../config/prisma.js';
import { serialize } from '../utils/serialize.js';

const router = Router();

function readDateRange(query) {
  const parsed = z.object({
    from: z.string().datetime().optional(),
    to: z.string().datetime().optional()
  }).parse(query);
  const from = parsed.from ? new Date(parsed.from) : undefined;
  const to = parsed.to ? new Date(parsed.to) : undefined;
  if (from && to && from > to) throw Object.assign(new Error('Ngày bắt đầu phải trước ngày kết thúc'), { status: 400 });
  return { from, to };
}

function transactionWhere(userId, from, to) {
  return {
    userId,
    ...(from || to ? { date: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } } : {})
  };
}

async function groupedTimeline(userId, from, to, format) {
  const clauses = [Prisma.sql`userId = ${userId}`];
  if (from) clauses.push(Prisma.sql`date >= ${from}`);
  if (to) clauses.push(Prisma.sql`date <= ${to}`);
  const where = Prisma.join(clauses, ' AND ');
  const rows = await prisma.$queryRaw(Prisma.sql`
    SELECT DATE_FORMAT(\`date\`, ${format}) AS period, type, SUM(amount) AS total
    FROM \`Transaction\`
    WHERE ${where}
    GROUP BY period, type
    ORDER BY period ASC
  `);
  return rows.map((row) => ({ period: row.period, type: row.type, amount: Number(row.total) }));
}

async function reportData(userId, from, to) {
  const where = transactionWhere(userId, from, to);
  const [income, expense, categories, daily, monthly, yearly, wallets, debts, goals, recent, credit] = await Promise.all([
    prisma.transaction.aggregate({ where: { ...where, type: 'income' }, _sum: { amount: true } }),
    prisma.transaction.aggregate({ where: { ...where, type: 'expense' }, _sum: { amount: true } }),
    categoryTotals(prisma, { by: ['categoryId'], where: { ...where, type: 'expense' }, _sum: { amount: true } }),
    groupedTimeline(userId, from, to, '%Y-%m-%d'),
    groupedTimeline(userId, from, to, '%Y-%m'),
    groupedTimeline(userId, from, to, '%Y'),
    prisma.wallet.findMany({ where: { userId }, select: { balance: true, currency: true } }),
    prisma.debt.findMany({ where: { userId, status: { in: ['open', 'overdue'] } }, select: { type: true, principal: true, paidAmount: true } }),
    prisma.savingGoal.findMany({ where: { userId, status: 'active' }, select: { targetAmount: true, savedAmount: true } }),
    prisma.transaction.findMany({
      where, include: withDetails,
      orderBy: { date: 'desc' }, take: 20
    }),
    creditBalances(prisma, userId)
  ]);
  const categoryIds = categories.map((item) => item.categoryId).filter(Boolean);
  const categoryRecords = categoryIds.length
    ? await prisma.category.findMany({ where: { userId, id: { in: categoryIds } }, select: { id: true, name: true, color: true } })
    : [];
  const categoryMap = new Map(categoryRecords.map((item) => [item.id, item]));
  const netIncome = Number(income._sum.amount || 0) - Number(expense._sum.amount || 0);
  const debtTotals = debts.reduce((result, debt) => {
    result[debt.type] += Math.max(0, Number(debt.principal) - Number(debt.paidAmount));
    return result;
  }, { payable: 0, receivable: 0 });
  const walletBalancesByCurrency = Object.entries(wallets.reduce((totals, wallet) => {
    const currency = String(wallet.currency || 'VND').toUpperCase();
    totals[currency] = (totals[currency] || 0) + Number(wallet.balance);
    return totals;
  }, {})).map(([currency, balance]) => ({ currency, balance }));
  // Debts and declared assets are currently denominated in VND. Never add
  // foreign-currency wallet balances without an explicit, reliable FX rate.
  const walletBalance = walletBalancesByCurrency.find((item) => item.currency === 'VND')?.balance || 0;
  const totalAssets = walletBalance + debtTotals.receivable;
  const totalLiabilities = debtTotals.payable + credit.total;
  const goalSaved = goals.reduce((sum, goal) => sum + Number(goal.savedAmount), 0);
  return serialize({
    income: Number(income._sum.amount || 0),
    expense: Number(expense._sum.amount || 0),
    remaining: netIncome,
    totalAssets,
    walletBalancesByCurrency,
    totalLiabilities, credit,
    netWorth: totalAssets - totalLiabilities,
    savingsRate: Number(income._sum.amount || 0) > 0
      ? Math.round(netIncome / Number(income._sum.amount) * 10000) / 100
      : 0,
    goalSaved,
    debtTotals,
    byCategory: categories.map((item) => ({
      categoryId: item.categoryId,
      name: categoryMap.get(item.categoryId)?.name || 'Khác',
      color: categoryMap.get(item.categoryId)?.color || '#94a3b8',
      amount: Number(item._sum.amount || 0)
    })).sort((a, b) => b.amount - a.amount),
    daily,
    monthly,
    yearly,
    recent
  });
}



router.get('/spending-anomalies', async (req, res, next) => {
  try {
    const now = new Date();
    const currentStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const previousStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 3, 1));
    const currentRows = await categoryTotals(prisma, {
      by: ['categoryId'],
      where: { userId: req.userId, type: 'expense', date: { gte: currentStart, lt: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)) }, categoryId: { not: null } },
      _sum: { amount: true }
    });
    const previousRows = await categoryTotals(prisma, {
      by: ['categoryId'],
      where: { userId: req.userId, type: 'expense', date: { gte: previousStart, lt: currentStart }, categoryId: { not: null } },
      _sum: { amount: true }
    });
    const previousMap = new Map(previousRows.map((row) => [row.categoryId, Number(row._sum.amount || 0) / 3]));
    const ids = [...new Set([...currentRows, ...previousRows].map((row) => row.categoryId).filter(Boolean))];
    const categories = ids.length ? await prisma.category.findMany({ where: { userId: req.userId, id: { in: ids } }, select: { id: true, name: true, color: true } }) : [];
    const categoryMap = new Map(categories.map((category) => [category.id, category]));
    const anomalies = currentRows.map((row) => {
      const spent = Number(row._sum.amount || 0);
      const average = previousMap.get(row.categoryId) || 0;
      return { categoryId: row.categoryId, name: categoryMap.get(row.categoryId)?.name || 'Khác', color: categoryMap.get(row.categoryId)?.color || '#94a3b8', spent, previousMonthlyAverage: average, increasePercent: average > 0 ? Math.round((spent / average - 1) * 100) : null };
    }).filter((row) => row.spent >= 100000 && row.previousMonthlyAverage > 0 && row.spent >= row.previousMonthlyAverage * 1.5)
      .sort((a, b) => b.spent / b.previousMonthlyAverage - a.spent / a.previousMonthlyAverage);
    res.json({ anomalies, baselineMonths: 3, generatedAt: now.toISOString() });
  } catch (error) { next(error); }
});

router.get('/monthly-comparison', async (req, res, next) => {
  try {
    const { months } = z.object({
      months: z.coerce.number().int().min(2).max(24).default(6)
    }).parse(req.query);
    const now = new Date();
    const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
    const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - months + 1, 1));
    const rows = await groupedTimeline(req.userId, start, end, '%Y-%m');
    const totals = new Map();
    for (const row of rows) {
      const current = totals.get(row.period) || { period: row.period, income: 0, expense: 0 };
      current[row.type] = row.amount;
      totals.set(row.period, current);
    }
    const result = [];
    for (let offset = 0; offset < months; offset += 1) {
      const date = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + offset, 1));
      const period = date.toISOString().slice(0, 7);
      const current = totals.get(period) || { period, income: 0, expense: 0 };
      const previous = result[result.length - 1];
      result.push({
        ...current,
        remaining: current.income - current.expense,
        incomeChange: previous ? (previous.income === 0 ? (current.income > 0 ? 100 : 0) : Math.round((current.income - previous.income) / previous.income * 1000) / 10) : null,
        expenseChange: previous ? (previous.expense === 0 ? (current.expense > 0 ? 100 : 0) : Math.round((current.expense - previous.expense) / previous.expense * 1000) / 10) : null
      });
    }
    res.json({ months: result, generatedAt: now.toISOString() });
  } catch (error) { next(error); }
});

router.get('/summary', async (req, res, next) => {
  try {
    const { from, to } = readDateRange(req.query);
    res.json(await reportData(req.userId, from, to));
  } catch (error) { next(error); }
});

function csvCell(value) {
  const text = value == null ? '' : String(value);
  const safe = /^[=+\-@]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}

function pdfText(value) {
  return String(value ?? '')
    .replace(/[đĐ]/g, (character) => character === 'đ' ? 'd' : 'D')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function xmlEscape(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function columnName(index) {
  let name = '';
  for (let value = index + 1; value > 0; value = Math.floor((value - 1) / 26)) {
    name = String.fromCharCode(65 + (value - 1) % 26) + name;
  }
  return name;
}

function createXlsx(header, rows) {
  const sheetRows = [header, ...rows].map((row, rowIndex) => {
    const cells = row.map((value, colIndex) => {
      const reference = `${columnName(colIndex)}${rowIndex + 1}`;
      if (typeof value === 'number' && Number.isFinite(value)) {
        return `<c r="${reference}"><v>${value}</v></c>`;
      }
      return `<c r="${reference}" t="inlineStr"><is><t xml:space="preserve">${xmlEscape(value)}</t></is></c>`;
    }).join('');
    return `<row r="${rowIndex + 1}">${cells}</row>`;
  }).join('');
  const entries = {
    '[Content_Types].xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`,
    '_rels/.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Giao dịch" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
    'xl/worksheets/sheet1.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${sheetRows}</sheetData></worksheet>`
  };
  return zipSync(Object.fromEntries(Object.entries(entries).map(([name, text]) => [name, new TextEncoder().encode(text)])));
}

router.get('/export', verifiedEmailRequired, async (req, res, next) => {
  try {
    const { from, to } = readDateRange(req.query);
    const format = z.enum(['csv', 'xlsx', 'pdf']).default('csv').parse(req.query.format);
    const transactions = await prisma.transaction.findMany({
      where: transactionWhere(req.userId, from, to),
      include: withDetails,
      orderBy: { date: 'desc' },
      take: 10000
    });
    const rows = allocatedRows(transactions).map((item) => [
      item.date.toISOString(),
      item.type === 'income' ? 'Thu nhập' : 'Chi tiêu',
      item.category?.name || 'Khác',
      item.wallet.name,
      item.merchant || '',
      item.note || '',
      Number(item.amount)
    ]);
    const header = ['Thời gian', 'Loại', 'Danh mục', 'Ví', 'Đối tác', 'Ghi chú', 'Số tiền'];
    const suffix = `${from ? from.toISOString().slice(0, 10) : 'all'}-${to ? to.toISOString().slice(0, 10) : 'all'}`;
    if (format === 'csv') {
      const csv = `\uFEFF${[header, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n')}`;
      res.type('text/csv; charset=utf-8').attachment(`safespend-report-${suffix}.csv`).send(csv);
      return;
    }
    if (format === 'xlsx') {
      const buffer = createXlsx(header, rows);
      res.type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
        .attachment(`safespend-report-${suffix}.xlsx`).send(Buffer.from(buffer));
      return;
    }
    const doc = new PDFDocument({ margin: 40, size: 'A4', layout: 'landscape' });
    const chunks = [];
    doc.on('data', (chunk) => chunks.push(chunk));
    const completed = new Promise((resolve, reject) => {
      doc.on('end', resolve);
      doc.on('error', reject);
    });
    doc.fontSize(18).text('SafeSpend - Transaction Report');
    doc.moveDown().fontSize(9).text(`${from?.toISOString().slice(0, 10) || 'All'} - ${to?.toISOString().slice(0, 10) || 'Now'}`);
    doc.moveDown();
    doc.fontSize(8).text(pdfText(header.join('  |  ')));
    doc.moveDown(0.5);
    for (const row of rows) {
      if (doc.y > 520) doc.addPage();
      doc.text(pdfText(row.map((cell) => String(cell ?? '')).join('  |  ')), { width: 760 });
    }
    doc.end();
    await completed;
    res.type('application/pdf').attachment(`safespend-report-${suffix}.pdf`).send(Buffer.concat(chunks));
  } catch (error) { next(error); }
});

export default router;
