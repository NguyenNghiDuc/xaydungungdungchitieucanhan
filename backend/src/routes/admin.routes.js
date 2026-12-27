import { Router } from 'express';
import { spawn } from 'node:child_process';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, readdir, stat, unlink } from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import crypto from 'node:crypto';
import { z } from 'zod';
import { prisma } from '../config/prisma.js';
import { serialize } from '../utils/serialize.js';
import { getRuntimeMetrics } from '../services/runtime-metrics.service.js';
import { ollamaModelStatus } from '../services/ollama.service.js';

const router = Router();

const backupDirectory = path.resolve(process.env.BACKUP_DIR || './backups');
const backupNamePattern = /^safespend-\d{8}T\d{6}Z-[a-f0-9]{8}\.sql$/;
let restoreInProgress = false;

function databaseConnection() {
  const url = new URL(process.env.DATABASE_URL);
  if (!['mysql:', 'mysql2:'].includes(url.protocol)) throw new Error('DATABASE_URL không phải MySQL URL');
  const database = decodeURIComponent(url.pathname.replace(/^\//, ''));
  if (!database) throw new Error('DATABASE_URL thiếu tên database');
  return { host: url.hostname, port: url.port || '3306', user: decodeURIComponent(url.username), password: decodeURIComponent(url.password), database };
}

async function pruneOldBackups() {
  const configured = Number.parseInt(process.env.BACKUP_RETENTION_COUNT || '30', 10);
  const keepCount = Number.isInteger(configured) ? Math.min(365, Math.max(1, configured)) : 30;
  const entries = await readdir(backupDirectory, { withFileTypes: true });
  const backups = await Promise.all(entries
    .filter((entry) => entry.isFile() && backupNamePattern.test(entry.name))
    .map(async (entry) => {
      const file = path.join(backupDirectory, entry.name);
      const info = await stat(file);
      return { name: entry.name, file, modifiedAt: info.mtimeMs };
    }));
  backups.sort((a, b) => b.modifiedAt - a.modifiedAt);
  const removed = [];
  for (const backup of backups.slice(keepCount)) {
    await unlink(backup.file);
    removed.push(backup.name);
  }
  return removed;
}

async function createBackupFile(actorUserId, action = 'system.backup.create') {
  const connection = databaseConnection();
  const timestamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  const name = `safespend-${timestamp}-${crypto.randomUUID().slice(0, 8)}.sql`;
  const destination = path.join(backupDirectory, name);
  let child;
  try {
    await mkdir(backupDirectory, { recursive: true, mode: 0o700 });
    const output = createWriteStream(destination, { flags: 'wx', mode: 0o600 });
    child = spawn(process.env.MYSQLDUMP_BIN || 'mysqldump', [
      '--host', connection.host, '--port', String(connection.port), '--user', connection.user,
      '--single-transaction', '--quick', '--routines', '--triggers', '--hex-blob',
      '--default-character-set=utf8mb4', connection.database
    ], { env: { ...process.env, MYSQL_PWD: connection.password }, stdio: ['ignore', 'pipe', 'pipe'] });
    let stderr = '';
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk) => { stderr = (stderr + chunk).slice(-4000); });
    const streamPromise = pipeline(child.stdout, output);
    const exitCode = await new Promise((resolve, reject) => {
      child.once('error', reject);
      child.once('close', resolve);
    });
    await streamPromise;
    if (exitCode !== 0) throw new Error(stderr || `mysqldump exited with code ${exitCode}`);
    const info = await stat(destination);
    if (!info.size) throw new Error('mysqldump tạo file rỗng');
    const prunedBackups = await pruneOldBackups().catch(() => []);
    await prisma.auditLog.create({ data: { actorUserId, action, targetType: 'DatabaseBackup', targetId: name, metadata: { sizeBytes: info.size, prunedCount: prunedBackups.length } } });
    return { name, sizeBytes: info.size, createdAt: info.mtime.toISOString(), prunedCount: prunedBackups.length };
  } catch (error) {
    child?.kill('SIGTERM');
    await unlink(destination).catch(() => {});
    throw error;
  }
}

router.get('/backups', async (_req, res, next) => {
  try {
    await mkdir(backupDirectory, { recursive: true, mode: 0o700 });
    const names = (await readdir(backupDirectory)).filter((name) => backupNamePattern.test(name));
    const items = await Promise.all(names.map(async (name) => {
      const info = await stat(path.join(backupDirectory, name));
      return { name, sizeBytes: info.size, createdAt: info.mtime.toISOString() };
    }));
    items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    res.json({ items });
  } catch (error) { next(error); }
});

router.post('/backups', async (req, res, next) => {
  try {
    const backup = await createBackupFile(req.userId);
    res.status(201).json(backup);
  } catch (error) {
    if (error.code === 'ENOENT') return res.status(503).json({ message: 'Máy chủ chưa cài mysqldump; hãy cài MySQL client để bật sao lưu.' });
    if (error instanceof TypeError || error.message?.includes('DATABASE_URL')) return res.status(503).json({ message: 'Cấu hình DATABASE_URL không hợp lệ; không thể tạo bản sao lưu.' });
    next(error);
  }
});

