// server/test/llm.test.js
import assert from 'node:assert/strict';
import { createLlmClient, parseJsonArray, parseJsonObject, LlmError } from '../src/llm/client.js';

describe('llm/client', () => {
  it('isConfigured 需 baseUrl+apiKey+model 齐全', () => {
    assert.equal(createLlmClient({ baseUrl: 'x', apiKey: 'k', model: 'm' }).isConfigured(), true);
    assert.equal(createLlmClient({ baseUrl: '', apiKey: 'k', model: 'm' }).isConfigured(), false);
    assert.equal(createLlmClient({ baseUrl: 'x', apiKey: '', model: 'm' }).isConfigured(), false);
  });

  it('chat 构造正确请求并取 content', async () => {
    let captured: any;
    const fakeFetch = async (url: any, opts: any) => {
      captured = { url, opts };
      return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: '[]' } }] }) };
    };
    const client = createLlmClient({ baseUrl: 'http://p/v1', apiKey: 'KEY', model: 'test-model', fetch: fakeFetch });
    const out = await client.chat([{ role: 'user', content: 'hi' }]);
    assert.equal(out, '[]');
    assert.equal(captured.url, 'http://p/v1/chat/completions');
    assert.equal(captured.opts.method, 'POST');
    assert.equal(captured.opts.headers.Authorization, 'Bearer KEY');
    const body = JSON.parse(captured.opts.body);
    assert.equal(body.model, 'test-model');
    assert.deepEqual(body.messages, [{ role: 'user', content: 'hi' }]);
  });

  it('配置了推理深度才带 reasoning_effort', async () => {
    const bodies: any[] = [];
    const fakeFetch = async (_url: any, opts: any) => {
      bodies.push(JSON.parse(opts.body));
      return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: 'ok' } }] }) };
    };
    await createLlmClient({ baseUrl: 'http://p/v1', apiKey: 'K', model: 'm', reasoningEffort: 'medium', fetch: fakeFetch }).chat([]);
    await createLlmClient({ baseUrl: 'http://p/v1', apiKey: 'K', model: 'm', fetch: fakeFetch }).chat([]);
    await createLlmClient({ resolve: () => ({ baseUrl: 'http://p/v1', apiKey: 'K', model: 'm', reasoningEffort: ' high ' }), fetch: fakeFetch }).chat([]);
    assert.equal(bodies[0].reasoning_effort, 'medium');
    assert.equal(Object.hasOwn(bodies[1], 'reasoning_effort'), false);
    assert.equal(bodies[2].reasoning_effort, 'high');
  });

  it('传了 responseFormat 才带 response_format', async () => {
    const bodies: any[] = [];
    const fakeFetch = async (_url: any, opts: any) => {
      bodies.push(JSON.parse(opts.body));
      return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: '{}' } }] }) };
    };
    const client = createLlmClient({ baseUrl: 'http://p/v1', apiKey: 'K', model: 'm', fetch: fakeFetch });
    const format = { type: 'json_schema', json_schema: { name: 'x', strict: true, schema: { type: 'object' } } };
    await client.chat([], { responseFormat: format });
    await client.chat([]);
    assert.deepEqual(bodies[0].response_format, format);
    assert.equal(Object.hasOwn(bodies[1], 'response_format'), false);
  });

  it('chat 使用 SSE 流式请求，只拼接最终 content 并忽略 reasoning_content', async () => {
    let captured: any;
    const encoder = new TextEncoder();
    const chunks = [
      'data: {"choices":[{"delta":{"reasoning_content":"很长的思考"}}]}\n\n',
      'data: {"choices":[{"delta":{"content":"["}}]}\n\n',
      'data: {"choices":[{"delta":{"content":"]"}}]}\n\n',
      'data: [DONE]\n\n',
    ];
    const client = createLlmClient({
      baseUrl: 'http://p/v1', apiKey: 'KEY', model: 'test-model',
      fetch: async (url: any, opts: any) => {
        captured = { url, opts };
        return new Response(new ReadableStream({
          start(controller) {
            for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
            controller.close();
          },
        }), { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
      },
    });

    assert.equal(await client.chat([{ role: 'user', content: 'hi' }]), '[]');
    assert.equal(JSON.parse(captured.opts.body).stream, true);
  });

  it('未配置 chat 抛 LlmError', async () => {
    const client = createLlmClient({ baseUrl: '', apiKey: '', model: '' });
    await assert.rejects(() => client.chat([]), LlmError);
  });

  it('listModels 从 OpenAI 兼容 /models 探测并返回去重后的全部模型 ID', async () => {
    let captured: any;
    const client = createLlmClient({
      baseUrl: 'http://p/v1', apiKey: 'KEY', model: 'unused',
      fetch: async (url: any, opts: any) => {
        captured = { url, opts };
        return {
          ok: true,
          status: 200,
          json: async () => ({ data: [{ id: 'gpt-b' }, { id: 'gpt-a' }, { id: 'gpt-b' }, {}] }),
        };
      },
    });
    assert.deepEqual(await client.listModels(), ['gpt-a', 'gpt-b']);
    assert.equal(captured.url, 'http://p/v1/models');
    assert.equal(captured.opts.method, 'GET');
    assert.equal(captured.opts.headers.Authorization, 'Bearer KEY');
  });

  it('5xx 重试一次后抛错', async () => {
    let calls = 0;
    const client = createLlmClient({
      baseUrl: 'http://p/v1', apiKey: 'k', model: 'm',
      fetch: async () => { calls++; return { ok: false, status: 500, json: async () => ({}) }; },
    });
    await assert.rejects(() => client.chat([]), LlmError);
    assert.equal(calls, 2);  // 首次 + 1 次重试
  });

  it('超时抛 LlmError', async () => {
    let calls = 0;
    const client = createLlmClient({
      baseUrl: 'http://p/v1', apiKey: 'k', model: 'm', timeoutMs: 5,
      fetch: (_u: any, opts: any) => new Promise((_res, rej) => {
        calls++;
        opts.signal.addEventListener('abort', () => rej(Object.assign(new Error('aborted'), { name: 'AbortError' })));
      }),
    });
    await assert.rejects(() => client.chat([]), LlmError);
    assert.equal(calls, 1, '相同长请求超时后不应立刻完整重跑');
  });

  // 下面几种都是 codex/gpt-6.3-astra 生成点评时真实出过的输出结尾
  it('parseJsonObject 容错：收尾前多逗号', () => {
    assert.deepEqual(parseJsonObject('{"A":{"review":"x","rating":null},"joint_note":"……都得回来。",\n}'),
      { A: { review: 'x', rating: null }, joint_note: '……都得回来。' });
    assert.deepEqual(parseJsonObject('{\n  "speaker_map": [\n    {"speaker": "1", "who": "A"},\n  ],\n  "joint_note": "z",\n  }\n}'),
      { speaker_map: [{ speaker: '1', who: 'A' }], joint_note: 'z' });
  });

  it('parseJsonObject 容错：末尾多一个 } 或多一截，只取配平的第一段', () => {
    assert.deepEqual(parseJsonObject('{"a":1,"joint_note":"……急切劲儿。"\n  }\n}'), { a: 1, joint_note: '……急切劲儿。' });
    assert.deepEqual(parseJsonObject('{"A":{"review":"x"},"joint_note":"y","rating":null}}'),
      { A: { review: 'x' }, joint_note: 'y', rating: null });
    assert.deepEqual(parseJsonObject('{"a":1} 补充说明：{"b":2}'), { a: 1 });
  });

  it('parseJsonObject 容错：字符串里的逗号、括号、转义引号不动，裸换行转义', () => {
    assert.deepEqual(parseJsonObject('{"t":"a, } b ] \\" c\nd",}'), { t: 'a, } b ] " c\nd' });
  });

  it('parseJsonObject 截断、乱码、数组仍然失败', () => {
    assert.throws(() => parseJsonObject('{"a":"被截断'), LlmError);
    assert.throws(() => parseJsonObject('{"a": 1, "b": }'), LlmError);
    assert.throws(() => parseJsonObject('抱歉我做不到'), LlmError);
    assert.throws(() => parseJsonObject('[1]'), LlmError);
  });

  it('parseJsonArray 容错：多逗号、多一个 ]', () => {
    assert.deepEqual(parseJsonArray('[{"a":1},{"b":2},]'), [{ a: 1 }, { b: 2 }]);
    assert.deepEqual(parseJsonArray('[1,2]]'), [1, 2]);
  });

  it('显式取消超时后，慢速流式响应超过默认期限仍能完成', async () => {
    const encoder = new TextEncoder();
    const client = createLlmClient({
      baseUrl: 'http://p/v1', apiKey: 'k', model: 'm', timeoutMs: 5,
      fetch: async (_url: any, opts: any) => new Response(new ReadableStream({
        start(controller) {
          opts.signal.addEventListener('abort', () => controller.error(Object.assign(new Error('aborted'), { name: 'AbortError' })));
          setTimeout(() => {
            if (opts.signal.aborted) return;
            controller.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"[]"}}]}\n\ndata: [DONE]\n\n'));
            controller.close();
          }, 30);
        },
      }), { headers: { 'Content-Type': 'text/event-stream' } }),
    });
    assert.equal(await client.chat([], { timeoutMs: null }), '[]');
  });

  it('parseJsonArray 剥 fence + 截取数组', () => {
    assert.deepEqual(parseJsonArray('```json\n[{"a":1}]\n```'), [{ a: 1 }]);
    assert.deepEqual(parseJsonArray('前言 [1,2,3] 后语'), [1, 2, 3]);
    assert.throws(() => parseJsonArray('no array here'), LlmError);
    assert.throws(() => parseJsonArray('{"not":"array"}'), LlmError);
  });
});
