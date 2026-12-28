import { fixtureRecommendationAgent } from './helpers.js';
// server/test/recos-service.test.js
import assert from 'node:assert/strict';
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- 死代码，延后统一删除
import { makeTestDb, makeFakeTmdb, makeFakeBangumi, makeFakeDouban, makeFakeLlm } from './helpers.js';
import { generateStanding, getCurrentRecos, gatherContext, whenRegenSettled, requestStandingRefresh } from '../src/recos/service.js';
import { markRecosStale, isRecosStale, getStandingBatchId, setStandingBatchId } from '../src/recos/state.js';

const FAKE_MOVIE = (id: any) => ({
  id, title: `片${id}`, original_title: `Movie ${id}`, release_date: '2020-01-01',
  overview: '', genres: [{ id: 18, name: '剧情' }], runtime: 100, origin_country: ['US'],
  vote_average: 8.0, vote_count: 100, poster_path: `/p${id}.jpg`, external_ids: { imdb_id: null },
});

// 「片N」按 N 在 TMDB 命中（同 recos-routes 的 fake 手法）
function deps({ chat }: any = {}) {
  return {
    recommendationAgent: fixtureRecommendationAgent,
    llm: makeFakeLlm({ chat: chat ?? (async () => JSON.stringify([
      { title: '片101', year: 2020, type: 'movie', is_anime: false, reason: '你们都爱剧情片' },
      { title: '片102', year: 2020, type: 'movie', is_anime: false, reason: '导演同款' },
    ])) }),
    tmdb: makeFakeTmdb({
      search: async (q: any) => ({ results: [{
        tmdb_id: Number(q.replace('片', '')) || 0, tmdb_type: 'movie',
        title: q, original_title: q, year: 2020,
      }] }),
      movieDetail: async (id: any) => FAKE_MOVIE(id),
    }),
    bangumi: makeFakeBangumi(),
    douban: {},   // 推荐不再 skipUpgrade；这里用无 match 的 douban，避免电影异步入队污染测试
  };
}

// 片101..片(100+n) 的 LLM 返回
const mkChat = (from: number, n: number) =>
  JSON.stringify([...Array(n)].map((_, i) => ({ title: `片${from + i}`, year: 2020, type: 'movie', reason: 'r' })));

