import { defineStore } from 'pinia';
import { ref } from 'vue';
import { api } from '../api/index';
import { useGameMarks } from './gameMarks';
import { useGamePlan } from './gamePlan';
import type { GameReco } from '../types';

const ACTION = { want: 'want', no: 'not_interested', seen: 'already_seen' };

export const useGameRecos = defineStore('game-recos', () => {
  const items = ref<GameReco[]>([]);
  const userPrompt = ref<string | null>(null);   // 生成当前批次的自定义要求；默认推荐为 null
  const loading = ref(false);
  const generating = ref(false);
  const error = ref<string | null>(null);
  const errorMessage = ref<string | null>(null);
  const discovery = ref<{ note: string } | null>(null);
  let pollTimer: ReturnType<typeof setTimeout> | null = null;

  function stopPoll() {
    if (pollTimer) clearTimeout(pollTimer);
    pollTimer = null;
  }
  function apply(data: any) {
    items.value = data.items || [];
    userPrompt.value = data.user_prompt ?? null;
    generating.value = Boolean(data.generating);
    error.value = data.error || null;
    errorMessage.value = data.message || null;
    discovery.value = data.discovery || null;
    if (data.stale && data.generating) schedulePoll(); else stopPoll();
  }
  function schedulePoll() {
    if (pollTimer) return;
    pollTimer = setTimeout(async () => {
      pollTimer = null;
      try { apply(await api('/api/games/recos')); } catch { schedulePoll(); }
    }, 8000);
  }
  async function call(url: string, opts: RequestInit = {}) {
    loading.value = true;
    try { apply(await api(url, opts)); }
    catch (e) {
      // 反向代理先等不及断开（504）时，服务端仍会把这一批生成完并落为当前批次；
      // HTTP/2 没有状态文字，不单独处理页面就毫无提示
      error.value = e.status === 504 ? 'generation_timeout' : e.body?.error || e.message;
      errorMessage.value = e.body?.message || null;
    }
    finally { loading.value = false; }
  }
  const load = () => call('/api/games/recos');
  const refresh = () => call('/api/games/recos/refresh', { method: 'POST' });
  const custom = (prompt: string) => call('/api/games/recos/custom', { method: 'POST', body: JSON.stringify({ prompt }) });
  async function feedback(rec: GameReco, emitName: keyof typeof ACTION, priority = 0) {
    const action = ACTION[emitName];
    if (!action) return;
    items.value = items.value.filter(item => item.id !== rec.id);
    try {
      await api(`/api/games/recos/${rec.id}/feedback`, { method: 'POST', body: JSON.stringify({ action, priority }) });
      if (action === 'want') await useGamePlan().load();
      if (action === 'already_seen') await useGameMarks().load();
    } catch (e) { error.value = e.body?.error || e.message; errorMessage.value = e.body?.message || null; }
  }
  return { items, userPrompt, loading, generating, error, errorMessage, discovery, load, refresh, custom, feedback };
});
