import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { ZodError, z } from 'zod';
import { Prisma } from '@prisma/client';
import { prisma } from '../config/prisma.js';
import { serialize } from '../utils/serialize.js';
import { verifiedEmailRequired } from '../middleware/auth.js';
import { PaymentProviderRequestError, resolvePaymentProvider, PaymentProviderUnavailableError } from '../services/payment-provider.js';
import { reconcileProviderStatus, recordVerifiedWebhook, startProviderTransfer } from '../services/payment-transfer.service.js';

const router = Router();
const accountNumberSchema = z.string().regex(/^[0-9]{4,19}$/);
const transferAmount = z.coerce.number().int().min(1000).max(9_999_999_999_999);
const transferLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 5,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  keyGenerator: (req) => req.userId || req.ip,
  message: { message: 'Bạn đã gửi nhiều lệnh chuyển khoản. Hãy đợi một phút rồi thử lại.' }
});
router.use(verifiedEmailRequired);

function providerOrUnavailable() {
  const resolved = resolvePaymentProvider();
  if (!resolved.provider) throw new PaymentProviderUnavailableError(resolved.status.reason);
  return resolved;
}

function sanitizedProviderError(error, operation) {
  if (error instanceof ZodError || Number.isInteger(error?.status)) return error;
  if (error instanceof PaymentProviderRequestError) {
    return Object.assign(new Error(`Đối tác thanh toán chưa thể ${operation}.`), {
      status: 502,
      code: 'PAYMENT_PROVIDER_REQUEST_FAILED'
    });
  }
  const safe = Object.assign(new Error(`Đối tác thanh toán chưa thể ${operation}.`), {
    status: 502,
    code: 'PAYMENT_PROVIDER_REQUEST_FAILED'
  });
  return safe;
}

router.get('/provider', (_req, res) => {
  res.json(resolvePaymentProvider().status);
});

router.get('/banks', async (_req, res, next) => {
  try {
    const { provider } = providerOrUnavailable();
    let banks;
    try { banks = await provider.listBanks(); }
    catch { throw new PaymentProviderRequestError('Provider bank lookup failed.'); }
    if (!Array.isArray(banks) || banks.length > 500) throw new Error('Invalid provider bank list');
    const normalizedBanks = banks.map((bank) => {
      if (!bank || typeof bank.code !== 'string' || !bank.code.trim() || bank.code.length > 64 ||
          typeof bank.name !== 'string' || !bank.name.trim() || bank.name.length > 120 ||
          (bank.shortName != null && (typeof bank.shortName !== 'string' || bank.shortName.length > 80))) {
        throw new Error('Invalid provider bank record');
      }
      return {
        code: bank.code.trim(),
        name: bank.name.trim(),
        ...(bank.shortName?.trim() ? { shortName: bank.shortName.trim() } : {})
      };
    });
    res.json(normalizedBanks);
  } catch (error) {
    next(sanitizedProviderError(error, 'lấy danh sách ngân hàng'));
  }
});

router.post('/recipients/lookup', async (req, res, next) => {
  try {
    const input = z.object({
      bankCode: z.string().trim().min(1).max(64),
      accountNumber: accountNumberSchema
    }).strict().parse(req.body);
    const { provider } = providerOrUnavailable();
    if (typeof provider.lookupRecipient !== 'function') {
      return res.status(501).json({ code: 'RECIPIENT_LOOKUP_UNSUPPORTED', message: 'Đối tác này không hỗ trợ tra cứu người nhận.' });
    }
    let result;
    try { result = await provider.lookupRecipient(input); }
    catch { throw new PaymentProviderRequestError('Recipient lookup failed.'); }
    if (!result || typeof result.accountName !== 'string' || !result.accountName.trim()) {
      return res.status(404).json({ message: 'Không tìm thấy người nhận.' });
    }
    res.json({ accountName: result.accountName.trim().slice(0, 100), verified: true });
  } catch (error) {
    next(sanitizedProviderError(error, 'tra cứu người nhận'));
  }
});

router.post('/transfers', transferLimiter, async (req, res, next) => {
  try {
    const idempotencyKey = z.string().trim().min(8).max(128).parse(req.get('Idempotency-Key'));
    const input = z.object({
      fromWalletId: z.string().min(1).max(191),
      bankCode: z.string().trim().min(1).max(64),
      accountNumber: accountNumberSchema,
      recipientName: z.string().trim().max(100).optional(),
      amount: transferAmount,
      note: z.string().trim().max(180).optional()
    }).strict().parse(req.body);
    const { provider, status } = resolvePaymentProvider();
    const result = await startProviderTransfer({
      prisma,
      provider,
      environment: status.environment,
      userId: req.userId,
      idempotencyKey,
      input
    });
    res.status(result.awaitingProvider || ['PENDING', 'PROCESSING'].includes(result.transfer.status) ? 202 : result.duplicate ? 200 : 201)
      .json({ transfer: serialize(result.transfer), duplicate: result.duplicate, awaitingProvider: Boolean(result.awaitingProvider) });
  } catch (error) {
    next(sanitizedProviderError(error, 'khởi tạo giao dịch'));
  }
});

router.get('/transfers/:id', async (req, res, next) => {
  try {
    const transfer = await prisma.walletTransfer.findFirst({
      where: { id: req.params.id, userId: req.userId, providerName: { not: null } },
      include: { fromWallet: true }
    });
    if (!transfer) return res.status(404).json({ message: 'Không tìm thấy giao dịch chuyển khoản.' });
    if (req.query.refresh === 'true' && ['PENDING', 'PROCESSING'].includes(transfer.status)) {
      const { provider } = providerOrUnavailable();
      const result = await reconcileProviderStatus({ prisma, transfer, provider, userId: req.userId });
      return res.json({ transfer: serialize(result.transfer), refreshed: true });
    }
    res.json({ transfer: serialize(transfer), refreshed: false });
  } catch (error) {
    next(sanitizedProviderError(error, 'kiểm tra trạng thái giao dịch'));
  }
});

export default router;

const webhookRouter = Router();
webhookRouter.post('/:provider', async (req, res, next) => {
  try {
    if (!Buffer.isBuffer(req.body)) return res.status(400).json({ message: 'Webhook phải gửi raw JSON body.' });
    const { provider } = providerOrUnavailable();
    if (provider.name.toLowerCase() !== req.params.provider.toLowerCase()) {
      return res.status(404).json({ message: 'Không tìm thấy webhook provider.' });
    }
    if (typeof provider.verifyWebhook !== 'function') {
      throw new PaymentProviderUnavailableError('Adapter chưa hỗ trợ xác minh webhook.');
    }
    let event;
    try {
      event = await provider.verifyWebhook({ rawBody: req.body, headers: req.headers });
    } catch {
      return res.status(401).json({ message: 'Chữ ký webhook không hợp lệ.' });
    }
    if (!event) return res.status(401).json({ message: 'Chữ ký webhook không hợp lệ.' });

    try {
      const result = await recordVerifiedWebhook({ prisma, provider, event });
      res.json({ received: true, duplicate: Boolean(result.duplicate), applied: result.applied });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        return res.json({ received: true, duplicate: true });
      }
      throw error;
    }
  } catch (error) {
    next(sanitizedProviderError(error, 'xử lý webhook'));
  }
});

export { webhookRouter };
