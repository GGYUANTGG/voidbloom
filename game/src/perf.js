// Pure frame-time telemetry module: records rAF frame durations and summarizes
// avg/worst/p99 (1% low) and first-3s startup window without DOM dependencies.

function summarizeBasic(msList) {
  const count = msList.length;
  if (count === 0) {
    return { count: 0, avgMs: 0, avgFps: 0, worstMs: 0 };
  }
  let sum = 0;
  let worstMs = 0;
  for (let i = 0; i < count; i++) {
    const v = msList[i];
    sum += v;
    if (v > worstMs) worstMs = v;
  }
  const avgMs = sum / count;
  return {
    count,
    avgMs,
    avgFps: 1000 / avgMs,
    worstMs,
  };
}

/**
 * Pure helper summarizing an array of `{ ms, at }` frame samples.
 * Invalid durations (`<= 0`, `> 1000`, or non-finite) are ignored.
 * `first3s` covers valid samples with `0 <= at < 3000`.
 */
export function summarizeFrameSamples(samples) {
  const validMs = [];
  const first3sMs = [];
  if (Array.isArray(samples)) {
    for (let i = 0; i < samples.length; i++) {
      const s = samples[i];
      if (!s) continue;
      const ms = s.ms;
      if (!Number.isFinite(ms) || ms <= 0 || ms > 1000) continue;
      validMs.push(ms);
      if (Number.isFinite(s.at) && s.at >= 0 && s.at < 3000) {
        first3sMs.push(ms);
      }
    }
  }
  const count = validMs.length;
  if (count === 0) {
    return {
      count: 0,
      avgMs: 0,
      avgFps: 0,
      worstMs: 0,
      worstFps: 0,
      p99Ms: 0,
      onePercentLowFps: 0,
      first3s: { count: 0, avgMs: 0, avgFps: 0, worstMs: 0 },
    };
  }
  const sorted = [...validMs].sort((a, b) => a - b);
  let sum = 0;
  for (let i = 0; i < count; i++) sum += sorted[i];
  const avgMs = sum / count;
  const worstMs = sorted[count - 1];
  const p99Ms = sorted[Math.min(count - 1, Math.floor(count * 0.99))];
  return {
    count,
    avgMs,
    avgFps: 1000 / avgMs,
    worstMs,
    worstFps: 1000 / worstMs,
    p99Ms,
    onePercentLowFps: 1000 / p99Ms,
    first3s: summarizeBasic(first3sMs),
  };
}

/**
 * Bounded frame recorder with resettable epoch for first-3s tracking.
 */
export function createFrameRecorder({ maxSamples = 3600 } = {}) {
  const cap = Math.max(1, Math.floor(Number(maxSamples) || 3600));
  let buf = new Array(cap);
  let head = 0;
  let len = 0;
  let epoch = 0;
  let first3sMs = [];

  function reset(elapsedMs = 0) {
    buf = new Array(cap);
    head = 0;
    len = 0;
    epoch = Number.isFinite(elapsedMs) ? elapsedMs : 0;
    first3sMs = [];
  }

  function record(frameMs, elapsedMs) {
    if (!Number.isFinite(frameMs) || frameMs <= 0 || frameMs > 1000) return;
    const rawAt = Number.isFinite(elapsedMs) ? (elapsedMs - epoch) : 0;
    const at = rawAt < 0 ? 0 : rawAt;
    const idx = (head + len) % cap;
    if (len < cap) {
      buf[idx] = { ms: frameMs, at };
      len += 1;
    } else {
      buf[head] = { ms: frameMs, at };
      head = (head + 1) % cap;
    }
    if (at < 3000 && first3sMs.length < cap) {
      first3sMs.push(frameMs);
    }
  }

  function summary() {
    if (len === 0) {
      return {
        count: 0,
        avgMs: 0,
        avgFps: 0,
        worstMs: 0,
        worstFps: 0,
        p99Ms: 0,
        onePercentLowFps: 0,
        first3s: { count: 0, avgMs: 0, avgFps: 0, worstMs: 0 },
      };
    }
    const samples = new Array(len);
    for (let i = 0; i < len; i++) {
      samples[i] = buf[(head + i) % cap];
    }
    const result = summarizeFrameSamples(samples);
    result.first3s = summarizeBasic(first3sMs);
    return result;
  }

  return { record, reset, summary };
}