router.get('/backups/:name/download', async (req, res, next) => {
  try {
    const name = req.params.name;
    if (!backupNamePattern.test(name) || path.basename(name) !== name) return res.status(400).json({ message: 'Tên bản sao lưu không hợp lệ.' });
    const file = path.join(backupDirectory, name);
    const info = await stat(file);
    if (!info.isFile()) return res.status(400).json({ message: 'Bản sao lưu không hợp lệ.' });
    res.download(file, name);
  } catch (error) {
    if (error.code === 'ENOENT') return res.status(404).json({ message: 'Không tìm thấy bản sao lưu.' });
    next(error);
  }
});

router.post('/backups/:name/restore', async (req, res, next) => {
  const name = req.params.name;
  if (!backupNamePattern.test(name) || path.basename(name) !== name) {
    return res.status(400).json({ message: 'Tên bản sao lưu không hợp lệ.' });
  }
  const parsed = z.object({ confirmation: z.string().min(1).max(220) }).safeParse(req.body);
  if (!parsed.success || parsed.data.confirmation !== `RESTORE ${name}`) {
    return res.status(400).json({ message: `Để xác nhận, hãy nhập chính xác: RESTORE ${name}` });
  }
  if (restoreInProgress) return res.status(409).json({ message: 'Đang có một tiến trình khôi phục khác.' });

  restoreInProgress = true;
  let connection;
  try {
    connection = databaseConnection();
    const file = path.join(backupDirectory, name);
    const info = await stat(file);
    if (!info.isFile() || info.size === 0) return res.status(400).json({ message: 'File sao lưu rỗng hoặc không hợp lệ.' });

    // Always create a fresh recovery point before changing live financial data.
    const safetyBackup = await createBackupFile(req.userId, 'system.backup.pre_restore');
    await prisma.$disconnect();

    let child;
    try {
      child = spawn(process.env.MYSQL_BIN || 'mysql', [
        '--host', connection.host, '--port', String(connection.port), '--user', connection.user,
        '--default-character-set=utf8mb4', connection.database
      ], { env: { ...process.env, MYSQL_PWD: connection.password }, stdio: ['pipe', 'ignore', 'pipe'] });
      let stderr = '';
      child.stderr.setEncoding('utf8');
      child.stderr.on('data', (chunk) => { stderr = (stderr + chunk).slice(-4000); });
      const streamPromise = pipeline(createReadStream(file), child.stdin);
      const exitCodePromise = new Promise((resolve, reject) => {
        child.once('error', reject);
        child.once('close', resolve);
      });
      const [exitCode] = await Promise.all([exitCodePromise, streamPromise]);
      if (exitCode !== 0) throw new Error(stderr || `mysql exited with code ${exitCode}`);
    } finally {
      await prisma.$connect().catch(() => {});
    }

    await prisma.auditLog.create({
      data: {
        actorUserId: req.userId,
        action: 'system.backup.restore',
        targetType: 'DatabaseBackup',
        targetId: name,
        metadata: { safetyBackup: safetyBackup.name, sizeBytes: info.size }
      }
    });
    res.json({ restored: name, safetyBackup: safetyBackup.name, message: 'Khôi phục hoàn tất. Hệ thống đã tạo bản sao lưu an toàn trước khi khôi phục.' });
  } catch (error) {
    if (error.code === 'ENOENT') return res.status(503).json({ message: 'Máy chủ thiếu mysql hoặc mysqldump client; chưa thể khôi phục.' });
    next(error);
  } finally {
    restoreInProgress = false;
  }
});

function buildAdminDateFilter(from, to, rawTo) {
  const dateOnly = typeof rawTo === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(rawTo);
  const inclusiveTo = to && dateOnly
    ? new Date(Date.UTC(to.getUTCFullYear(), to.getUTCMonth(), to.getUTCDate(), 23, 59, 59, 999))
    : to;
  return from || inclusiveTo
    ? { date: { ...(from ? { gte: from } : {}), ...(inclusiveTo ? { lte: inclusiveTo } : {}) } }
    : {};
}


