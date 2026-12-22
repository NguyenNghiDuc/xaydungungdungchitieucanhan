import { prisma } from '../config/prisma.js';

const DEFAULT_MODEL = 'qwen2.5:0.5b';
const DEFAULT_REQUEST_TIMEOUT_MS = 180_000;
const DEFAULT_CONNECT_TIMEOUT_MS = 2_500;
const DEFAULT_STARTUP_GRACE_MS = 1_800_000;
const RETRIES = 3;
const RETRY_DELAY_MS = 500;
const startedAt = Date.now();
let readinessProbeCache = { checkedAt: 0, model: null, result: null };
const READINESS_PROBE_TTL_MS = 45_000;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const errorWith = (message, code, status = 503) => Object.assign(new Error(message), { code, status });

function ollamaBaseUrl() {
  return (process.env.OLLAMA_BASE_URL || 'http://ollama:11434').trim().replace(/\/+$/, '');
}

function numericEnv(name, fallback) {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

async function readModelSetting() {
  // Compose/runtime configuration is authoritative so the auto-pulled model and API always match.
  if (process.env.OLLAMA_MODEL?.trim()) return process.env.OLLAMA_MODEL.trim();
  try {
    const setting = await prisma.systemSetting.findUnique({ where: { key: 'ai.model' } });
    return setting?.value?.trim() || process.env.OLLAMA_MODEL?.trim() || DEFAULT_MODEL;
  } catch (error) {
    // A missing optional setting must not prevent the AI status endpoint from explaining Ollama state.
    if (error?.code === 'P2021' || error?.code === 'P2022') {
      return process.env.OLLAMA_MODEL?.trim() || DEFAULT_MODEL;
    }
    throw error;
  }
}

function classifyFetchError(error, timeoutMessage = 'Yêu cầu AI đã hết thời gian chờ. Vui lòng thử lại.') {
  if (error?.name === 'TimeoutError' || error?.name === 'AbortError') {
    return errorWith(timeoutMessage, 'OLLAMA_REQUEST_TIMEOUT', 504);
  }
  if (error instanceof TypeError || error?.cause?.code) {
    return errorWith(
      'Không kết nối được dịch vụ Ollama. Kiểm tra container ollama và OLLAMA_BASE_URL=' + ollamaBaseUrl() + '.',
      'OLLAMA_UNAVAILABLE'
    );
  }
  return error;
}

async function fetchWithRetry(url, options, timeoutMs, attempts = RETRIES) {
  let lastError;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      return await fetch(url, { ...options, signal: AbortSignal.timeout(timeoutMs) });
    } catch (error) {
      lastError = classifyFetchError(error);
      if (lastError.code === 'OLLAMA_REQUEST_TIMEOUT' || attempt === attempts) throw lastError;
      await sleep(RETRY_DELAY_MS * attempt);
    }
  }
  throw lastError;
}

