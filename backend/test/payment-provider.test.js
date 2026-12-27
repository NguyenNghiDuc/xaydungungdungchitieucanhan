import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PaymentProviderRegistry } from '../src/services/payment-provider.js';
import { reconcileProviderStatus, recordVerifiedWebhook, startProviderTransfer } from '../src/services/payment-transfer.service.js';

function createMemoryPrisma() {
  const state = {
    wallet: { id: 'wallet-1', userId: 'user-1', currency: 'VND', balance: 12000 },
    transfers: [],
    receipts: [],
    nextId: 1
  };
  const matches = (record, where) => Object.entries(where).every(([key, value]) => {
    if (key === 'status' && value?.in) return value.in.includes(record[key]);
    if (key === 'createdAt' && value?.gte) return new Date(record.createdAt) >= value.gte;
    return record[key] === value;
  });
  const includeWallet = (transfer) => transfer && ({
    ...transfer,
    fromWallet: state.wallet,
    toWallet: null
  });
  const walletTransferApi = (draft) => ({
    async findFirst({ where }) {
      return includeWallet(draft.transfers.find((transfer) => matches(transfer, where)));
    },
    async findUnique({ where }) {
      return includeWallet(draft.transfers.find((transfer) => transfer.id === where.id));
    },
    async create({ data }) {
      const transfer = {
        id: `transfer-${draft.nextId++}`,
        userId: data.user.connect.id,
        fromWalletId: data.fromWallet.connect.id,
        providerName: data.providerName,
        providerReference: null,
        idempotencyKey: data.idempotencyKey,
        requestFingerprint: data.requestFingerprint,
        amount: data.amount,
        status: data.status,
        createdAt: new Date(),
        ...data
      };
      draft.transfers.push(transfer);
      return includeWallet(transfer);
    },
    async updateMany({ where, data }) {
      const transfer = draft.transfers.find((candidate) => matches(candidate, where));
      if (!transfer) return { count: 0 };
      Object.assign(transfer, data);
      return { count: 1 };
    },
    async aggregate({ where }) {
      const sum = draft.transfers
        .filter((transfer) => matches(transfer, where))
        .reduce((total, transfer) => total + Number(transfer.amount), 0);
      return { _sum: { amount: sum } };
    }
  });
  const txFor = (draft) => ({
    wallet: {
      async findFirst({ where }) {
        return draft.wallet.id === where.id && draft.wallet.userId === where.userId ? draft.wallet : null;
      },
      async updateMany({ where, data }) {
        if (draft.wallet.id !== where.id || draft.wallet.userId !== where.userId ||
            (where.balance?.gte != null && draft.wallet.balance < where.balance.gte)) return { count: 0 };
        if (data.balance?.decrement != null) draft.wallet.balance -= data.balance.decrement;
        if (data.balance?.increment != null) draft.wallet.balance += data.balance.increment;
        return { count: 1 };
      }
    },
    walletTransfer: walletTransferApi(draft),
    paymentWebhookReceipt: {
      async create({ data }) {
        if (draft.receipts.some((receipt) => receipt.providerName === data.providerName && receipt.eventId === data.eventId)) {
          throw Object.assign(new Error('duplicate webhook'), { code: 'P2002' });
        }
        draft.receipts.push(data);
        return data;
      },
      async updateMany({ where, data }) {
        const receipt = draft.receipts.find((candidate) => matches(candidate, where));
        if (receipt) Object.assign(receipt, data);
        return { count: receipt ? 1 : 0 };
      }
    },
    auditLog: { async create() { return {}; } }
  });
  return {
    state,
    wallet: {
      async findFirst({ where }) {
        return state.wallet.id === where.id && state.wallet.userId === where.userId ? state.wallet : null;
      }
    },
    walletTransfer: walletTransferApi(state),
    async $transaction(callback) {
      const draft = {
        wallet: { ...state.wallet },
        transfers: state.transfers.map((transfer) => ({ ...transfer })),
        receipts: state.receipts.map((receipt) => ({ ...receipt })),
        nextId: state.nextId
      };
      const result = await callback(txFor(draft));
      Object.assign(state, draft);
      return result;
    }
  };
}

const provider = {
  name: 'test-provider',
  capabilities: { idempotency: true },
  async listBanks() { return [{ code: 'BANK1', name: 'Bank One' }]; },
  async initiateTransfer({ idempotencyKey }) {
    return { status: 'PROCESSING', providerReference: `provider-ref-${idempotencyKey}` };
  },
  async getTransferStatus({ providerReference }) {
    return { status: 'PROCESSING', providerReference };
  },
  async verifyWebhook() { return null; }
};

const input = {
  fromWalletId: 'wallet-1',
  bankCode: 'BANK1',
  accountNumber: '12345678',
  recipientName: 'Test Recipient',
  amount: 5000,
  note: 'Integration test'
};