router.get('/dashboard/timeseries', async (req, res, next) => {
  try {
    const q = z.object({
      days: z.coerce.number().int().min(7).max(365).default(30)
    }).parse(req.query);
    const from = new Date();
    from.setUTCHours(0, 0, 0, 0);
    from.setUTCDate(from.getUTCDate() - q.days + 1);

    // Aggregate in MySQL instead of loading every matching transaction into Node.
    // The date range is bounded to at most 365 days and the response stays one row per day.
    const [userRows, transactionRows] = await Promise.all([
      prisma.$queryRaw`SELECT DATE_FORMAT(createdAt, '%Y-%m-%d') AS day, COUNT(*) AS total
        FROM \`User\`
        WHERE createdAt >= ${from}
        GROUP BY DATE_FORMAT(createdAt, '%Y-%m-%d')`,
      prisma.$queryRaw`SELECT DATE_FORMAT(\`date\`, '%Y-%m-%d') AS day,
          COUNT(*) AS transactions,
          COALESCE(SUM(CASE WHEN type = 'income' THEN amount ELSE 0 END), 0) AS income,
          COALESCE(SUM(CASE WHEN type = 'expense' THEN amount ELSE 0 END), 0) AS expense
        FROM \`Transaction\`
        WHERE \`date\` >= ${from}
        GROUP BY DATE_FORMAT(\`date\`, '%Y-%m-%d')`
    ]);

    const buckets = new Map();
    for (let i = 0; i < q.days; i++) {
      const date = new Date(from);
      date.setUTCDate(from.getUTCDate() + i);
      const key = date.toISOString().slice(0, 10);
      buckets.set(key, { date: key, newUsers: 0, transactions: 0, income: 0, expense: 0 });
    }
    for (const row of userRows) {
      const bucket = buckets.get(row.day);
      if (bucket) bucket.newUsers = Number(row.total);
    }
    for (const row of transactionRows) {
      const bucket = buckets.get(row.day);
      if (!bucket) continue;
      bucket.transactions = Number(row.transactions);
      bucket.income = Number(row.income);
      bucket.expense = Number(row.expense);
    }

    res.json({ days: q.days, from, to: new Date(), items: [...buckets.values()] });
  } catch (error) { next(error); }
});

router.get('/dashboard', async (_req, res, next) => {
  try {
    const [users, activeUsers, lockedUsers, admins, transactions, recentUsers, recentActivity] = await Promise.all([
      prisma.user.count(),
      prisma.user.count({ where: { status: 'active' } }),
      prisma.user.count({ where: { status: 'locked' } }),
      prisma.user.count({ where: { role: 'admin' } }),
      prisma.transaction.count(),
      prisma.user.findMany({ select: { id: true, name: true, email: true, status: true, role: true, createdAt: true }, orderBy: { createdAt: 'desc' }, take: 8 }),
      prisma.auditLog.findMany({ include: { actor: { select: { id: true, name: true, email: true } } }, orderBy: { createdAt: 'desc' }, take: 8 })
    ]);
    res.json({ users, activeUsers, lockedUsers, admins, transactions, recentUsers, recentActivity: serialize(recentActivity) });
  } catch (error) { next(error); }
});

router.get('/users', async (req, res, next) => {
  try {
    const query = z.object({
      search: z.string().trim().max(100).optional(),
      status: z.enum(['active', 'locked']).optional(),
      role: z.enum(['user', 'admin', 'operator', 'support']).optional(),
      page: z.coerce.number().int().min(1).default(1),
      limit: z.coerce.number().int().min(1).max(100).default(20)
    }).parse(req.query);
    const where = {
      ...(query.status ? { status: query.status } : {}),
      ...(query.role ? { role: query.role } : {}),
      ...(query.search ? { OR: [{ name: { contains: query.search } }, { email: { contains: query.search } }] } : {})
    };
    const [items, total] = await Promise.all([
      prisma.user.findMany({
        where,
        select: { id: true, name: true, email: true, role: true, status: true, emailVerifiedAt: true, createdAt: true, _count: { select: { transactions: true } } },
        orderBy: { createdAt: 'desc' }, skip: (query.page - 1) * query.limit, take: query.limit
      }),
      prisma.user.count({ where })
    ]);
    res.json({ items, page: query.page, limit: query.limit, total, totalPages: Math.ceil(total / query.limit) });
  } catch (error) { next(error); }
});

router.get('/users/:id', async (req, res, next) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.params.id },
      select: {
        id: true, name: true, email: true, phoneNumber: true, role: true, status: true, emailVerifiedAt: true, twoFactorEnabled: true, createdAt: true, updatedAt: true,
        _count: { select: { transactions: true, wallets: true, budgets: true, savingGoals: true, debts: true, sessions: true } },
        sessions: { select: { id: true, userAgent: true, ipAddress: true, createdAt: true, expiresAt: true, revokedAt: true }, orderBy: { createdAt: 'desc' }, take: 10 }
      }
    });
    if (!user) return res.status(404).json({ message: 'Người dùng không tồn tại' });
    res.json(serialize(user));
  } catch (error) { next(error); }
});

router.patch('/users/:id/status', async (req, res, next) => {
  try {
    const { status } = z.object({ status: z.enum(['active', 'locked']) }).strict().parse(req.body);
    const result = await prisma.$transaction(async (tx) => {
      // Serialize all admin mutations before checking the active-admin invariant.
      const activeAdmins = await tx.$queryRaw`SELECT id FROM User WHERE role = 'admin' AND status = 'active' ORDER BY id FOR UPDATE`;
      const target = await tx.user.findUnique({ where: { id: req.params.id }, select: { id: true, status: true, role: true } });
      if (!target) return { error: 'not-found' };
      if (target.id === req.userId && status === 'locked') return { error: 'self-lock' };
      if (target.status === status) return { id: target.id, status };
      if (status === 'locked' && target.role === 'admin' && activeAdmins.length <= 1) return { error: 'last-admin' };
      await tx.user.update({ where: { id: target.id }, data: { status } });
      if (status === 'locked') await tx.authSession.updateMany({ where: { userId: target.id, revokedAt: null }, data: { revokedAt: new Date() } });
      await tx.auditLog.create({ data: { actorUserId: req.userId, action: status === 'locked' ? 'user.lock' : 'user.unlock', targetType: 'User', targetId: target.id, metadata: { previousStatus: target.status, status } } });
      return { id: target.id, status };
    }, { isolationLevel: 'Serializable' });
    if (result.error === 'not-found') return res.status(404).json({ message: 'Người dùng không tồn tại' });
    if (result.error === 'self-lock') return res.status(400).json({ message: 'Không thể tự khóa tài khoản quản trị đang sử dụng' });
    if (result.error === 'last-admin') return res.status(409).json({ message: 'Không thể khóa quản trị viên hoạt động cuối cùng' });
    res.json(result);
  } catch (error) { next(error); }
});

