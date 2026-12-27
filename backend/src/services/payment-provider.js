const validEnvironments = new Set(['SANDBOX', 'PRODUCTION']);

export class PaymentProviderUnavailableError extends Error {
  constructor(message = 'Dịch vụ chuyển khoản chưa được cấu hình với đối tác thanh toán.') {
    super(message);
    this.name = 'PaymentProviderUnavailableError';
    this.status = 503;
    this.code = 'PAYMENT_PROVIDER_UNAVAILABLE';
  }
}

export class PaymentProviderRequestError extends Error {
  constructor(message, { definitive = false, code = 'PAYMENT_PROVIDER_ERROR' } = {}) {
    super(message);
    this.name = 'PaymentProviderRequestError';
    this.definitive = definitive;
    this.code = code;
  }
}

export class PaymentProviderRegistry {
  #adapters = new Map();

  constructor(adapters = []) {
    for (const adapter of adapters) {
      if (!adapter?.name || typeof adapter.isConfigured !== 'function') {
        throw new TypeError('Payment provider adapters must define name and isConfigured().');
      }
      const name = adapter.name.toLowerCase();
      if (this.#adapters.has(name)) throw new TypeError(`Duplicate payment provider adapter: ${name}`);
      this.#adapters.set(name, adapter);
    }
  }

  resolve(env = process.env) {
    const configuredName = env.PAYMENT_PROVIDER?.trim().toLowerCase();
    const environment = env.PAYMENT_ENVIRONMENT?.trim().toUpperCase() || 'SANDBOX';
    if (!validEnvironments.has(environment)) {
      return { provider: null, status: { available: false, provider: configuredName || null, environment, reason: 'PAYMENT_ENVIRONMENT phải là SANDBOX hoặc PRODUCTION.' } };
    }
    if (!configuredName) {
      return { provider: null, status: { available: false, provider: null, environment, reason: 'Chưa chọn đối tác thanh toán.' } };
    }
    const adapter = this.#adapters.get(configuredName);
    if (!adapter) {
      return { provider: null, status: { available: false, provider: configuredName, environment, reason: 'Chưa cài adapter chính thức cho đối tác này.' } };
    }
    const requiredMethods = ['listBanks', 'initiateTransfer', 'getTransferStatus', 'verifyWebhook'];
    const missingMethods = requiredMethods.filter((method) => typeof adapter[method] !== 'function');
    if (missingMethods.length) {
      return { provider: null, status: { available: false, provider: configuredName, environment, reason: 'Adapter chưa triển khai đầy đủ API chuyển khoản và xác minh webhook.' } };
    }
    if (environment === 'PRODUCTION' && env.PAYMENT_ENABLE_PRODUCTION !== 'true') {
      return { provider: null, status: { available: false, provider: configuredName, environment, reason: 'Môi trường PRODUCTION đang khóa.' } };
    }
    const readiness = adapter.isConfigured({ environment, env });
    if (!readiness?.ready) {
      return { provider: null, status: { available: false, provider: configuredName, environment, reason: readiness?.reason || 'Thiếu cấu hình xác thực của đối tác.' } };
    }
    return {
      provider: adapter,
      status: {
        available: true,
        provider: adapter.name,
        environment,
        recipientLookup: typeof adapter.lookupRecipient === 'function'
      }
    };
  }
}

export const paymentProviderRegistry = new PaymentProviderRegistry();

export function resolvePaymentProvider(env = process.env) {
  return paymentProviderRegistry.resolve(env);
}
