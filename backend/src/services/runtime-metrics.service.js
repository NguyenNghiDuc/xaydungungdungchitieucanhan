import os from 'node:os';
import { performance } from 'node:perf_hooks';

const startedAt = Date.now();
const windowMs = 5 * 60_000;
const samples = [];
let cpuUsage = process.cpuUsage();
let cpuCheckedAt = performance.now();
let cpuPercent = null;

const prune = (now = Date.now()) => {
  while (samples.length && now - samples[0].at > windowMs) samples.shift();
};

export function runtimeMetricsMiddleware(req, res, next) {
  if (!req.path.startsWith('/api')) return next();
  const started = performance.now();
  res.once('finish', () => {
    const now = Date.now();
    samples.push({ at: now, durationMs: performance.now() - started, statusCode: res.statusCode });
    prune(now);
  });
  next();
}

const cpuTimer = setInterval(() => {
  const now = performance.now();
  const elapsed = now - cpuCheckedAt;
  const usage = process.cpuUsage(cpuUsage);
  const cores = Math.max(1, os.cpus().length);
  cpuPercent = elapsed > 0 ? Math.min(100, ((usage.user + usage.system) / 1000 / elapsed / cores) * 100) : null;
  cpuUsage = process.cpuUsage();
  cpuCheckedAt = now;
}, 5_000);
cpuTimer.unref?.();

export function getRuntimeMetrics() {
  const now = Date.now();
  prune(now);
  const durations = samples.map((sample) => sample.durationMs).sort((a, b) => a - b);
  const errors = samples.filter((sample) => sample.statusCode >= 500).length;
  const percentile = (p) => durations.length ? Number(durations[Math.min(durations.length - 1, Math.ceil(durations.length * p) - 1)].toFixed(1)) : null;
  const memory = process.memoryUsage();
  const totalMemory = os.totalmem();
  const freeMemory = os.freemem();
  return {
    capturedAt: new Date(now),
    uptimeSeconds: Math.floor((now - startedAt) / 1000),
    cpu: { processPercent: cpuPercent, loadAverage: os.loadavg(), cores: os.cpus().length },
    memory: {
      processRssBytes: memory.rss,
      heapUsedBytes: memory.heapUsed,
      heapTotalBytes: memory.heapTotal,
      systemTotalBytes: totalMemory,
      systemFreeBytes: freeMemory,
      systemUsedPercent: Number(((1 - freeMemory / totalMemory) * 100).toFixed(1))
    },
    api: {
      windowSeconds: Math.floor(windowMs / 1000),
      requests: samples.length,
      errors5xx: errors,
      errorRatePercent: samples.length ? Number((errors / samples.length * 100).toFixed(1)) : 0,
      averageLatencyMs: durations.length ? Number((durations.reduce((sum, value) => sum + value, 0) / durations.length).toFixed(1)) : null,
      p95LatencyMs: percentile(0.95)
    }
  };
}
