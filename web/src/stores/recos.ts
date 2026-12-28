// web/src/stores/recos.js
import { defineStore } from 'pinia';
import { ref } from 'vue';
import { api } from '../api/index';
import { usePlan } from './plan';
import { useMarks } from './marks';
import type { Reco } from '../types';

// 反馈按钮 emit → 后端 action
const ACTION = { want: 'want', no: 'not_interested', seen: 'already_seen' };

export const useRecos = defineStore('recos', () => {
  const items = ref<Reco[]>([]);
  const batchId = ref<string | null>(null);
  const recType = ref('standing');
  const userPrompt = ref<string | null>(null);   // 生成当前批次的自定义要求；默认推荐为 null
  const loading = ref(false);
  const generating = ref(false);
  const error = ref<string | null>(null);
  const errorMessage = ref<string | null>(null);
  const discovery = ref<{ note: string } | null>(null);

  function apply(data: any) {
    items.value = data.items || [];
    batchId.value = data.batch_id ?? null;
    recType.value = data.rec_type || 'standing';
    userPrompt.value = data.user_prompt ?? null;
    error.value = data.error || null;
    errorMessage.value = data.message || null;
    discovery.value = data.discovery || null;
    generating.value = Boolean(data.generating);
    if (data.stale && data.generating) schedulePoll(); // 后端正在后台重生成，静默轮询换新
    else stopPoll();
  }

  // 后台生成期间每 8s 查询一次，直到服务端返回完成或失败，不按等待时长中止。
  let pollTimer: ReturnType<typeof setTimeout> | null = null;
  function stopPoll() {
    if (pollTimer) clearTimeout(pollTimer);
    pollTimer = null;
  }
  function schedulePoll() {
    if (pollTimer) return;
    pollTimer = setTimeout(async () => {
      pollTimer = null;
      try { apply(await api('/api/recos')); } catch { schedulePoll(); }
    }, 8000);
  }

  async function load() {
    loading.value = true;
    try { apply(await api('/api/recos')); }
    catch (e) { error.value = e.message || 'load_failed'; }
    finally { loading.value = false; }
  }

  async function refresh() {
    loading.value = true;
    try { apply(await api('/api/recos/refresh', { method: 'POST' })); }
    catch (e) { error.value = e.body?.error || e.message; errorMessage.value = e.body?.message || null; }
    finally { loading.value = false; }
  }

  async function custom(prompt: any) {
    loading.value = true;
    try { apply(await api('/api/recos/custom', { method: 'POST', body: JSON.stringify({ prompt }) })); }
    catch (e) {
      // 反向代理先等不及断开（504）时，服务端仍会把这一批生成完并落为当前批次；
      // HTTP/2 没有状态文字，不单独处理页面就毫无提示
      error.value = e.status === 504 ? 'generation_timeout' : e.body?.error || e.message;
      errorMessage.value = e.body?.message || null;
    }
    finally { loading.value = false; }
  }

  async function feedback(rec: any, emitName: any, priority = 0) {
    const action = ACTION[emitName as keyof typeof ACTION];
    if (!action) return;
    items.value = items.value.filter(i => i.id !== rec.id);   // 本地立即移除
    try {
      await api(`/api/recos/${rec.id}/feedback`, { method: 'POST', body: JSON.stringify({ action, priority }) });
      if (action === 'want') await usePlan().load();              // 进了「想看就一起看」
      else if (action === 'already_seen') await useMarks().load(); // 进了「我已观看」
    } catch (e) { error.value = e.body?.error || e.message; errorMessage.value = e.body?.message || null; }
  }

  return { items, batchId, recType, userPrompt, loading, generating, error, errorMessage, discovery, load, refresh, custom, feedback };
});
