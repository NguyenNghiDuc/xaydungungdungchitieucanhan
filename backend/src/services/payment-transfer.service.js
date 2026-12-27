import { createHash } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { PaymentProviderRequestError, PaymentProviderUnavailableError } from './payment-provider.js';

const transferStatuses = new Set(['PENDING', 'PROCESSING', 'SUCCESS', 'FAILED', 'REVERSED']);
const balanceHeldStatuses = ['PENDING', 'PROCESSING', 'SUCCESS'];

function requestFingerprint(input) {
  return createHash('sha256').update(JSON.stringify([
    input.fromWalletId,
    input.bankCode,
    input.accountNumber,
    input.recipientName || '',
    input.amount,
    input.note || ''
  ])).digest('hex');
}

function configuredPositiveLimit(env, name) {
  const value = Number(env[name]);
  if (!Number.isFinite(value) || value <= 0) {
    throw new PaymentProviderUnavailableError(`Chưa cấu hình giới hạn ${name} cho chuyển khoản.`);
  }
  return value;
}

function safeProviderStatus(result) {
  if (!result || !transferStatuses.has(result.status)) {
    throw new PaymentProviderRequestError('Đối tác trả về trạng thái giao dịch không hợp lệ.');
  }
  if (result.providerReference != null &&
      (typeof result.providerReference !== 'string' || result.providerReference.length > 191)) {
    throw new PaymentProviderRequestError('Mã tham chiếu đối tác không hợp lệ.');
  }
  const processedAt = result.processedAt == null ? undefined : new Date(result.processedAt);
  if (processedAt && Number.isNaN(processedAt.getTime())) {
    throw new PaymentProviderRequestError('Thời gian xử lý từ đối tác không hợp lệ.');
  }
  const failureCode = typeof result.failureCode === 'string' && /^[a-z0-9_-]{1,80}$/i.test(result.failureCode)
    ? result.failureCode
    : undefined;
  return {
    status: result.status,
    providerReference: result.providerReference || undefined,
    processedAt,
    failureCode,
    failureMessage: result.status === 'FAILED' ? 'Đối tác xác nhận giao dịch thất bại.' : undefined
  };
}

function canTransition(current, next) {
  if (current === next) return true;
  if (current === 'PENDING') return ['PROCESSING', 'SUCCESS', 'FAILED', 'REVERSED'].includes(next);
  if (current === 'PROCESSING') return ['SUCCESS', 'FAILED', 'REVERSED'].includes(next);
  return current === 'SUCCESS' && next === 'REVERSED';
}

async function callProvider(operation, call) {
  try {
    return await call();
  } catch (error) {
    if (error instanceof PaymentProviderRequestError) throw error;
    throw new PaymentProviderRequestError(`Đối tác chưa thể ${operation}.`);
  }
}

async function applyProviderStatusInTransaction(tx, transfer, update, providerName) {
  if (transfer.providerName !== providerName) {
    throw Object.assign(new Error('Đối tác không khớp với lệnh chuyển tiền.'), { status: 409 });
  }
  if (!canTransition(transfer.status, update.status)) {
    return { transfer, applied: false };
  }

  const changed = transfer.status !== update.status;
  const now = new Date();
  const result = await tx.walletTransfer.updateMany({
    where: { id: transfer.id, status: transfer.status, providerName },
    data: {
      status: update.status,
      ...(update.providerReference ? { providerReference: update.providerReference } : {}),
      ...(update.status === 'PROCESSING' && !transfer.processingStartedAt ? { processingStartedAt: now } : {}),
      ...(update.status === 'SUCCESS' || update.status === 'FAILED' ? { processedAt: update.processedAt || now } : {}),
      ...(update.status === 'REVERSED' ? { reversedAt: update.processedAt || now } : {}),
      ...(update.status === 'FAILED' ? { failureCode: update.failureCode || 'PROVIDER_FAILED', failureMessage: update.failureMessage || null } : {}),
      lastReconciledAt: now
    }
  });
  if (!result.count) throw Object.assign(new Error('Trạng thái chuyển khoản vừa được cập nhật; hãy tải lại.'), { status: 409 });

  if ((update.status === 'FAILED' && changed) || (update.status === 'REVERSED' && changed)) {
    const credited = await tx.wallet.updateMany({
      where: { id: transfer.fromWalletId, userId: transfer.userId },
      data: { balance: { increment: transfer.amount } }
    });
    if (credited.count !== 1) {
      throw Object.assign(new Error('Không thể hoàn lại số dư ví; trạng thái chưa được cập nhật.'), { status: 409 });
    }
  }

  if (changed) {
    await tx.auditLog.create({
      data: {
        actorUserId: null,
        action: `payment.transfer.${update.status.toLowerCase()}`,
        targetType: 'WalletTransfer',
        targetId: transfer.id,
        metadata: { provider: providerName, previousStatus: transfer.status, status: update.status }
      }
    });
  }

  return {
    transfer: await tx.walletTransfer.findUnique({
      where: { id: transfer.id },
      include: { fromWallet: true, toWallet: true }
    }),
    applied: changed
  };
}