test('provider registry remains closed without credentials and locks production by default', () => {
  const adapter = {
    ...provider,
    isConfigured: ({ env }) => ({ ready: env.TEST_PROVIDER_SECRET === 'configured' })
  };
  const registry = new PaymentProviderRegistry([adapter]);
  assert.equal(registry.resolve({ PAYMENT_PROVIDER: 'test-provider' }).status.available, false);
  assert.equal(registry.resolve({
    PAYMENT_PROVIDER: 'test-provider',
    PAYMENT_ENVIRONMENT: 'PRODUCTION',
    TEST_PROVIDER_SECRET: 'configured'
  }).status.available, false);
  assert.equal(registry.resolve({
    PAYMENT_PROVIDER: 'test-provider',
    PAYMENT_ENVIRONMENT: 'SANDBOX',
    TEST_PROVIDER_SECRET: 'configured'
  }).status.available, true);
});

test('provider transfer idempotency, low balance, status reconciliation, and webhook replay do not double debit or refund', async () => {
  const prisma = createMemoryPrisma();
  const env = { PAYMENT_MAX_TRANSFER_VND: '10000', PAYMENT_DAILY_LIMIT_VND: '10000' };
  const first = await startProviderTransfer({
    prisma, provider, environment: 'SANDBOX', env, userId: 'user-1',
    idempotencyKey: 'test-key-transfer-1', input
  });
  assert.equal(first.transfer.status, 'PROCESSING');
  assert.equal(prisma.state.wallet.balance, 7000);

  const duplicate = await startProviderTransfer({
    prisma, provider, environment: 'SANDBOX', env, userId: 'user-1',
    idempotencyKey: 'test-key-transfer-1', input
  });
  assert.equal(duplicate.duplicate, true);
  assert.equal(prisma.state.transfers.length, 1);
  assert.equal(prisma.state.wallet.balance, 7000);

  await assert.rejects(startProviderTransfer({
    prisma, provider, environment: 'SANDBOX', env, userId: 'user-1',
    idempotencyKey: 'test-key-transfer-2', input: { ...input, amount: 8000 }
  }), (error) => error.status === 400);
  await assert.rejects(startProviderTransfer({
    prisma,
    provider,
    environment: 'SANDBOX',
    env: { ...env, PAYMENT_DAILY_LIMIT_VND: '20000' },
    userId: 'user-1',
    idempotencyKey: 'test-key-transfer-3',
    input: { ...input, amount: 8000 }
  }), (error) => error.status === 409);
  assert.equal(prisma.state.wallet.balance, 7000);

  const reconciled = await reconcileProviderStatus({
    prisma,
    transfer: first.transfer,
    provider,
    userId: 'user-1'
  });
  assert.equal(reconciled.transfer.status, 'PROCESSING');
  const failedEvent = {
    eventId: 'event-1',
    providerReference: 'provider-ref-test-key-transfer-1',
    status: 'FAILED',
    failureCode: 'DECLINED'
  };
  const failed = await recordVerifiedWebhook({ prisma, provider, event: failedEvent });
  assert.equal(failed.transfer.status, 'FAILED');
  assert.equal(prisma.state.wallet.balance, 12000);
  await assert.rejects(
    recordVerifiedWebhook({ prisma, provider, event: failedEvent }),
    (error) => error.code === 'P2002'
  );
  assert.equal(prisma.state.wallet.balance, 12000);
  assert.equal(prisma.state.transfers[0].status, 'FAILED');

  const second = await startProviderTransfer({
    prisma,
    provider,
    environment: 'SANDBOX',
    env,
    userId: 'user-1',
    idempotencyKey: 'test-key-transfer-4',
    input: { ...input, amount: 2000 }
  });
  assert.equal(prisma.state.wallet.balance, 10000);
  const settled = await recordVerifiedWebhook({
    prisma,
    provider,
    event: {
      eventId: 'event-2',
      providerReference: second.transfer.providerReference,
      status: 'SUCCESS'
    }
  });
  assert.equal(settled.transfer.status, 'SUCCESS');
  const reversed = await recordVerifiedWebhook({
    prisma,
    provider,
    event: {
      eventId: 'event-3',
      providerReference: second.transfer.providerReference,
      status: 'REVERSED'
    }
  });
  assert.equal(reversed.transfer.status, 'REVERSED');
  assert.equal(prisma.state.wallet.balance, 12000);
  await assert.rejects(recordVerifiedWebhook({
    prisma,
    provider,
    event: {
      eventId: 'event-3',
      providerReference: second.transfer.providerReference,
      status: 'REVERSED'
    }
  }), (error) => error.code === 'P2002');
  const repeatedReversal = await recordVerifiedWebhook({
    prisma,
    provider,
    event: {
      eventId: 'event-4',
      providerReference: second.transfer.providerReference,
      status: 'REVERSED'
    }
  });
  assert.equal(repeatedReversal.applied, false);
  assert.equal(prisma.state.wallet.balance, 12000);
});