describe('recos/service', () => {
  let db: any;
  beforeEach(() => { db = makeTestDb(); });
  afterEach(() => db.close());

  it('generateStanding 落库 validated 行 + 建 works + 清 stale', async () => {
    markRecosStale(db);
    const out = await generateStanding(db, deps(), {});
    assert.equal(out.rec_type, 'standing');
    assert.equal(out.items.length, 2);
    assert.equal(out.items[0].title, '片101');
    assert.ok(out.items[0].work_id);
    assert.equal(out.items[0].rating_source, 'tmdb');
    assert.equal(isRecosStale(db), false);
    assert.equal(getStandingBatchId(db), out.batch_id);
  });

  it('番剧推荐生成时同步升级 Bangumi（不再停留 tmdb）', async () => {
    const llm = makeFakeLlm({ chat: async () => JSON.stringify([{ title: '孤独摇滚', year: 2022, type: 'tv', is_anime: true, reason: 'r' }]) });
    const tmdb = makeFakeTmdb({
      search: async () => ({ results: [{ tmdb_id: 328609, tmdb_type: 'tv', title: '孤独摇滚！', original_title: 'ぼっち・ざ・ろっく！', year: 2022 }] }),
      tvDetail: async () => ({ id: 328609, name: '孤独摇滚！', original_name: 'ぼっち・ざ・ろっく！', first_air_date: '2022-10-08', overview: '', genres: [{ id: 16, name: '动画' }], episode_run_time: [23], origin_country: ['JP'], vote_average: 7.9, vote_count: 100, poster_path: '/t.jpg', external_ids: { imdb_id: null } }),
    });
    const bangumi = makeFakeBangumi({ searchAnime: async () => [{ bangumi_id: 328609, name: 'ぼっち・ざ・ろっく！', name_cn: '孤独摇滚！', year: 2022, score: 8.4, votes: 39589, poster_url: 'https://lain.bgm.tv/x.jpg' }] });
    const out = await generateStanding(db, { recommendationAgent: fixtureRecommendationAgent, llm, tmdb, bangumi, douban: {} }, {});
    assert.equal(out.items.length, 1);
    assert.equal(out.items[0].rating_source, 'bangumi');
    assert.equal(out.items[0].primary_rating, 8.4);
  });

  it('getCurrentRecos：空→阻塞生成；缓存→秒回不重生；stale→秒回旧批+后台重生', async () => {
    let chatCalls = 0;
    // 一轮给足 9 条可验证 → 不触发补齐轮，一次生成 = 一次 chat
    const d = deps({ chat: async () => { chatCalls++; return mkChat(101 + chatCalls * 20, 9); } });
    const r1 = await getCurrentRecos(db, d);     // 空 → 阻塞生成
    assert.equal(chatCalls, 1);
    assert.equal(r1.items.length, 9);
    const r2 = await getCurrentRecos(db, d);     // 缓存 → 不重生
    assert.equal(chatCalls, 1);
    assert.equal(r2.batch_id, r1.batch_id);
    markRecosStale(db);
    const r3 = await getCurrentRecos(db, d);     // stale → 秒回旧批次 + 后台重生成
    assert.equal(r3.stale, true);
    assert.equal(r3.batch_id, r1.batch_id);      // 返回的还是旧批
    await whenRegenSettled();                    // 等后台完成
    assert.equal(chatCalls, 2);
    const r4 = await getCurrentRecos(db, d);     // 新批已就位，stale 清除
    assert.equal(r4.stale, false);
    assert.notEqual(r4.batch_id, r1.batch_id);
    assert.equal(chatCalls, 2);
  });

  it('LLM 失败：保留旧批次、停止轮询并返回明确错误', async () => {
    await generateStanding(db, deps(), {});       // 先有一批
    const oldBatch = getStandingBatchId(db);
    markRecosStale(db);
    const bad = deps({ chat: async () => { throw new Error('llm down'); } });
    const r = await getCurrentRecos(db, bad);
    assert.equal(r.batch_id, oldBatch);           // 回落
    assert.ok(r.items.length >= 1);
    await whenRegenSettled();                     // 后台重生成失败
    assert.equal(isRecosStale(db), false);        // 停止自动轮询/重试风暴
    assert.equal(getStandingBatchId(db), oldBatch);
    const failed = await getCurrentRecos(db, bad);
    assert.equal(failed.stale, false);
    assert.equal(failed.generating, false);
    assert.equal(failed.error, 'llm_unavailable');
    assert.equal(failed.batch_id, oldBatch);
  });

  it('已知作品（已在列表）不重复推荐', async () => {
    // 先把 work 101 加入 plan，使其进入 knownKeys
    const d = deps();
    const w = await (await import('../src/routes/works.js')).upsertWork(db, d.tmdb, d.bangumi, d.douban, { tmdb_id: 101, tmdb_type: 'movie', skipUpgrade: true });
    db.prepare(`INSERT INTO plan_items (work_id, added_by, priority, status, created_at, updated_at) VALUES (?,1,0,'pending',?,?)`).run(w.id, Date.now(), Date.now());
    const out = await generateStanding(db, d, {});
    assert.deepEqual(out.items.map((i: any) => i.title), ['片102']);   // 101 被排除
  });

  it('避雷池作品（feedback not_interested）硬过滤，LLM 重复返回也不再推荐', async () => {
    const d = deps();
    // 先建 work 101 并写一条 not_interested 反馈（带 work_id）
    const w = await (await import('../src/routes/works.js')).upsertWork(db, d.tmdb, d.bangumi, d.douban, { tmdb_id: 101, tmdb_type: 'movie', skipUpgrade: true });
    db.prepare(`INSERT INTO recommendations (batch_id, rec_type, work_id, raw_title, reason, validated, feedback, created_at) VALUES ('old','standing',?,'片101','r',1,'not_interested',?)`).run(w.id, Date.now());
    // LLM 仍返回 片101 + 片102（默认 deps 的 chat）→ 101 应被避雷池硬挡
    const out = await generateStanding(db, d, {});
    assert.deepEqual(out.items.map((i: any) => i.title), ['片102']);
  });

  it('首轮掉条目不足 9 → 自动补一轮，且补充轮避雷池含首轮标题', async () => {
    let calls = 0;
    const prompts: string[] = [];
    const d = deps({ chat: async (messages: any) => {
      prompts.push(messages[1].content);
      return ++calls === 1 ? mkChat(101, 5) : mkChat(201, 8);
    } });
    const out = await generateStanding(db, d, {});
    assert.equal(calls, 2);
    assert.equal(out.items.length, 9);                 // 5 + 8 = 13 条 validated，展示上限 9
    assert.match(prompts[1], /《片101》/);             // 首轮标题进了补充轮避雷池
    assert.doesNotMatch(prompts[0], /《片101》/);
  });

  it('补充轮 LLM 失败不作废首轮结果', async () => {
    let calls = 0;
    const d = deps({ chat: async () => { if (++calls === 2) throw new Error('llm down'); return mkChat(101, 3); } });
    const out = await generateStanding(db, d, {});
    assert.equal(out.items.length, 3);
  });

  it('首轮超过原时间预算且只有7条时，仍调用补充轮交付9条新推荐', async () => {
    const initial = await generateStanding(db, deps({ chat: async () => mkChat(101, 9) }), {});
    const realNow = Date.now;
    let now = 1_000;
    let calls = 0;
    Date.now = () => now;
    try {
      const d = deps({ chat: async () => {
        calls++;
        now += 600_000;
        return calls === 1 ? mkChat(201, 7) : mkChat(301, 2);
      } });
      const out = await generateStanding(db, d, {});
      assert.equal(calls, 2);
      assert.notEqual(out.batch_id, initial.batch_id);
      assert.equal(out.items.length, 9);
      assert.equal(new Set(out.items.map((item: any) => item.work_id)).size, 9);
      assert.deepEqual(out.items.slice(0, 7).map((item: any) => item.title),
        [...Array(7)].map((_, i) => `片${201 + i}`));
      assert.deepEqual(out.items.slice(7).map((item: any) => item.title), ['片301', '片302']);
    } finally {
      Date.now = realNow;
    }
  });

  it('历史遗留的 7 条当前批次在读取时本地自愈为 9 条，不再调用 LLM', async () => {
    const initial = await generateStanding(db, deps({ chat: async () => mkChat(101, 9) }), {});
    const rows = db.prepare('SELECT * FROM recommendations WHERE batch_id = ? ORDER BY id LIMIT 7').all(initial.batch_id);
    const insert = db.prepare(`INSERT INTO recommendations
      (batch_id, rec_type, user_prompt, work_id, raw_title, raw_original_title, raw_year, raw_type, reason, validated, created_at)
      VALUES ('broken-7', @rec_type, @user_prompt, @work_id, @raw_title, @raw_original_title, @raw_year, @raw_type, @reason, @validated, @created_at)`);
    for (const row of rows) insert.run(row);
    setStandingBatchId(db, 'broken-7');

    let chatCalls = 0;
    const out = await getCurrentRecos(db, deps({ chat: async () => { chatCalls++; return '[]'; } }));
    assert.equal(out.batch_id, 'broken-7');
    assert.equal(out.items.length, 9);
    assert.equal(chatCalls, 0);
  });

  it('自定义要求生成的批次落为当前批次：再次 GET 仍是这一批并带 user_prompt', async () => {
    await generateStanding(db, deps({ chat: async () => mkChat(101, 9) }), {});
    const custom = await generateStanding(db, deps({ chat: async () => mkChat(201, 3) }), { userPrompt: '90 分钟治愈' });
    assert.equal(custom.rec_type, 'custom');
    assert.equal(custom.user_prompt, '90 分钟治愈');
    assert.equal(custom.items.length, 3);
    assert.equal(getStandingBatchId(db), custom.batch_id);
    assert.equal(isRecosStale(db), false);

    let chatCalls = 0;
    const r = await getCurrentRecos(db, deps({ chat: async () => { chatCalls++; return '[]'; } }));
    assert.equal(chatCalls, 0);
    assert.equal(r.batch_id, custom.batch_id);
    assert.equal(r.rec_type, 'custom');
    assert.equal(r.user_prompt, '90 分钟治愈');
    assert.equal(r.items.length, 3);            // 自定义批次不用片库补齐到 9
    assert.deepEqual(r.items.map((i: any) => i.title), ['片201', '片202', '片203']);
  });

  it('自定义要求一条都没核实出来 → 抛 recos_empty，当前批次不变', async () => {
    const initial = await generateStanding(db, deps({ chat: async () => mkChat(101, 9) }), {});
    await assert.rejects(
      generateStanding(db, deps({ chat: async () => '[]' }), { userPrompt: '不存在的片' }),
      (e: any) => e.code === 'recos_empty');
    assert.equal(getStandingBatchId(db), initial.batch_id);
  });

  it('stale 后台重生成沿用当前批次的自定义要求；手动换一批回到默认推荐', async () => {
    const prompts: string[] = [];
    const d = deps({ chat: async (messages: any) => {
      prompts.push(messages[1].content);
      return mkChat(101 + prompts.length * 20, 9);
    } });
    await generateStanding(db, d, {});
    const custom = await generateStanding(db, d, { userPrompt: '轻松喜剧' });
    assert.match(prompts[1], /轻松喜剧/);

    markRecosStale(db);
    const r = await getCurrentRecos(db, d);              // stale → 秒回自定义批 + 后台按同一要求重生成
    assert.equal(r.batch_id, custom.batch_id);
    assert.equal(r.user_prompt, '轻松喜剧');
    await whenRegenSettled();
    assert.match(prompts[2], /轻松喜剧/);
    const r2 = await getCurrentRecos(db, d);
    assert.notEqual(r2.batch_id, custom.batch_id);
    assert.equal(r2.rec_type, 'custom');
    assert.equal(r2.user_prompt, '轻松喜剧');

    requestStandingRefresh(db, d);                       // 手动换一批 → 默认推荐，要求清空
    await whenRegenSettled();
    assert.doesNotMatch(prompts[3], /轻松喜剧/);
    const r3 = await getCurrentRecos(db, d);
    assert.equal(r3.rec_type, 'standing');
    assert.equal(r3.user_prompt, null);
    assert.equal(r3.items.length, 9);
  });

  it('后台失败后按要求生成成功 → GET 不再带上次失败的 error', async () => {
    await generateStanding(db, deps({ chat: async () => mkChat(101, 9) }), {});
    markRecosStale(db);
    await getCurrentRecos(db, deps({ chat: async () => { throw new Error('llm down'); } }));
    await whenRegenSettled();
    const custom = await generateStanding(db, deps({ chat: async () => mkChat(201, 2) }), { userPrompt: '短番' });
    const r = await getCurrentRecos(db, deps());
    assert.equal(r.batch_id, custom.batch_id);
    assert.equal(r.error, null);
  });

  it('后台重生成在飞期间用户按要求生成了新批次 → 后台批让位，不覆盖', async () => {
    await generateStanding(db, deps({ chat: async () => mkChat(101, 9) }), {});
    let release: ((v: string) => void) | undefined;
    const slow = deps({ chat: async () => new Promise<string>(resolve => { release = resolve; }) });
    markRecosStale(db);
    await getCurrentRecos(db, slow);                     // 后台 standing 重生成起飞并卡住
    const custom = await generateStanding(db, deps({ chat: async () => mkChat(301, 2) }), { userPrompt: '短番' });
    assert.equal(getStandingBatchId(db), custom.batch_id);
    release?.(mkChat(201, 9));
    await whenRegenSettled();
    assert.equal(getStandingBatchId(db), custom.batch_id);
    const r = await getCurrentRecos(db, slow);
    assert.equal(r.error, null);                         // 让位不算失败
    assert.equal(r.user_prompt, '短番');
  });

  it('gatherContext 汇集双方与避雷池', async () => {
    const d = deps();
    const w = await (await import('../src/routes/works.js')).upsertWork(db, d.tmdb, d.bangumi, d.douban, { tmdb_id: 101, tmdb_type: 'movie', skipUpgrade: true });
    db.prepare(`INSERT INTO user_marks (user_id, work_id, status, rating, marked_at) VALUES (1, ?, 'watched', 9, ?)`).run(w.id, Date.now());
    db.prepare(`INSERT INTO recommendations (batch_id, rec_type, raw_title, reason, validated, feedback, created_at) VALUES ('b','standing','烂片A','r',0,'not_interested',?)`).run(Date.now());
    const ctx = gatherContext(db);
    assert.equal(ctx.marksA.length, 1);
    assert.ok(ctx.avoidTitles.includes('烂片A'));
    assert.ok(ctx.knownKeys.has('movie:101'));
  });
});
