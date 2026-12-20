import { prisma } from '../config/prisma.js';

export async function ollamaChat(messages, { json = false, timeoutMs = 90_000 } = {}) {
  const setting = await prisma.systemSetting.findUnique({ where: { key: 'ai.model' } });
  const response = await fetch(`${process.env.OLLAMA_URL || 'http://localhost:11434'}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: setting?.value || process.env.OLLAMA_MODEL || 'qwen2.5:3b',
      stream: false,
      ...(json ? { format: 'json' } : {}),
      messages
    }),
    signal: AbortSignal.timeout(timeoutMs)
  });
  if (!response.ok) throw Object.assign(new Error(`Ollama returned ${response.status}`), { status: 503 });
  const payload = await response.json();
  if (typeof payload.message?.content !== 'string' || !payload.message.content.trim()) {
    throw Object.assign(new Error('Ollama returned an empty response'), { status: 503 });
  }
  return payload.message.content;
}

export async function ollamaModelStatus() {
  const setting = await prisma.systemSetting.findUnique({ where: { key: 'ai.model' } });
  const model = setting?.value || process.env.OLLAMA_MODEL || 'qwen2.5:3b';
  let response;
  try {
    response = await fetch(`${process.env.OLLAMA_URL || 'http://localhost:11434'}/api/tags`, {
      signal: AbortSignal.timeout(3000)
    });
  } catch (error) {
    if (error instanceof TypeError || error.name === 'TimeoutError') {
      return { available: false, model };
    }
    throw error;
  }
  if (!response.ok) return { available: false, model };
  const payload = await response.json();
  return {
    available: Boolean(payload.models?.some((item) => item.name === model || item.name?.startsWith(`${model}:`))),
    model
  };
}