export async function ollamaModelStatus() {
  let model;
  try {
    model = await readModelSetting();
  } catch (error) {
    return {
      available: false, reachable: false, state: 'internal_error',
      code: 'AI_STATUS_INTERNAL_ERROR',
      message: 'Không đọc được cấu hình AI từ cơ sở dữ liệu. Vui lòng thử lại sau.'
    };
  }
  const baseUrl = ollamaBaseUrl();
  try {
    const response = await fetchWithRetry(
      baseUrl + '/api/tags',
      { headers: { Accept: 'application/json' } },
      numericEnv('OLLAMA_CONNECT_TIMEOUT_MS', DEFAULT_CONNECT_TIMEOUT_MS),
      2
    );
    if (!response.ok) {
      return {
        available: false, reachable: true, state: 'internal_error', model, baseUrl,
        code: 'OLLAMA_BAD_RESPONSE',
        message: 'Ollama phản hồi lỗi HTTP ' + response.status + ' khi kiểm tra model.'
      };
    }
    const payload = await response.json();
    const models = Array.isArray(payload.models) ? payload.models : [];
    const installedModels = models.map((item) => item.name || item.model).filter(Boolean);
    const installed = installedModels.some((name) => name === model || name.split(':')[0] === model.split(':')[0] && !model.includes(':'));
    if (installed) {
      let probe = readinessProbeCache.model === model && Date.now() - readinessProbeCache.checkedAt < READINESS_PROBE_TTL_MS
        ? readinessProbeCache.result : null;
      if (!probe) {
        try {
          const probeResponse = await fetchWithRetry(baseUrl + '/api/chat', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              model, stream: false,
              messages: [{ role: 'user', content: 'Reply with OK.' }],
              options: { num_predict: 1 }
            })
          }, Math.min(numericEnv('OLLAMA_CONNECT_TIMEOUT_MS', DEFAULT_CONNECT_TIMEOUT_MS) * 4, 12_000), 1);
          if (!probeResponse.ok) throw errorWith('Ollama readiness probe returned HTTP ' + probeResponse.status + '.', 'OLLAMA_NOT_READY');
          const probePayload = await probeResponse.json();
          if (typeof probePayload.message?.content !== 'string' || !probePayload.message.content.trim()) {
            throw errorWith('Ollama model did not return generated content.', 'OLLAMA_NOT_READY');
          }
          probe = { ready: true };
        } catch (error) {
          probe = { ready: false, code: error.code || 'OLLAMA_NOT_READY' };
        }
        readinessProbeCache = { checkedAt: Date.now(), model, result: probe };
      }
      if (!probe.ready) {
        return {
          available: false, reachable: true, state: 'model_not_ready', model, baseUrl, installedModels,
          code: probe.code || 'OLLAMA_NOT_READY',
          message: 'Model ' + model + ' đã được cài nhưng chưa xác nhận sinh câu trả lời thành công. Vui lòng thử lại sau.'
        };
      }
      return {
        available: true, reachable: true, state: 'ready', model, baseUrl, installedModels,
        code: null, message: 'Ollama và model ' + model + ' đã vượt qua kiểm tra sinh câu trả lời.'
      };
    }
    const graceMs = numericEnv('OLLAMA_STARTUP_GRACE_MS', DEFAULT_STARTUP_GRACE_MS);
    const loading = Date.now() - startedAt < graceMs;
    return {
      available: false, reachable: true, state: loading ? 'model_loading' : 'model_not_found',
      model, baseUrl, installedModels,
      code: loading ? 'OLLAMA_MODEL_LOADING' : 'OLLAMA_MODEL_NOT_FOUND',
      message: loading
        ? 'Ollama đã chạy; model ' + model + ' đang được tải hoặc khởi động. Vui lòng chờ rồi thử kết nối lại.'
        : 'Ollama đang chạy nhưng chưa có model ' + model + '. Chạy docker compose run --rm ollama-model-init để tải model.'
    };
  } catch (error) {
    const mapped = classifyFetchError(error, 'Kiểm tra trạng thái Ollama quá thời gian chờ.');
    return {
      available: false, reachable: false, state: 'ollama_unavailable',
      model, baseUrl, code: mapped.code || 'OLLAMA_UNAVAILABLE',
      message: mapped.message || 'Không thể kết nối Ollama.'
    };
  }
}

export async function ollamaChat(messages, { json = false, timeoutMs = numericEnv('OLLAMA_REQUEST_TIMEOUT_MS', DEFAULT_REQUEST_TIMEOUT_MS) } = {}) {
  const status = await ollamaModelStatus();
  if (!status.available) {
    const code = status.code || 'OLLAMA_UNAVAILABLE';
    const error = errorWith(status.message, code, code === 'OLLAMA_REQUEST_TIMEOUT' ? 504 : 503);
    error.state = status.state;
    throw error;
  }
  const model = status.model;
  let response;
  try {
    response = await fetchWithRetry(ollamaBaseUrl() + '/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, stream: false, ...(json ? { format: 'json' } : {}), messages })
    }, timeoutMs);
  } catch (error) {
    throw classifyFetchError(error);
  }
  if (!response.ok) {
    const detail = (await response.text().catch(() => '')).slice(0, 500);
    const missingModel = response.status === 404 || /model.*(not found|does not exist)/i.test(detail);
    throw errorWith(
      missingModel ? 'Model ' + model + ' chưa được tải. Chạy docker compose run --rm ollama-model-init để tải model.' : 'Ollama trả về lỗi HTTP ' + response.status + '.',
      missingModel ? 'OLLAMA_MODEL_NOT_FOUND' : 'OLLAMA_BAD_RESPONSE'
    );
  }
  let payload;
  try {
    payload = await response.json();
  } catch {
    throw errorWith('Ollama trả về dữ liệu không hợp lệ.', 'OLLAMA_BAD_RESPONSE');
  }
  if (typeof payload.message?.content !== 'string' || !payload.message.content.trim()) {
    throw errorWith('Ollama trả về nội dung rỗng. Vui lòng thử lại.', 'OLLAMA_EMPTY_RESPONSE');
  }
  return payload.message.content;
}

let monitorTimer;
let lastLoggedState;
export function startOllamaReadinessMonitor() {
  if (monitorTimer) return;
  const check = async () => {
    const status = await ollamaModelStatus();
    if (status.state !== lastLoggedState) {
      lastLoggedState = status.state;
      const log = status.available ? console.info : console.warn;
      log('[SafeSpend AI] ' + status.state + ': ' + status.message);
    }
  };
  check().catch((error) => console.warn('[SafeSpend AI] Startup check failed:', error.message));
  monitorTimer = setInterval(() => {
    check().catch((error) => console.warn('[SafeSpend AI] Readiness check failed:', error.message));
  }, 30_000);
  monitorTimer.unref?.();
}