router.patch('/users/:id/role', async (req, res, next) => {
  try {
    const { role } = z.object({ role: z.enum(['user', 'admin', 'operator', 'support']) }).strict().parse(req.body);
    const result = await prisma.$transaction(async (tx) => {
      const activeAdmins = await tx.$queryRaw`SELECT id FROM User WHERE role = 'admin' AND status = 'active' ORDER BY id FOR UPDATE`;
      const target = await tx.user.findUnique({ where: { id: req.params.id }, select: { id: true, role: true, status: true } });
      if (!target) return { error: 'not-found' };
      if (target.role === role) return { id: target.id, role };
      if (target.id === req.userId && role !== 'admin') return { error: 'self-demotion' };
      if (target.role === 'admin' && target.status === 'active' && activeAdmins.length <= 1) return { error: 'last-admin' };
      await tx.user.update({ where: { id: target.id }, data: { role } });
      await tx.auditLog.create({ data: { actorUserId: req.userId, action: role === 'admin' ? 'user.role.promote' : role === 'user' ? 'user.role.demote' : 'user.role.change', targetType: 'User', targetId: target.id, metadata: { previousRole: target.role, role } } });
      return { id: target.id, role };
    }, { isolationLevel: 'Serializable' });
    if (result.error === 'not-found') return res.status(404).json({ message: 'Người dùng không tồn tại' });
    if (result.error === 'self-demotion') return res.status(400).json({ message: 'Không thể tự hạ quyền quản trị của chính mình' });
    if (result.error === 'last-admin') return res.status(409).json({ message: 'Không thể hạ quyền quản trị viên hoạt động cuối cùng' });
    res.json(result);
  } catch (error) { next(error); }
});

router.get('/default-categories', async (_req, res, next) => {
  try { res.json(serialize(await prisma.defaultCategory.findMany({ orderBy: [{ type: 'asc' }, { name: 'asc' }] }))); }
  catch (error) { next(error); }
});

router.post('/default-categories', async (req, res, next) => {
  try {
    const data = z.object({ name: z.string().trim().min(1).max(80), type: z.enum(['income', 'expense']), icon: z.string().trim().max(40).optional(), color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional() }).strict().parse(req.body);
    const category = await prisma.$transaction(async (tx) => {
      const created = await tx.defaultCategory.create({ data });
      await tx.auditLog.create({ data: { actorUserId: req.userId, action: 'category.default.create', targetType: 'DefaultCategory', targetId: created.id, metadata: { name: created.name, type: created.type } } });
      return created;
    });
    res.status(201).json(serialize(category));
  } catch (error) { next(error); }
});

router.put('/default-categories/:id', async (req, res, next) => {
  try {
    const data = z.object({ name: z.string().trim().min(1).max(80).optional(), icon: z.string().trim().max(40).optional(), color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(), isActive: z.boolean().optional() }).strict().refine((value) => Object.keys(value).length > 0, 'Cần ít nhất một trường cập nhật').parse(req.body);
    const category = await prisma.$transaction(async (tx) => {
      const result = await tx.defaultCategory.updateMany({ where: { id: req.params.id }, data });
      if (!result.count) return null;
      await tx.auditLog.create({ data: { actorUserId: req.userId, action: 'category.default.update', targetType: 'DefaultCategory', targetId: req.params.id, metadata: data } });
      return tx.defaultCategory.findUnique({ where: { id: req.params.id } });
    });
    if (!category) return res.status(404).json({ message: 'Danh mục mặc định không tồn tại' });
    res.json(serialize(category));
  } catch (error) { next(error); }
});

router.delete('/default-categories/:id', async (req, res, next) => {
  try {
    const found = await prisma.$transaction(async (tx) => {
      const result = await tx.defaultCategory.updateMany({ where: { id: req.params.id }, data: { isActive: false } });
      if (!result.count) return false;
      await tx.auditLog.create({ data: { actorUserId: req.userId, action: 'category.default.deactivate', targetType: 'DefaultCategory', targetId: req.params.id } });
      return true;
    });
    if (!found) return res.status(404).json({ message: 'Danh mục mặc định không tồn tại' });
    res.status(204).end();
  } catch (error) { next(error); }
});

