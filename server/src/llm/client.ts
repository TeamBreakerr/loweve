// server/src/llm/client.js
const DEFAULT_TIMEOUT_MS = 60000;
const MAX_CONTENT_CHARS = 100_000;

export class LlmError extends Error {
  code: string; status: number; body: any;
  constructor(code: any, status = 0, body: any = null) {
    super(code);
    this.code = code;
    this.status = status;
    this.body = body;
  }
}

// 模型手写的 JSON 常有小毛病：} ] 前多一个逗号、末尾多一个 } 或多出一截、字符串里直接换行。
// 接口也未必真按 response_format 强制格式（如 magpie 的 codex 通道），所以解析这边要兜得住：
// 先按原样解析；不行再逐字扫一遍（跳过字符串内部），去掉收尾前多余的逗号、把字符串里的裸换行转义，
// 只取从第一个开括号起括号配平的那一段，后面多出来的一概不要。被截断（配不平）的仍然算失败。
function scanBalanced(t: string, start: number): string | null {
  let out = '';
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = start; i < t.length; i++) {
    const ch = t[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') inStr = false;
      else if (ch === '\n') { out += '\\n'; continue; }
      else if (ch === '\r') { out += '\\r'; continue; }
      else if (ch === '\t') { out += '\\t'; continue; }
      out += ch;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === '{' || ch === '[') depth++;
    else if (ch === '}' || ch === ']') {
      let j = out.length - 1;
      while (j >= 0 && /\s/.test(out[j])) j--;
      if (out[j] === ',') out = out.slice(0, j) + out.slice(j + 1);
      out += ch;
      if (--depth === 0) return out;
      continue;
    }
    out += ch;
  }
  return null;
}

function parseLenient(text: any, open: '{' | '[') {
  if (typeof text !== 'string') throw new LlmError('llm_parse');
  let t = text.trim();
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) t = fence[1].trim();
  const start = t.indexOf(open);
  const end = t.lastIndexOf(open === '{' ? '}' : ']');
  if (start === -1 || end === -1 || end < start) throw new LlmError('llm_parse');
  try { return JSON.parse(t.slice(start, end + 1)); } catch { /* 修一修再试 */ }
  const repaired = scanBalanced(t, start);
  if (repaired == null) throw new LlmError('llm_parse');
  try { return JSON.parse(repaired); } catch { throw new LlmError('llm_parse'); }
}

// 健壮解析：剥 ```json fence、从首个 [ 起取数组（容错见上），必须是数组
export function parseJsonArray(text: any) {
  const arr = parseLenient(text, '[');
  if (!Array.isArray(arr)) throw new LlmError('llm_parse');
  return arr;
}

// 同上，从首个 { 起取对象，必须是普通对象（非数组）
export function parseJsonObject(text: any) {
  const obj = parseLenient(text, '{');
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) throw new LlmError('llm_parse');
  return obj;
}

