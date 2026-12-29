import experiencePartFiveRoutes from './routes/experience-part-five.routes.js';
import { publicSite, siteAccess } from './services/site.js';
import advancedRoutes from './routes/advanced.routes.js';
import moneyRoutes from './routes/money.routes.js';
import ticketsRoutes from './routes/tickets.routes.js';
import trashRoutes from './routes/trash.routes.js';
import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import { ZodError } from 'zod';
import { Prisma } from '@prisma/client';
import { prisma } from './config/prisma.js';
import { browserSession } from './services/web-session.js';
import authRoutes from './routes/auth.routes.js';
import financeRoutes from './routes/finance.routes.js';
import financePartFourRoutes from './routes/finance-part-four.routes.js';
import aiRoutes from './routes/ai.routes.js';
import { adminRequired, authRequired, verifiedEmailRequired } from './middleware/auth.js';
import { runtimeMetricsMiddleware } from './services/runtime-metrics.service.js';
import workspaceRoutes from './routes/workspace.routes.js';
import adminRoutes from './routes/admin.routes.js';
import receiptsRoutes from './routes/receipts.routes.js';
import reportsRoutes from './routes/reports.routes.js';
import assetsRoutes from './routes/assets.routes.js';
import groupsRoutes from './routes/groups.routes.js';
import calendarRoutes from './routes/calendar.routes.js';
import pushRoutes from './routes/push.routes.js';
import forecastRoutes from './routes/forecast.routes.js';
import financialHealthRoutes from './routes/financial-health.routes.js';
import paymentRoutes, { webhookRouter as paymentWebhookRoutes } from './routes/payment.routes.js';

const app = express();
const allowedOrigins = (process.env.CORS_ORIGIN || 'http://localhost:5173')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);
app.use(helmet());
app.use(cors({
  credentials: true,
  exposedHeaders: ['X-Total-Count', 'X-Page', 'X-Page-Size'],
  origin(origin, callback) {
    if (!origin || allowedOrigins.includes(origin)) return callback(null, true);
    return callback(null, false);
  }
}));
app.use('/api/webhooks/payments', express.raw({ type: 'application/json', limit: '256kb' }), paymentWebhookRoutes);
app.use(express.json({ limit: '1mb' }));
app.use(runtimeMetricsMiddleware);

app.get('/api/health', async (_req, res, next) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.json({ ok: true, database: 'connected', service: 'SafeSpend API' });
  } catch (error) {
    next(error);
  }
});
app.use('/api/auth', browserSession(allowedOrigins), rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 100,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { message: 'Quá nhiều yêu cầu xác thực. Vui lòng đợi một chút rồi thử lại.' },
  skip: () => process.env.NODE_ENV === 'test'
}), authRoutes);
const adminRateLimit = rateLimit({
  windowMs: 60 * 1000,
  limit: 120,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { message: 'Quá nhiều thao tác quản trị trong thời gian ngắn. Vui lòng thử lại sau.' }
});
app.get('/api/site', publicSite);
app.use('/api', authRequired, siteAccess);
app.use('/api/admin', adminRequired, verifiedEmailRequired, adminRateLimit, adminRoutes);
app.use('/api/advanced', verifiedEmailRequired, advancedRoutes);
app.use('/api/money', verifiedEmailRequired, moneyRoutes);
app.use('/api/tickets', verifiedEmailRequired, ticketsRoutes);
app.use('/api/trash', verifiedEmailRequired, trashRoutes);
app.use('/api', financePartFourRoutes);
app.use('/api', experiencePartFiveRoutes);
app.use('/api', financeRoutes);
app.use('/api', workspaceRoutes);
app.use('/api/payments', paymentRoutes);
app.use('/api', receiptsRoutes);
app.use('/api', assetsRoutes);
app.use('/api', groupsRoutes);
app.use('/api', calendarRoutes);
app.use('/api/push', pushRoutes);
app.use('/api/reports', reportsRoutes);
app.use('/api', forecastRoutes);
app.use('/api', financialHealthRoutes);
app.use('/api/ai', rateLimit({ windowMs: 60 * 1000, limit: 120, standardHeaders: 'draft-8', legacyHeaders: false, message: { message: 'Bạn đang gửi quá nhiều yêu cầu AI. Vui lòng đợi một chút rồi thử lại.' }, skip: () => process.env.NODE_ENV === 'test' }), aiRoutes);

app.use((_req, res) => res.status(404).json({ message: 'Không tìm thấy API' }));

app.use((err, _req, res, _next) => {
  if (err instanceof ZodError) {
    return res.status(400).json({ message: err.issues[0]?.message || 'Dữ liệu không hợp lệ' });
  }
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === 'P2002') return res.status(409).json({ message: 'Dữ liệu đã tồn tại' });
    if (err.code === 'P2025') return res.status(404).json({ message: 'Không tìm thấy dữ liệu' });
    if (err.code === 'P2003') return res.status(400).json({ message: 'Tham chiếu dữ liệu không hợp lệ' });
    if (err.code === 'P2034' || (err.code === 'P2010' && err.meta?.code === '1020')) return res.status(409).json({ message: 'Dữ liệu vừa được thay đổi đồng thời; vui lòng thử lại' });
  }
  if (err instanceof SyntaxError && 'body' in err) {
    return res.status(400).json({ message: 'JSON không hợp lệ' });
  }
  if (err.name === 'MulterError') {
    return res.status(err.code === 'LIMIT_FILE_SIZE' ? 413 : 400).json({ message: 'Ảnh tải lên không hợp lệ hoặc vượt quá 10MB' });
  }
  if (err.status === 413) return res.status(413).json({ message: 'Yêu cầu vượt quá giới hạn kích thước' });
  if (Number.isInteger(err.status) && err.status >= 400 && err.status <= 599) {
    return res.status(err.status).json({ message: err.message || 'Yêu cầu không thể hoàn tất' });
  }
  console.error(err);
  res.status(500).json({ message: 'Đã xảy ra lỗi máy chủ' });
});

export default app;