router.get('/audit-logs', async (req, res, next) => {
  try {
    const query = z.object({
      limit: z.coerce.number().int().min(1).max(100).default(50),
      page: z.coerce.number().int().min(1).default(1),
      action: z.string().trim().max(120).optional(),
      actor: z.string().trim().max(120).optional(),
      targetType: z.string().trim().max(80).optional(),
      targetId: z.string().trim().max(80).optional(),
      from: z.coerce.date().optional(),
      to: z.coerce.date().optional()
    }).refine((value) => !value.from || !value.to || value.from <= value.to, {
      message: 'Thời gian bắt đầu phải trước thời gian kết thúc',
      path: ['from']
    }).parse(req.query);
    const where = {
      ...(query.action ? { action: { contains: query.action } } : {}),
      ...(query.actor ? { actor: { is: { OR: [{ email: { contains: query.actor } }, { name: { contains: query.actor } }] } } } : {}),
      ...(query.targetType ? { targetType: { contains: query.targetType } } : {}),
      ...(query.targetId ? { targetId: { contains: query.targetId } } : {}),
      ...(query.from || query.to ? { createdAt: { ...(query.from ? { gte: query.from } : {}), ...(query.to ? { lte: query.to } : {}) } } : {})
    };
    const [items, total] = await Promise.all([
      prisma.auditLog.findMany({ where, include: { actor: { select: { id: true, name: true, email: true } } }, orderBy: { createdAt: 'desc' }, skip: (query.page - 1) * query.limit, take: query.limit }),
      prisma.auditLog.count({ where })
    ]);
    res.json({ items: serialize(items), page: query.page, limit: query.limit, total, totalPages: Math.ceil(total / query.limit) });
  } catch (error) { next(error); }
});

router.get('/settings', async (_req, res, next) => {
  try {
    const item = await prisma.systemSetting.findUnique({ where: { key: 'ai.model' } });
    const environmentModel = process.env.OLLAMA_MODEL?.trim();
    const storedModel = item?.value?.trim();
    res.json({
      aiModel: environmentModel || storedModel || '',
      aiModelSource: environmentModel ? 'environment' : storedModel ? 'database' : 'unconfigured',
      aiModelEditable: !environmentModel,
      aiUrl: process.env.OLLAMA_BASE_URL || process.env.OLLAMA_URL || 'http://localhost:11434'
    });
  } catch (error) { next(error); }
});

router.put('/settings', async (req, res, next) => {
  try {
    const { aiModel } = z.object({ aiModel: z.string().trim().min(1).max(100) }).strict().parse(req.body);
    if (process.env.OLLAMA_MODEL?.trim()) {
      return res.status(409).json({
        message: 'Model AI đang được quản lý bởi biến môi trường OLLAMA_MODEL.',
        code: 'OLLAMA_MODEL_ENV_MANAGED'
      });
    }
    const setting = await prisma.$transaction(async (tx) => {
      const saved = await tx.systemSetting.upsert({ where: { key: 'ai.model' }, create: { key: 'ai.model', value: aiModel }, update: { value: aiModel } });
      await tx.auditLog.create({ data: { actorUserId: req.userId, action: 'system.ai-model.update', targetType: 'SystemSetting', targetId: saved.key, metadata: { aiModel } } });
      return saved;
    });
    res.json({ aiModel: setting.value });
  } catch (error) { next(error); }
});

router.post('/notifications', async (req, res, next) => {
  try {
    const { title, body } = z.object({ title: z.string().trim().min(1).max(180), body: z.string().trim().min(1).max(1000) }).strict().parse(req.body);
    const users = await prisma.user.findMany({ where: { status: 'active' }, select: { id: true } });
    await prisma.$transaction(async (tx) => {
      if (users.length) await tx.notification.createMany({ data: users.map((user) => ({ userId: user.id, kind: 'system', title, body })) });
      await tx.auditLog.create({ data: { actorUserId: req.userId, action: 'notification.broadcast', targetType: 'Notification', metadata: { recipients: users.length } } });
    });
    res.status(201).json({ recipients: users.length });
  } catch (error) { next(error); }
});



// Read-only cross-account administration endpoints. Financial records are never
// mutated from the admin console; account owners remain responsible for them.
router.get('/sessions', async (req, res, next) => {
  try {
    const q = z.object({
      search: z.string().trim().max(100).optional(),
      status: z.enum(['active', 'revoked', 'expired']).optional(),
      page: z.coerce.number().int().min(1).default(1),
      limit: z.coerce.number().int().min(1).max(100).default(20)
    }).parse(req.query);
    const now = new Date();
    const where = {
      ...(q.search ? { user: { is: { OR: [{ email: { contains: q.search } }, { name: { contains: q.search } }] } } } : {}),
      ...(q.status === 'active' ? { revokedAt: null, expiresAt: { gt: now }, user: { is: { status: 'active', ...(q.search ? { OR: [{ email: { contains: q.search } }, { name: { contains: q.search } }] } : {}) } } } : {}),
      ...(q.status === 'revoked' ? { revokedAt: { not: null } } : {}),
      ...(q.status === 'expired' ? { revokedAt: null, expiresAt: { lte: now } } : {})
    };
    const [items, total] = await Promise.all([
      prisma.authSession.findMany({ where, include: { user: { select: { id: true, name: true, email: true, status: true } } }, orderBy: { createdAt: 'desc' }, skip: (q.page - 1) * q.limit, take: q.limit }),
      prisma.authSession.count({ where })
    ]);
    res.json({ items: serialize(items), page: q.page, limit: q.limit, total, totalPages: Math.ceil(total / q.limit) });
  } catch (error) { next(error); }
});