export async function startProviderTransfer({
  prisma,
  provider,
  environment,
  env = process.env,
  userId,
  idempotencyKey,
  input
}) {
  const fingerprint = requestFingerprint(input);
  const existing = await prisma.walletTransfer.findFirst({
    where: { userId, idempotencyKey },
    include: { fromWallet: true, toWallet: true }
  });
  if (existing) {
    if (existing.requestFingerprint !== fingerprint) {
      throw Object.assign(new Error('Idempotency-Key đã được dùng cho thông tin giao dịch khác.'), { status: 409 });
    }
    if (existing.status !== 'PENDING' || existing.providerReference) return { transfer: existing, duplicate: true };
  }
  if (!provider) throw new PaymentProviderUnavailableError();
  if (provider.capabilities?.idempotency !== true) {
    throw new PaymentProviderUnavailableError('Đối tác chưa hỗ trợ idempotency an toàn cho lệnh chuyển tiền.');
  }

  const maxAmount = configuredPositiveLimit(env, 'PAYMENT_MAX_TRANSFER_VND');
  const dailyLimit = configuredPositiveLimit(env, 'PAYMENT_DAILY_LIMIT_VND');
  if (input.amount > maxAmount) {
    throw Object.assign(new Error('Số tiền vượt quá hạn mức cho mỗi giao dịch.'), { status: 400 });
  }

  const banks = await callProvider('lấy danh sách ngân hàng', () => provider.listBanks());
  const bank = Array.isArray(banks) && banks.find((candidate) => candidate.code === input.bankCode);
  if (!bank || typeof bank.name !== 'string' || typeof bank.code !== 'string') {
    throw Object.assign(new Error('Ngân hàng nhận không nằm trong danh sách đối tác.'), { status: 400 });
  }

  let recipientName = input.recipientName?.trim() || '';
  let recipientVerified = false;
  if (typeof provider.lookupRecipient === 'function') {
    const recipient = await callProvider('tra cứu người nhận', () =>
      provider.lookupRecipient({ bankCode: input.bankCode, accountNumber: input.accountNumber })
    );
    if (!recipient || typeof recipient.accountName !== 'string' || !recipient.accountName.trim()) {
      throw Object.assign(new Error('Không xác minh được tên người nhận từ đối tác.'), { status: 422 });
    }
    recipientName = recipient.accountName.trim().slice(0, 100);
    recipientVerified = true;
  }
  if (!recipientName) throw Object.assign(new Error('Cần nhập tên người nhận vì đối tác không hỗ trợ tra cứu.'), { status: 400 });

  const sourceWallet = await prisma.wallet.findFirst({ where: { id: input.fromWalletId, userId } });
  if (!sourceWallet) throw Object.assign(new Error('Không tìm thấy ví nguồn thuộc tài khoản.'), { status: 404 });
  if (sourceWallet.currency !== 'VND') throw Object.assign(new Error('Chuyển liên ngân hàng hiện chỉ hỗ trợ ví VND.'), { status: 400 });

  let transfer = existing;
  if (!transfer) {
    const now = new Date();
    const dayStart = new Date(now);
    dayStart.setUTCHours(0, 0, 0, 0);
    try {
      transfer = await prisma.$transaction(async (tx) => {
        const wallet = await tx.wallet.findFirst({ where: { id: input.fromWalletId, userId } });
        if (!wallet || wallet.currency !== 'VND') {
          throw Object.assign(new Error('Ví nguồn không hợp lệ hoặc không dùng VND.'), { status: 400 });
        }
        const daily = await tx.walletTransfer.aggregate({
          where: {
            userId,
            fromWalletId: wallet.id,
            providerName: provider.name,
            createdAt: { gte: dayStart },
            status: { in: balanceHeldStatuses }
          },
          _sum: { amount: true }
        });
        if (Number(daily._sum.amount || 0) + input.amount > dailyLimit) {
          throw Object.assign(new Error('Số tiền vượt quá hạn mức chuyển khoản trong ngày.'), { status: 400 });
        }
        const debited = await tx.wallet.updateMany({
          where: { id: wallet.id, userId, currency: 'VND', balance: { gte: input.amount } },
          data: { balance: { decrement: input.amount } }
        });
        if (!debited.count) throw Object.assign(new Error('Số dư ví không đủ.'), { status: 409 });
        const created = await tx.walletTransfer.create({
          data: {
            user: { connect: { id: userId } },
            fromWallet: { connect: { id: wallet.id } },
            destinationBankName: bank.name.slice(0, 80),
            destinationBankCode: bank.code.slice(0, 64),
            destinationAccount: `••••${input.accountNumber.slice(-4)}`,
            destinationAccountName: recipientName,
            amount: input.amount,
            note: input.note || null,
            status: 'PENDING',
            providerName: provider.name,
            idempotencyKey,
            requestFingerprint: fingerprint,
            environment,
            processingStartedAt: now
          },
          include: { fromWallet: true, toWallet: true }
        });
        await tx.auditLog.create({
          data: {
            actorUserId: userId,
            action: 'payment.transfer.initiated',
            targetType: 'WalletTransfer',
            targetId: created.id,
            metadata: {
              provider: provider.name,
              environment,
              amount: input.amount,
              walletId: wallet.id,
              recipientVerified
            }
          }
        });
        return created;
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      if (error.code !== 'P2002') throw error;
      const concurrent = await prisma.walletTransfer.findFirst({
        where: { userId, idempotencyKey },
        include: { fromWallet: true, toWallet: true }
      });
      if (!concurrent) throw error;
      if (concurrent.requestFingerprint !== fingerprint) {
        throw Object.assign(new Error('Idempotency-Key đã được dùng cho thông tin giao dịch khác.'), { status: 409 });
      }
      return { transfer: concurrent, duplicate: true };
    }
  }

  let providerResult;
  try {
    providerResult = await provider.initiateTransfer({
      bankCode: input.bankCode,
      accountNumber: input.accountNumber,
      recipientName,
      amount: input.amount,
      currency: 'VND',
      note: input.note || '',
      idempotencyKey
    });
  } catch (error) {
    if (error instanceof PaymentProviderRequestError && error.definitive) {
      const updated = await prisma.$transaction(async (tx) => {
        const current = await tx.walletTransfer.findUnique({ where: { id: transfer.id } });
        return applyProviderStatusInTransaction(tx, current, {
          status: 'FAILED',
          failureCode: error.code,
          failureMessage: 'Đối tác từ chối lệnh chuyển khoản.'
        }, provider.name);
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
      return { transfer: updated.transfer, duplicate: Boolean(existing) };
    }
    await prisma.walletTransfer.updateMany({
      where: { id: transfer.id, status: { in: ['PENDING', 'PROCESSING'] } },
      data: { lastReconciledAt: new Date() }
    });
    return {
      transfer: await prisma.walletTransfer.findUnique({
        where: { id: transfer.id },
        include: { fromWallet: true, toWallet: true }
      }),
      duplicate: Boolean(existing),
      awaitingProvider: true
    };
  }
  const result = safeProviderStatus(providerResult);
  const updated = await prisma.$transaction(async (tx) => {
    const current = await tx.walletTransfer.findUnique({ where: { id: transfer.id } });
    return applyProviderStatusInTransaction(tx, current, result, provider.name);
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  return { transfer: updated.transfer, duplicate: Boolean(existing) };
}

export async function reconcileProviderStatus({ prisma, transfer, provider, userId }) {
  if (!provider || provider.name !== transfer.providerName) throw new PaymentProviderUnavailableError();
  if (typeof provider.getTransferStatus !== 'function') {
    throw new PaymentProviderUnavailableError('Adapter chưa hỗ trợ truy vấn trạng thái giao dịch.');
  }
  const providerResult = await callProvider('truy vấn trạng thái', () => provider.getTransferStatus({
    providerReference: transfer.providerReference,
    idempotencyKey: transfer.idempotencyKey
  }));
  const result = safeProviderStatus(providerResult);
  return prisma.$transaction(async (tx) => {
    const current = await tx.walletTransfer.findFirst({ where: { id: transfer.id, userId } });
    if (!current) throw Object.assign(new Error('Không tìm thấy giao dịch thuộc tài khoản.'), { status: 404 });
    return applyProviderStatusInTransaction(tx, current, result, provider.name);
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
}

export async function recordVerifiedWebhook({ prisma, provider, event }) {
  if (!event || typeof event.eventId !== 'string' || !event.eventId ||
      event.eventId.trim() !== event.eventId || event.eventId.length > 191 ||
      typeof event.providerReference !== 'string' || !event.providerReference ||
      event.providerReference.length > 191) {
    throw Object.assign(new Error('Webhook không có mã sự kiện hoặc mã tham chiếu hợp lệ.'), { status: 400 });
  }
  const update = safeProviderStatus(event);
  return prisma.$transaction(async (tx) => {
    const transfer = await tx.walletTransfer.findFirst({
      where: { providerName: provider.name, providerReference: event.providerReference }
    });
    if (!transfer) throw Object.assign(new Error('Không tìm thấy lệnh chuyển tương ứng với webhook.'), { status: 404 });
    await tx.paymentWebhookReceipt.create({
      data: {
        providerName: provider.name,
        eventId: event.eventId,
        transferId: transfer.id,
        status: update.status
      }
    });
    const result = await applyProviderStatusInTransaction(tx, transfer, update, provider.name);
    await tx.paymentWebhookReceipt.updateMany({
      where: { providerName: provider.name, eventId: event.eventId },
      data: { processedAt: new Date() }
    });
    return result;
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
}