export function createLlmClient({ baseUrl, apiKey, model, reasoningEffort, resolve, fetch = globalThis.fetch, timeoutMs = DEFAULT_TIMEOUT_MS }: { baseUrl?: string; apiKey?: string; model?: string; reasoningEffort?: string; resolve?: () => any; fetch?: any; timeoutMs?: number } = {}) {
  // 静态值或 resolve()（运行时从 DB 读，设置页改完即时生效）
  const getCfg = resolve || (() => ({ baseUrl, apiKey, model, reasoningEffort }));
  const endpointReady = (c: any) => Boolean(c.baseUrl && c.apiKey);
  const ready = (c: any) => Boolean(c.baseUrl && c.apiKey && c.model);

  async function readStream(res: any) {
    const reader = res.body?.getReader?.();
    if (!reader) throw new LlmError('llm_stream_invalid');
    const decoder = new TextDecoder();
    let buffer = '';
    let content = '';

    const consumeEvent = (event: string) => {
      const data = event.split(/\r?\n/)
        .filter(line => line.startsWith('data:'))
        .map(line => line.slice(5).trimStart())
        .join('\n')
        .trim();
      if (!data || data === '[DONE]') return data === '[DONE]';
      let payload: any;
      try { payload = JSON.parse(data); } catch { return false; }
      const piece = payload.choices?.[0]?.delta?.content ?? payload.choices?.[0]?.message?.content;
      // 推理模型可能持续发送 reasoning_content；推荐 JSON 只需要最终 content。
      if (typeof piece === 'string') {
        content += piece;
        if (content.length > MAX_CONTENT_CHARS) throw new LlmError('llm_output_too_large');
      }
      return false;
    };

    while (true) {
      const { done, value } = await reader.read();
      buffer += decoder.decode(value, { stream: !done });
      const events = buffer.split(/\r?\n\r?\n/);
      buffer = events.pop() || '';
      for (const event of events) {
        if (consumeEvent(event)) return content;
      }
      if (done) {
        if (buffer.trim()) consumeEvent(buffer);
        return content;
      }
    }
  }

  // responseFormat 原样作为 response_format 发出（如 json_schema 严格模式，让模型只能吐出合法 JSON）
  // timeoutMs 传 null 表示不设客户端超时
  async function chat(messages: any, options: { timeoutMs?: number | null; responseFormat?: any } = {}) {
    const cfg = getCfg();
    if (!ready(cfg)) throw new LlmError('llm_unconfigured');
    // 流式消费让代理尽早交付响应头，并避免把大量 reasoning_content 缓存在内存里。
    // 最终仍只返回完整 content，保持上层 JSON 校验接口不变。
    // 推理深度只在配置了才传：不认识这个字段的端点不受影响
    const effort = String(cfg.reasoningEffort || '').trim();
    const body = JSON.stringify({
      model: cfg.model, messages, stream: true,
      ...(effort ? { reasoning_effort: effort } : {}),
      ...(options.responseFormat ? { response_format: options.responseFormat } : {}),
    });
    const attempts = [0, 1];
    let lastErr: any;
    // 推荐生成显式传 null：等待模型完成，不受客户端默认超时限制。
    const requestTimeoutMs = options.timeoutMs === null ? null : Math.max(1, Math.min(timeoutMs, options.timeoutMs ?? timeoutMs));
    // eslint-disable-next-line @typescript-eslint/no-unused-vars -- 循环仅用于控制重试次数，不需要下标，非死代码
    for (const i of attempts) {
      const ctrl = new AbortController();
      const timer = requestTimeoutMs === null ? null : setTimeout(() => ctrl.abort(), requestTimeoutMs);
      try {
        const endpoint = String(cfg.baseUrl).replace(/\/+$/, '');
        const res = await fetch(`${endpoint}/chat/completions`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${cfg.apiKey}`, 'Content-Type': 'application/json' },
          body,
          signal: ctrl.signal,
        });
        if (!res.ok) {
          lastErr = new LlmError('llm_http', res.status, await res.json().catch(() => ({})));
          if (res.status >= 400 && res.status < 500) throw lastErr;  // 4xx 不重试
          continue;  // 5xx 重试
        }
        const contentType = res.headers?.get?.('content-type') || '';
        let content: any;
        if (/text\/event-stream/i.test(contentType)) content = await readStream(res);
        else {
          // 少数兼容端点即使收到 stream=true 仍返回普通 JSON，保持兼容。
          const j = await res.json();
          content = j.choices?.[0]?.message?.content;
        }
        if (typeof content !== 'string' || !content.trim()) { lastErr = new LlmError('llm_empty'); continue; }
        return content;
      } catch (e) {
        if (e instanceof LlmError) { if (e.code === 'llm_http' && e.status < 500) throw e; lastErr = e; }
        else lastErr = new LlmError(e.name === 'AbortError' ? 'llm_timeout' : 'llm_network', 0, { message: e.message });
        // 相同长提示在超时后立刻完整重跑只会把一次等待放大成两次；超时交给用户显式重试。
        if (lastErr.code === 'llm_timeout') throw lastErr;
      } finally {
        if (timer !== null) clearTimeout(timer);
      }
    }
    throw lastErr;
  }

  async function listModels() {
    const cfg = getCfg();
    if (!endpointReady(cfg)) throw new LlmError('llm_unconfigured');
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const endpoint = String(cfg.baseUrl).replace(/\/+$/, '');
      const res = await fetch(`${endpoint}/models`, {
        method: 'GET',
        headers: { Authorization: `Bearer ${cfg.apiKey}` },
        signal: ctrl.signal,
      });
      if (!res.ok) throw new LlmError('llm_models_http', res.status, await res.json().catch(() => ({})));
      const body = await res.json();
      if (!Array.isArray(body?.data)) throw new LlmError('llm_models_invalid');
      const ids = body.data
        .map((entry: any) => typeof entry?.id === 'string' ? entry.id.trim() : '')
        .filter(Boolean);
      return [...new Set<string>(ids)].sort();
    } catch (e) {
      if (e instanceof LlmError) throw e;
      throw new LlmError(e.name === 'AbortError' ? 'llm_timeout' : 'llm_network', 0, { message: e.message });
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    isConfigured() { return ready(getCfg()); },
    getModel() { return getCfg().model || ''; },
    chat,
    listModels,
  };
}