router.post('/sessions/:id/revoke', async (req, res, next) => {
  try {
    const result = await prisma.$transaction(async (tx) => {
      const session = await tx.authSession.findUnique({ where: { id: req.params.id }, select: { id: true, userId: true, revokedAt: true } });
      if (!session) return 'not-found';
      if (session.revokedAt) return 'already-revoked';
      await tx.authSession.update({ where: { id: session.id }, data: { revokedAt: new Date() } });
      await tx.auditLog.create({ data: { actorUserId: req.userId, action: 'session.revoke', targetType: 'AuthSession', targetId: session.id, metadata: { userId: session.userId } } });
      return 'revoked';
    });
    if (result === 'not-found') return res.status(404).json({ message: 'Phiên đăng nhập không tồn tại' });
    res.json({ revoked: result === 'revoked' });
  } catch (error) { next(error); }
});

const adminListQuery = z.object({
  search: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20)
});
router.get('/transactions', async (req, res, next) => {
  try {
    const q = adminListQuery.parse(req.query);
    const where = q.search ? { OR: [{ note: { contains: q.search } }, { merchant: { contains: q.search } }, { user: { is: { email: { contains: q.search } } } }] } : {};
    const [items, total] = await Promise.all([
      prisma.transaction.findMany({ where, include: { user: { select: { id: true, name: true, email: true } }, wallet: { select: { id: true, name: true, currency: true } }, category: { select: { id: true, name: true, type: true } } }, orderBy: { date: 'desc' }, skip: (q.page - 1) * q.limit, take: q.limit }),
      prisma.transaction.count({ where })
    ]);
    res.json({ items: serialize(items), page: q.page, limit: q.limit, total, totalPages: Math.ceil(total / q.limit) });
  } catch (error) { next(error); }
});
router.get('/wallets', async (req, res, next) => {
  try {
    const q = adminListQuery.parse(req.query);
    const where = q.search ? { OR: [{ name: { contains: q.search } }, { user: { is: { email: { contains: q.search } } } }] } : {};
    const [items, total] = await Promise.all([
      prisma.wallet.findMany({ where, include: { user: { select: { id: true, name: true, email: true } }, _count: { select: { transactions: true } } }, orderBy: { updatedAt: 'desc' }, skip: (q.page - 1) * q.limit, take: q.limit }),
      prisma.wallet.count({ where })
    ]);
    res.json({ items: serialize(items), page: q.page, limit: q.limit, total, totalPages: Math.ceil(total / q.limit) });
  } catch (error) { next(error); }
});
router.get('/budgets', async (req, res, next) => {
  try {
    const q = adminListQuery.parse(req.query);
    const where = q.search ? { OR: [{ category: { is: { name: { contains: q.search } } } }, { user: { is: { email: { contains: q.search } } } }] } : {};
    const [items, total] = await Promise.all([
      prisma.budget.findMany({ where, include: { user: { select: { id: true, name: true, email: true } }, category: { select: { id: true, name: true, type: true } } }, orderBy: { startDate: 'desc' }, skip: (q.page - 1) * q.limit, take: q.limit }),
      prisma.budget.count({ where })
    ]);
    res.json({ items: serialize(items), page: q.page, limit: q.limit, total, totalPages: Math.ceil(total / q.limit) });
  } catch (error) { next(error); }
});
router.get('/reports', async (req, res, next) => {
  try {
    const q = z.object({ from: z.coerce.date().optional(), to: z.coerce.date().optional() }).refine(v => !v.from || !v.to || v.from <= v.to, { message: 'Khoảng ngày không hợp lệ' }).parse(req.query);
    const where = buildAdminDateFilter(q.from, q.to, req.query.to);
    const [users, transactions, wallets, budgets, totals] = await Promise.all([
      prisma.user.count(), prisma.transaction.count({ where }), prisma.wallet.count(), prisma.budget.count(),
      prisma.transaction.groupBy({ by: ['type'], where, _sum: { amount: true }, _count: { _all: true } })
    ]);
    const byType = Object.fromEntries(totals.map(x => [x.type, { amount: Number(x._sum.amount || 0), count: x._count._all }]));
    res.json({ users, transactions, wallets, budgets, income: byType.income || { amount: 0, count: 0 }, expense: byType.expense || { amount: 0, count: 0 }, net: Number(byType.income?.amount || 0) - Number(byType.expense?.amount || 0), from: q.from || null, to: q.to || null });
  } catch (error) { next(error); }
});
router.get('/reports/export.csv', async (req, res, next) => {
  try {
    const q = z.object({ from: z.coerce.date().optional(), to: z.coerce.date().optional() }).refine(v => !v.from || !v.to || v.from <= v.to, { message: 'Khoảng ngày không hợp lệ' }).parse(req.query);
    const where = buildAdminDateFilter(q.from, q.to, req.query.to);
    const rows = await prisma.transaction.findMany({
      where, include: { user: { select: { email: true, name: true } }, wallet: { select: { name: true, currency: true } }, category: { select: { name: true } } },
      orderBy: { date: 'desc' }, take: 50001
    });
    if (rows.length > 50000) {
      return res.status(413).json({
        code: 'ADMIN_CSV_EXPORT_LIMIT',
        message: 'Báo cáo có hơn 50.000 giao dịch. Hãy chọn khoảng ngày hẹp hơn để xuất đầy đủ dữ liệu.'
      });
    }
    const cell = (value, untrustedText = false) => {
      let text = String(value ?? '').replace(/[\\r\\n]+/g, ' ');
      // Prevent spreadsheet formula execution from user-controlled text fields.
      if (untrustedText && /^[\\s\\u0000-\\u001f]*[=+@-]/.test(text)) text = "'" + text;
      return '"' + text.replace(/"/g, '""') + '"';
    };
    const lines = [
      ['Date', 'User', 'Email', 'Type', 'Amount', 'Currency', 'Wallet', 'Category', 'Merchant', 'Note'].join(','),
      ...rows.map(x => [
        cell(x.date?.toISOString?.() || x.date), cell(x.user?.name, true), cell(x.user?.email, true),
        cell(x.type), cell(x.amount), cell(x.wallet?.currency || 'VND'), cell(x.wallet?.name, true),
        cell(x.category?.name, true), cell(x.merchant, true), cell(x.note, true)
      ].join(','))
    ];
    const csv = '\uFEFF' + lines.join('\r\n');
    await prisma.auditLog.create({ data: { actorUserId: req.userId, action: 'admin.report.export', targetType: 'Transaction', metadata: { rows: rows.length, from: q.from || null, to: q.to || null, format: 'csv' } } });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="safespend-admin-transactions.csv"');
    res.send(csv);
  } catch (error) { next(error); }
});

router.get('/monitoring', async (_req, res, next) => {
  try {
    const now = new Date();
    const [users, activeUsers, lockedUsers, activeSessions, expiredSessions, transactions, wallets, openDebts, pendingRiskAlerts, latestActivity, database, ai] = await Promise.all([
      prisma.user.count(), prisma.user.count({ where: { status: 'active' } }), prisma.user.count({ where: { status: 'locked' } }),
      prisma.authSession.count({ where: { revokedAt: null, expiresAt: { gt: now }, user: { status: 'active' } } }),
      prisma.authSession.count({ where: { revokedAt: null, expiresAt: { lte: now } } }),
      prisma.transaction.count(), prisma.wallet.count(), prisma.debt.count({ where: { status: { in: ['open', 'overdue'] } } }),
      prisma.riskAlert.count({ where: { status: 'pending' } }),
      prisma.auditLog.findMany({ orderBy: { createdAt: 'desc' }, take: 10, include: { actor: { select: { name: true, email: true } } } }),
      (async () => {
        const started = Date.now();
        try {
          await prisma.$queryRaw`SELECT 1`;
          return { status: 'healthy', latencyMs: Date.now() - started };
        } catch (error) {
          return { status: 'unavailable', latencyMs: Date.now() - started, message: 'Không truy vấn được MySQL.' };
        }
      })(),
      ollamaModelStatus().catch(() => ({ available: false, reachable: false, state: 'internal_error', message: 'Không lấy được trạng thái Ollama.' }))
    ]);
    const runtime = getRuntimeMetrics();
    const alerts = [];
    if (database.status !== 'healthy') alerts.push({ severity: 'critical', code: 'DATABASE_UNAVAILABLE', message: 'Không thể kết nối cơ sở dữ liệu MySQL.' });
    if (ai.available === false) alerts.push({ severity: ai.reachable ? 'warning' : 'critical', code: 'OLLAMA_UNAVAILABLE', message: ai.message || 'Dịch vụ Ollama chưa sẵn sàng.' });
    if (runtime.memory.systemUsedPercent >= 90) alerts.push({ severity: 'critical', code: 'SYSTEM_MEMORY_HIGH', message: 'RAM hệ thống đã sử dụng từ 90% trở lên.' });
    else if (runtime.memory.systemUsedPercent >= 80) alerts.push({ severity: 'warning', code: 'SYSTEM_MEMORY_ELEVATED', message: 'RAM hệ thống đã sử dụng từ 80% trở lên.' });
    if (runtime.cpu.processPercent != null && runtime.cpu.processPercent >= 85) alerts.push({ severity: 'warning', code: 'PROCESS_CPU_HIGH', message: 'CPU backend đạt từ 85% trở lên.' });
    if (runtime.api.p95LatencyMs != null && runtime.api.p95LatencyMs >= 1500) alerts.push({ severity: 'warning', code: 'API_LATENCY_HIGH', message: 'Độ trễ p95 API đạt từ 1.5 giây trở lên.' });
    if (runtime.api.requests >= 20 && runtime.api.errorRatePercent >= 5) alerts.push({ severity: 'critical', code: 'API_ERROR_RATE_HIGH', message: 'Tỷ lệ lỗi HTTP 5xx trong 5 phút đạt từ 5% trở lên.' });
    res.json({
      generatedAt: now,
      services: {
        api: { status: alerts.some((alert) => alert.severity === 'critical' && alert.code.startsWith('API_')) ? 'degraded' : 'healthy' },
        database,
        ollama: { status: ai.available ? 'healthy' : ai.reachable ? 'degraded' : 'unavailable', state: ai.state, model: ai.model || null, message: ai.message }
      },
      runtime, alerts,
      users, activeUsers, lockedUsers, activeSessions, expiredSessions, transactions, wallets, openDebts, pendingRiskAlerts,
      latestActivity: serialize(latestActivity)
    });
  } catch (error) { next(error); }
});
router.get('/notifications', async (req, res, next) => {
  try {
    const q = z.object({
      search: z.string().trim().max(100).optional(),
      page: z.coerce.number().int().min(1).default(1),
      limit: z.coerce.number().int().min(1).max(100).default(20)
    }).parse(req.query);
    const offset = (q.page - 1) * q.limit;
    const hasSearch = Boolean(q.search);
    // Aggregate recipient/read counts in MySQL so history requires only two
    // bounded-result queries, rather than loading every group and issuing N+1 counts.
    const [grouped, totalRows] = await Promise.all([
      prisma.$queryRaw`SELECT
          MIN(id) AS id,
          title,
          body,
          createdAt,
          COUNT(*) AS recipients,
          SUM(CASE WHEN readAt IS NOT NULL THEN 1 ELSE 0 END) AS readCount,
          SUM(CASE WHEN readAt IS NULL THEN 1 ELSE 0 END) AS unreadCount
        FROM \`Notification\`
        WHERE kind = 'system'
          AND (${!hasSearch} OR title LIKE CONCAT('%', ${q.search || ''}, '%') OR body LIKE CONCAT('%', ${q.search || ''}, '%'))
        GROUP BY title, body, createdAt
        ORDER BY createdAt DESC
        LIMIT ${q.limit} OFFSET ${offset}`,
      prisma.$queryRaw`SELECT COUNT(*) AS total
        FROM (
          SELECT 1
          FROM \`Notification\`
          WHERE kind = 'system'
            AND (${!hasSearch} OR title LIKE CONCAT('%', ${q.search || ''}, '%') OR body LIKE CONCAT('%', ${q.search || ''}, '%'))
          GROUP BY title, body, createdAt
        ) AS notification_groups`
    ]);
    const total = Number(totalRows[0]?.total ?? 0);
    const items = grouped.map((g) => ({
      id: g.id,
      title: g.title,
      body: g.body,
      createdAt: g.createdAt,
      recipients: Number(g.recipients),
      read: Number(g.readCount),
      unread: Number(g.unreadCount)
    }));
    res.json({ items, page: q.page, limit: q.limit, total, totalPages: Math.ceil(total / q.limit) });
  } catch (error) { next(error); }
});

router.get('/roles', async (_req, res, next) => {
  try {
    const roles = [
      { key: 'user', label: 'Người dùng', description: 'Quản lý tài chính cá nhân và gửi yêu cầu hỗ trợ.' },
      { key: 'admin', label: 'Super Admin', description: 'Quản lý tài khoản, phân quyền và cấu hình hệ thống.' },
      { key: 'operator', label: 'Admin vận hành', description: 'Xem báo cáo tổng hợp và xử lý yêu cầu hỗ trợ.' },
      { key: 'support', label: 'Hỗ trợ', description: 'Trả lời, đóng và mở lại yêu cầu của người dùng.' }
    ];
    const counts = await prisma.user.groupBy({ by: ['role'], _count: { _all: true } });
    const activeAdmins = await prisma.user.count({ where: { role: 'admin', status: 'active' } });
    res.json({
      roles: roles.map(role => ({ ...role, count: counts.find(c => c.role === role.key)?._count._all || 0 })),
      activeAdmins, permissionModel: 'role-based', customRolesSupported: false
    });
  } catch (error) { next(error); }
});


router.get('/settings/history', async (req, res, next) => {
  try {
    const q = z.object({
      page: z.coerce.number().int().min(1).default(1),
      limit: z.coerce.number().int().min(1).max(100).default(20),
      search: z.string().trim().max(100).optional()
    }).parse(req.query);
    const where = {
      OR: [
        { targetType: 'SystemSetting' },
        { targetType: 'DefaultCategory' }
      ],
      ...(q.search ? { AND: [{ OR: [
        { action: { contains: q.search } },
        { targetId: { contains: q.search } },
        { actor: { is: { OR: [
          { name: { contains: q.search } },
          { email: { contains: q.search } }
        ] } } }
      ] }] } : {})
    };
    const [items, total] = await Promise.all([
      prisma.auditLog.findMany({
        where,
        include: { actor: { select: { id: true, name: true, email: true } } },
        orderBy: { createdAt: 'desc' },
        skip: (q.page - 1) * q.limit,
        take: q.limit
      }),
      prisma.auditLog.count({ where })
    ]);
    res.json({ items: serialize(items), page: q.page, limit: q.limit, total, totalPages: Math.ceil(total / q.limit) });
  } catch (error) { next(error); }
});

export default router;
