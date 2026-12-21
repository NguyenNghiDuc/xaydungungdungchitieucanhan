import { prisma } from '../config/prisma.js';

const DEFAULT_MODEL = 'qwen2.5:3b';
const BASE_TIMEOUT_MS = 90_000;

function ollamaBaseUrl() {
  const configured = process.env.OLLAMA_BASE_URL || 'http://ollama:11434';
  return configured.trim().replace(/\/+$/, '');
}

async function readModelSetting() {
  const setting = await prisma.systemSetting.findUnique({ where: { key: 'ai.model' } });
  return setting?.value?.trim() || process.env.OLLAMA_MODEL?.trim() || DEFAULT_MODEL;
}

function mapConnectionError(error) {
  if (error?.name === 'TimeoutError' || error?.name === 'AbortError') {
    return Object.assign(new Error('Kết nối Ollama quá thời gian chờ.'), { status: 503, code: 'OLLAMA_TIMEOUT' });
  }
  if (error instanceof TypeError || error?.cause?.code) {
    return Object.assign(
      new Error('Không kết nối được Ollama tại ' + ollamaBaseUrl() + '. Kiểm tra OLLAMA_BASE_URL và trạng thái dịch vụ Ollama.'),
      { status: 503, code: 'OLLAMA_CONNECTION_FAILED' }
    );
  }
  return error;
}

export async function ollamaChat(messages, { json = false, timeoutMs = BASE_TIMEOUT_MS } = {}) {
  const model = await readModelSetting();
  let response;
  try {
    response = await fetch(ollamaBaseUrl() + '/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, stream: false, ...(json ? { format: 'json' } : {}), messages }),
      signal: AbortSignal.timeout(timeoutMs)
    });
  } catch (error) {
    throw mapConnectionError(error);
  }

  if (!response.ok) {
    const detail = (await response.text().catch(() => '')).slice(0, 500);
    const missingModel = response.status === 404 || /model.*(not found|does not exist)/i.test(detail);
    const message = missingModel
      ? 'Ollama chưa có model ' + model + '. Hãy kiểm tra container ollama-model-init.'
      : 'Ollama trả về HTTP ' + response.status + ': ' + (detail || 'không có thông tin lỗi');
    throw Object.assign(new Error(message), {
      status: 503,
      code: missingModel ? 'OLLAMA_MODEL_NOT_FOUND' : 'OLLAMA_BAD_RESPONSE'
    });
  }

  const payload = await response.json();
  if (typeof payload.message?.content !== 'string' || !payload.message.content.trim()) {
    throw Object.assign(new Error('Ollama trả về nội dung rỗng.'), { status: 503, code: 'OLLAMA_EMPTY_RESPONSE' });
  }
  return payload.message.content;
}

export async function ollamaModelStatus() {
  const model = await readModelSetting();
  const baseUrl = ollamaBaseUrl();
  try {
    const response = await fetch(baseUrl + '/api/tags', { signal: AbortSignal.timeout(5000) });
    if (!response.ok) {
      return {
        available: false, reachable: true, model, baseUrl,
        code: 'OLLAMA_BAD_RESPONSE',
        message: 'Ollama trả về HTTP ' + response.status + ' khi kiểm tra model.'
      };
    }
    const payload = await response.json();
    const models = Array.isArray(payload.models) ? payload.models : [];
    const installedModel = models.some((item) => item.name === model || item.model === model);
    return {
      available: installedModel,
      reachable: true,
      model,
      baseUrl,
      installedModels: models.map((item) => item.name || item.model).filter(Boolean),
      code: installedModel ? null : 'OLLAMA_MODEL_NOT_FOUND',
      message: installedModel
        ? 'Ollama và model đã sẵn sàng.'
        : 'Ollama đang chạy nhưng chưa cài model ' + model + '. Chờ container ollama-model-init tải model hoàn tất.'
    };
  } catch (error) {
    const mapped = mapConnectionError(error);
    return {
      available: false, reachable: false, model, baseUrl,
      code: mapped.code || 'OLLAMA_CONNECTION_FAILED',
      message: mapped.message
    };
  }
}
