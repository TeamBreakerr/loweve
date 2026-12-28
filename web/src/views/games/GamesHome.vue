<script setup lang="ts">
import RecommendationReason from '../../components/RecommendationReason.vue';
import { recommendationTooltip, recommendationReason } from '../../utils/recommendationDisplay';
import { computed, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import { useGameRecos } from '../../stores/gameRecos';
import { useGameSessions } from '../../stores/gameSessions';
import { useGamePlan } from '../../stores/gamePlan';
import { useIdentity } from '../../stores/identity';
import GamePoster from '../../components/games/GamePoster.vue';
import GameRating from '../../components/games/GameRating.vue';
import GamePrice from '../../components/games/GamePrice.vue';
import GameContentBadge from '../../components/games/GameContentBadge.vue';
import FeedbackBtns from '../../components/FeedbackBtns.vue';
import Priority from '../../components/Priority.vue';
import Dual from '../../components/Dual.vue';
import GameAddModal from '../../components/games/GameAddModal.vue';
import GameEditModal from '../../components/games/GameEditModal.vue';
import HorizontalRail from '../../components/HorizontalRail.vue';
import { fmtWatchedShort } from '../../utils/watchedDate';
import { groupRecoTail, platformLabels, releaseLabel } from '../../utils/games';

const router = useRouter();
const identity = useIdentity();
const recos = useGameRecos();
const sessions = useGameSessions();
const plan = useGamePlan();
const intent = ref('');
const hero = computed(() => recos.items[0]);
const mids = computed(() => recos.items.slice(1, 3));
const minis = computed(() => recos.items.slice(3));
const miniRows = computed(() => groupRecoTail(minis.value));
const playingSessions = computed(() => sessions.list.filter(item => item.completed_at == null));
const completedSessions = computed(() => sessions.list.filter(item => item.completed_at != null));
const visiblePlan = computed(() => plan.list.filter(item => item.status === 'pending'));
const modalOpen = ref(false);
const modalTarget = ref('couple_played');
const editOpen = ref(false);
const editType = ref('session');
const editRecord = ref<any>(null);
const pickerOpen = ref(false);
const picked = ref<any>(null);
const pickedPriority = ref(0);

// 当前批次若是按要求生成的，进页面时把那条要求回填到输入框：刷新后看到的推荐和要求一致，
// 此时「换一批」会按同一要求重来；清空输入框再点才回到默认推荐。
onMounted(async () => {
  sessions.load(); plan.load();
  await recos.load();
  intent.value = recos.userPrompt || '';
});
function submitIntent() { if (intent.value.trim()) recos.custom(intent.value.trim()); }
function refresh() { intent.value.trim() ? submitIntent() : recos.refresh(); }
function feedback(item: any, action: 'want' | 'no' | 'seen') {
  if (action === 'want') { picked.value = item; pickedPriority.value = 0; pickerOpen.value = true; }
  else recos.feedback(item, action);
}
function confirmWant() { if (picked.value) recos.feedback(picked.value, 'want', pickedPriority.value); pickerOpen.value = false; }
function openAdd(target: string) { modalTarget.value = target; modalOpen.value = true; }
function openEdit(type: string, record: any) { editType.value = type; editRecord.value = record; editOpen.value = true; }
function work(id: number) { router.push(`/games/work/${id}`); }
function facts(item: any) { return [releaseLabel(item), ...platformLabels(item.platforms).slice(0, 2)]; }
function miniRank(rowIndex: number, index: number) { return miniRows.value.slice(0, rowIndex).reduce((count, row) => count + row.length, 0) + index + 4; }
</script>

<template>
  <main class="page games-home">
    <section class="section game-section">
      <div class="section__head"><div><span class="game-section__index">01</span><h2 class="section__title">下一款一起玩什么</h2></div><button class="btn btn--icon btn--ghost" data-tip="换一批" :disabled="recos.loading || recos.generating" @click="refresh"><svg class="btn__ic" :class="{ 'spin-loop': recos.loading || recos.generating }" viewBox="0 0 24 24"><path d="M21 12a9 9 0 1 1-2.6-6.4M21 3v6h-6"/></svg></button></div>
      <div class="game-intent"><svg viewBox="0 0 24 24"><path d="M8 8h8a5 5 0 0 1 4.7 6.7l-1 2.8a2 2 0 0 1-3.3.8L14 16h-4l-2.4 2.3a2 2 0 0 1-3.3-.8l-1-2.8A5 5 0 0 1 8 8Z"/><path d="M7 12v4M5 14h4M17 13h.01M19 15h.01"/></svg><input v-model="intent" @keyup.enter="submitIntent" placeholder="例如「本地双人解谜」「允许单人 RPG」「看看未发售期待作」"/><button :disabled="recos.loading || recos.generating" @click="submitIntent">推荐<svg viewBox="0 0 24 24"><path d="m9 18 6-6-6-6"/></svg></button></div>
      <div v-if="recos.loading || recos.generating" class="game-loading"><span class="game-loading__pad">✦</span>{{ recos.generating ? '新一批游戏正在后台匹配，当前推荐仍可浏览…' : '正在读取你们的游戏口味…' }}</div>
      <p v-if="recos.error && recos.items.length" class="game-error-note">
        {{ recos.errorMessage || (recos.error === 'generation_timeout' ? '这次生成比较久，后台还在继续，过几分钟刷新页面看看。'
         : recos.error === 'custom_empty' ? '没找到符合这条要求的游戏，已保留当前推荐，换个说法试试？'
         : '推荐更新失败，已保留上一批推荐，请稍后重试。') }}
      </p>
      <p v-if="recos.error && !recos.items.length && !recos.loading" class="game-empty">{{ recos.errorMessage || (recos.error === 'llm_unconfigured' ? 'AI 推荐尚未启用，可先手动添加游戏。' : '游戏推荐暂时不可用，请稍后重试。') }}</p>

      <template v-if="recos.items.length">
        <div class="game-rank-top" :class="{ 'is-solo': recos.items.length === 1, 'is-pair': recos.items.length === 2 }">
          <article :title="recommendationTooltip(hero)" v-if="hero" class="game-rank game-rank--hero">
            <span class="game-rank__num">01</span><GamePoster :url="hero.poster_url" :fallback="hero.header_url" :state="hero.release_state" @click="work(hero.work_id)" />
            <div class="game-rank__body"><div class="game-rank__info"><span class="game-rank__label">TOP MATCH</span><h3 @click="work(hero.work_id)">{{ hero.title }}</h3><GameContentBadge :work="hero"/><p v-if="hero.original_title" class="game-rank__original">{{ hero.original_title }}</p><div class="game-rank__tags"><div class="game-reco-facts"><span v-for="fact in facts(hero)" :key="fact">{{ fact }}</span></div><div class="game-rank__meta"><GameRating :work="hero"/><GamePrice :work="hero"/><span v-if="hero.supports_together" class="game-chip">双人可玩</span></div></div></div><div class="game-rank__reason"><span>WHY THIS GAME</span><RecommendationReason :text="recommendationReason(hero)" :work-title="hero.title" /><small v-if="hero.confidence_note">{{ hero.confidence_note }}</small></div><div class="game-rank__actions"><FeedbackBtns want-label="想和你一起玩" seen-label="玩过" @want="feedback(hero,'want')" @no="feedback(hero,'no')" @seen="feedback(hero,'seen')"/></div></div>
          </article>
          <div v-if="mids.length" class="game-rank-mids">
            <article :title="recommendationTooltip(item)" v-for="(item,index) in mids" :key="item.id" class="game-rank game-rank--mid"><span class="game-rank__num">0{{ index + 2 }}</span><GamePoster :url="item.poster_url" :fallback="item.header_url" :state="item.release_state" @click="work(item.work_id)"/><div class="game-rank__body"><div class="game-rank__info"><h3 @click="work(item.work_id)">{{ item.title }}</h3><GameContentBadge :work="item"/><div class="game-rank__tags"><div class="game-reco-facts"><span v-for="fact in facts(item)" :key="fact">{{ fact }}</span></div><div class="game-rank__meta"><GameRating :work="item" compact/><GamePrice :work="item"/></div></div></div><RecommendationReason class="game-rank__reason-small" :text="recommendationReason(item)" :work-title="item.title" /><div class="game-rank__actions"><FeedbackBtns want-label="想和你一起玩" seen-label="玩过" @want="feedback(item,'want')" @no="feedback(item,'no')" @seen="feedback(item,'seen')"/></div></div></article>
          </div>
        </div>
        <div class="game-rank-rail"><div v-for="(row,rowIndex) in miniRows" :key="rowIndex" class="game-rank-rail__row"><article :title="recommendationTooltip(item)" v-for="(item,index) in row" :key="item.id" class="game-mini"><span class="game-rank__num">{{ String(miniRank(rowIndex,index)).padStart(2,'0') }}</span><div class="game-mini__poster"><GamePoster :url="item.poster_url" :fallback="item.header_url" :state="item.release_state" @click="work(item.work_id)"/><div v-if="item.reason" class="game-mini__reason" @click="work(item.work_id)"><span class="game-mini__reason-hd"><svg viewBox="0 0 24 24"><path d="M12 21s-8-4.5-8-11a4.5 4.5 0 0 1 8-2.8A4.5 4.5 0 0 1 20 10c0 6.5-8 11-8 11Z"/></svg>为什么推给你们</span><p>{{ recommendationReason(item) }}</p></div></div><div class="game-mini__body"><h4 @click="work(item.work_id)">{{ item.title }}</h4><GameContentBadge :work="item" compact/><div class="game-rank__tags"><div class="game-reco-facts"><span v-for="fact in facts(item)" :key="fact">{{ fact }}</span></div><div class="game-rank__meta"><GameRating :work="item" compact/><GamePrice :work="item"/></div></div><div class="game-rank__actions"><FeedbackBtns want-label="想和你一起玩" seen-label="玩过" @want="feedback(item,'want')" @no="feedback(item,'no')" @seen="feedback(item,'seen')"/></div></div></article></div></div>
      </template>
    </section>

    <section class="section game-section">
      <div class="section__head"><div><span class="game-section__index">02</span><h2 class="section__title">正在玩</h2></div><div class="section__actions"><button class="btn btn--rose" @click="openAdd('couple_playing')"><svg class="btn__ic" viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>添加</button><router-link class="link-more" to="/games/playing">查看全部</router-link></div></div>
      <HorizontalRail class="game-history" data-home-rail="games-playing" aria-label="正在一起玩"><p v-if="!sessions.loading && !playingSessions.length" class="game-empty">现在没有共同进行中的游戏。</p><article v-for="item in playingSessions" :key="item.id" class="game-history__card"><GamePoster :url="item.work.cover_url" :fallback="item.work.header_url" :state="item.work.release_state" @click="work(item.work_id)"/><button class="game-card-edit" @click="openEdit('session',item)">✎</button><h3 @click="work(item.work_id)">{{ item.work.title }}</h3><GameContentBadge :work="item.work" compact/><Dual :rating-a="item.rating_a ?? '–'" :rating-b="item.rating_b ?? '–'"/><span v-if="item.played_at" class="game-history__date">{{ fmtWatchedShort(item.played_at) }} 开始</span></article></HorizontalRail>
    </section>

    <section class="section game-section">
      <div class="section__head"><div><span class="game-section__index">03</span><h2 class="section__title">一起玩过</h2></div><div class="section__actions"><button class="btn btn--rose" @click="openAdd('couple_played')"><svg class="btn__ic" viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>添加</button><router-link class="link-more" to="/games/together">查看全部</router-link></div></div>
      <HorizontalRail class="game-history" data-home-rail="games-completed" aria-label="一起玩过"><p v-if="!sessions.loading && !completedSessions.length" class="game-empty">还没有记录通关的共同游戏。</p><article v-for="item in completedSessions" :key="item.id" class="game-history__card"><GamePoster :url="item.work.cover_url" :fallback="item.work.header_url" :state="item.work.release_state" @click="work(item.work_id)"/><button class="game-card-edit" @click="openEdit('session',item)">✎</button><h3 @click="work(item.work_id)">{{ item.work.title }}</h3><GameContentBadge :work="item.work" compact/><Dual :rating-a="item.rating_a ?? '–'" :rating-b="item.rating_b ?? '–'"/><span class="game-history__date">{{ fmtWatchedShort(item.completed_at) }} 通关</span></article></HorizontalRail>
    </section>

    <section class="section game-section">
      <div class="section__head"><div><span class="game-section__index">04</span><h2 class="section__title">想和你一起玩</h2></div><div class="section__actions"><button class="btn btn--rose" @click="openAdd('couple_plan')"><svg class="btn__ic" viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>添加</button><router-link class="link-more" to="/games/plan">查看全部</router-link></div></div>
      <HorizontalRail class="game-history" data-home-rail="games-plan" aria-label="想和你一起玩"><p v-if="!visiblePlan.length" class="game-empty">共同游戏清单还是空的。</p><article v-for="item in visiblePlan" :key="item.id" class="game-history__card"><GamePoster :url="item.work.cover_url" :fallback="item.work.header_url" :state="item.work.release_state" @click="work(item.work_id)"/><button class="game-card-edit" @click="openEdit('plan',item)">✎</button><h3 @click="work(item.work_id)">{{ item.work.title }}</h3><GameContentBadge :work="item.work" compact/><div class="game-plan-row"><Priority :value="item.priority"/><span class="game-status">{{ item.status === 'playing' ? '在玩' : '待玩' }}</span></div><small>{{ identity.userById(item.added_by)?.display_name }} 添加</small></article></HorizontalRail>
    </section>

    <GameAddModal v-model="modalOpen" :initial-target="modalTarget" :lock-target="modalTarget === 'couple_plan'" @added="() => { sessions.load(); plan.load(); }" />
    <GameEditModal v-model="editOpen" :type="editType" :record="editRecord" @changed="() => { sessions.load(); plan.load(); }" />
    <div v-if="pickerOpen" class="modal-overlay is-open" @pointerdown.self="pickerOpen = false"><div class="modal game-priority-modal"><div class="modal__head"><h3 class="modal__title">加入“想和你一起玩”</h3><button class="modal__close" @click="pickerOpen=false"><svg viewBox="0 0 24 24"><path d="M18 6 6 18M6 6l12 12"/></svg></button></div><div class="modal__body"><p>给《{{ picked?.title }}》设置优先级</p><div class="game-priority-grid"><button v-for="n in [0,1,2,3]" :key="n" class="target" :class="{ 'is-active': pickedPriority === n }" @click="pickedPriority=n">{{ n ? '★'.repeat(n) : '无' }}</button></div></div><div class="modal__foot"><button class="btn btn--primary game-priority-confirm" @click="confirmWant">确认加入</button></div></div></div>
  </main>
</template>

<style scoped>
.games-home {
  padding-top: var(--s-6);
}

.game-section {
  padding-top: var(--s-8);
  border-top: 1px solid var(--line-soft);
}

.game-section:first-child {
  padding-top: 0;
  border-top: 0;
}

.game-section .section__head > div:first-child {
  display: flex;
  align-items: center;
  gap: var(--s-3);
}

.game-section .section__head > .btn {
  margin-left: auto;
}

.game-section__index {
  color: var(--game-accent);
  font-family: var(--font-brand);
  font-size: 14px;
  font-style: italic;
}

.game-intent {
  display: flex;
  align-items: center;
  min-height: 48px;
  margin-bottom: var(--s-5);
  overflow: hidden;
  border: 1px solid var(--game-line);
  border-radius: var(--r-lg);
  background: var(--surface);
}

.game-intent > svg {
  width: 21px;
  margin-left: 14px;
  fill: none;
  stroke: var(--game-accent);
  stroke-width: 1.6;
}

.game-intent input {
  flex: 1;
  min-width: 0;
  padding: 12px 14px;
  border: 0;
  outline: 0;
  color: var(--text);
  background: transparent;
}

.game-intent button {
  display: flex;
  align-items: center;
  align-self: stretch;
  gap: 3px;
  padding: 0 18px;
  color: oklch(.16 .04 240);
  background: var(--game-accent);
  font-weight: 700;
}

.game-intent button svg {
  width: 16px;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
}

.game-intent button:disabled {
  opacity: .5;
  cursor: not-allowed;
}

.game-error-note {
  padding: 0 var(--s-3) var(--s-4);
  color: var(--game-accent);
}

.game-loading,
.game-empty {
  padding: var(--s-6);
  color: var(--text-faint);
  text-align: center;
}

.game-loading__pad {
  display: inline-grid;
  place-items: center;
  width: 28px;
  height: 28px;
  margin-right: 8px;
  border: 1px solid var(--game-line);
  border-radius: 8px;
  color: var(--game-accent);
  animation: gamePulse 1.2s infinite;
}

@keyframes gamePulse {
  50% { transform: rotate(45deg) scale(.86); }
}

/* 推荐区尺寸规则（改样式前先看这里）：封面的宽高永远显式给定，文字去适应封面。
   --game-h 是大卡高度，也是这一块唯一的尺寸来源：中卡高、两种封面的宽高都由它算出（封面 3:4）。
   以前是封面框跟着右边文字长高、图片在框里完整显示，于是文字越长，封面上下的空白越大。 */
.game-rank-top {
  --game-h: clamp(430px, 38vw, 500px);
  --game-gap: var(--s-4);
  display: grid;
  grid-template-columns: minmax(0, 1.45fr) minmax(0, 1fr);
  align-items: start;
  gap: var(--game-gap);
}

.game-rank-mids {
  display: grid;
  gap: var(--game-gap);
}

.game-rank {
  position: relative;
  min-width: 0;
  overflow: hidden;
  border: 1px solid var(--line-soft);
  border-radius: var(--r-xl);
  background: var(--surface);
}

.game-rank--hero,
.game-rank--mid {
  --poster-h: calc(var(--card-h) - 2px);   /* 减去卡片上下边框 */
  display: flex;
  height: var(--card-h);
}

.game-rank--hero { --card-h: var(--game-h); }
.game-rank--mid { --card-h: calc((var(--game-h) - var(--game-gap)) / 2); }

.game-rank-top.is-solo { grid-template-columns: minmax(0, 1fr); }
.game-rank-top.is-pair { --game-h: clamp(340px, 30vw, 400px); grid-template-columns: repeat(2, minmax(0, 1fr)); }
.game-rank-top.is-pair .game-rank--mid { --card-h: var(--game-h); }

.game-rank > :deep(.game-poster) {
  flex: 0 0 auto;
  width: calc(var(--poster-h) * 3 / 4);
  height: var(--poster-h);
  aspect-ratio: auto;
  border-radius: 0;
  box-shadow: none;
}

.game-rank__num {
  position: absolute;
  z-index: 3;
  top: 10px;
  right: 12px;
  color: var(--game-accent);
  font-family: var(--font-brand);
  font-size: 19px;
  font-style: italic;
  font-weight: 700;
  pointer-events: none;
}

.game-rank-top :deep(.game-poster),
.game-rank-rail :deep(.game-poster),
.game-history__card :deep(.game-poster) {
  cursor: pointer;
}

/* 正文放不下时只收缩推荐语（会出现「展开推荐语」），标题、标签和按钮不让位 */
.game-rank__body {
  display: flex;
  flex: 1;
  flex-direction: column;
  align-items: flex-start;
  min-width: 0;
  min-height: 0;
  padding: var(--s-5);
  gap: var(--s-4);
}

.game-rank__info {
  display: flex;
  flex: 0 0 auto;
  flex-direction: column;
  align-items: flex-start;
  width: 100%;
  min-width: 0;
  gap: 9px;
}

.game-rank__label {
  color: var(--game-accent);
  font-size: 10px;
  font-weight: 800;
  letter-spacing: .18em;
}

.game-rank__body h3 {
  display: -webkit-box;
  overflow: hidden;
  padding: 0 24px 3px 0;   /* 底部留给 g、y 的下缘，否则会被 overflow 切掉 */
  font-size: clamp(24px, 2.2vw, 30px);
  line-height: 1.18;
  overflow-wrap: anywhere;
  cursor: pointer;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
  line-clamp: 3;
}

.game-rank__original {
  overflow: hidden;
  max-width: 100%;
  color: var(--text-faint);
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* 发售日、平台、评分、价格排成同一组标签，一行放得下就只占一行 */
.game-rank__tags {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.game-rank__tags > .game-reco-facts,
.game-rank__tags > .game-rank__meta {
  display: contents;
}

.game-reco-facts span {
  padding: 2px 7px;
  border: 1px solid var(--line-soft);
  border-radius: var(--r-pill);
  color: var(--text-faint);
  font-size: 10px;
}

.game-chip,
.game-status {
  padding: 3px 8px;
  border: 1px solid var(--game-line);
  border-radius: var(--r-pill);
  color: var(--game-accent);
  background: var(--game-tint);
  font-size: 11px;
}

.game-rank__reason {
  display: flex;
  flex-direction: column;
  min-height: 0;
  width: 100%;
  padding: var(--s-3) var(--s-4);
  color: var(--text-dim);
  font-size: 14px;
  border-left: 2px solid var(--game-accent);
  background: linear-gradient(90deg, var(--game-tint), transparent);
}

.game-rank__reason > span, .game-rank__reason > small { flex-shrink: 0; }

.game-rank__reason span {
  color: var(--game-accent);
  font-size: 9px;
  font-weight: 800;
  letter-spacing: .14em;
}

.game-rank__reason small {
  display: block;
  margin-top: 5px;
  color: var(--text-faint);
}

.game-rank__actions {
  display: flex;
  align-items: center;
  gap: 7px;
  flex: 0 0 auto;
  flex-wrap: nowrap;
  margin-top: auto;
}

.game-rank__actions :deep(.feedback) {
  flex: 0 0 auto;
}

.game-rank--mid .game-rank__body {
  padding: 14px;
  gap: var(--s-2);
}

.game-rank--mid .game-rank__info {
  gap: 7px;
}

.game-rank--mid h3 {
  font-size: var(--fs-lg);
  -webkit-line-clamp: 2;
  line-clamp: 2;
}

.game-rank__reason-small {
  min-height: 0;
  color: var(--text-dim);
  font-size: 13px;
}

.game-rank--mid .game-rank__actions :deep(.feedback) {
  width: 38px;
  height: 34px;
}

.game-rank-rail {
  display: grid;
  gap: 10px;
  padding: var(--s-4) 0;
}

.game-rank-rail__row {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(0, 1fr));
  align-items: stretch;
  gap: 10px;
}

/* 小卡：封面宽度写死，高度至少 3:4；个别卡片文字更高时封面跟着卡片铺满，不会在下面露底 */
.game-mini {
  --mini-w: 150px;
  position: relative;
  display: grid;
  grid-template-columns: var(--mini-w) minmax(0, 1fr);
  min-width: 0;
  overflow: hidden;
  border: 1px solid var(--line-soft);
  border-radius: var(--r-lg);
  background: var(--surface);
}

.game-mini__poster {
  position: relative;
  min-height: calc(var(--mini-w) * 4 / 3);
}

.game-mini__poster :deep(.game-poster) {
  position: absolute;
  inset: 0;
  aspect-ratio: auto;
  border-radius: 0;
  box-shadow: none;
}

/* 与影视推荐一致：第 4 名以后把推荐理由收进封面悬浮层；悬浮时接管指针可滚动，点浮层同点封面。 */
.game-mini__reason {
  position: absolute;
  cursor: pointer;
  inset: 0;
  z-index: 3;
  display: flex;
  flex-direction: column;
  gap: 9px;
  padding: 14px 13px;
  background: linear-gradient(180deg, oklch(.15 .035 240 / .76), oklch(.10 .025 250 / .97) 58%);
  backdrop-filter: blur(7px) saturate(1.05);
  opacity: 0;
  pointer-events: none;
  transform: translateY(8px);
  transition: opacity .28s ease, transform .28s ease;
  -webkit-backdrop-filter: blur(7px) saturate(1.05);
}

.game-mini:hover .game-mini__reason {
  opacity: 1;
  transform: translateY(0);
  transition-delay: .4s;
  pointer-events: auto;
}

.game-mini__reason-hd {
  display: inline-flex;
  flex: 0 0 auto;
  align-items: center;
  gap: 5px;
  color: var(--game-accent);
  font-size: 12px;
  font-weight: 800;
  letter-spacing: .02em;
  white-space: nowrap;
}

.game-mini__reason-hd svg {
  width: 14px;
  height: 14px;
  fill: currentColor;
  stroke: none;
}

.game-mini__reason p {
  flex: 1 1 auto;
  overflow-y: auto;
  margin: 0;
  color: oklch(.93 .012 235);
  font-size: 13px;
  line-height: 1.52;
  scrollbar-width: none;
  padding-bottom: 16px;
  -webkit-mask: linear-gradient(180deg, #000 calc(100% - 24px), transparent);
  mask: linear-gradient(180deg, #000 calc(100% - 24px), transparent);
}

.game-mini__reason p::-webkit-scrollbar {
  display: none;
}

.game-mini__body {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  min-width: 0;
  padding: 11px 10px 10px 12px;
  gap: 8px;
}

.game-mini h4 {
  display: -webkit-box;
  overflow: hidden;
  width: 100%;
  padding: 0 26px 2px 0;
  font-size: 16px;
  line-height: 1.3;
  overflow-wrap: anywhere;
  cursor: pointer;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  line-clamp: 2;
}

.game-mini .game-reco-facts span {
  padding: 2px 6px;
  font-size: 11px;
}

.game-mini :deep(.game-rating) {
  gap: 5px;
  padding: 3px 8px 3px 4px;
}

.game-mini :deep(.game-rating__brand) {
  font-size: 10px;
}

.game-mini :deep(.game-rating__score) {
  font-size: 13px;
}

.game-mini :deep(.game-price) {
  gap: 5px;
  font-size: 13px;
}

.game-mini :deep(.game-price strong) {
  font-size: 14px;
}

.game-mini :deep(.game-price__end) {
  font-size: 11px;
}

.game-mini .game-rank__actions {
  margin-top: auto;
}

.game-mini .game-rank__actions :deep(.feedback) {
  width: 36px;
  height: 34px;
}

.game-history {
  --horizontal-rail-gap: var(--s-4);
  --horizontal-rail-padding: var(--s-5) 2px var(--s-4);
  --horizontal-rail-margin: 0;
  --horizontal-rail-thumb: var(--game-accent-dim, var(--game-accent));
  --horizontal-rail-thumb-hover: var(--game-accent);
}

.game-history__card {
  position: relative;
  display: flex;
  flex: 0 0 155px;
  flex-direction: column;
  align-items: flex-start;
  gap: 8px;
}

.game-history__card h3 {
  font-size: var(--fs-body);
  line-height: 1.3;
  cursor: pointer;
}

.game-card-edit {
  position: absolute;
  z-index: 3;
  top: 8px;
  right: 8px;
  width: 30px;
  height: 30px;
  border: 1px solid var(--game-line);
  border-radius: 50%;
  color: var(--game-accent);
  background: oklch(.16 .03 255 / .86);
}

.game-history__date,
.game-history__card small {
  color: var(--text-faint);
  font-size: 11px;
}

.game-plan-row {
  display: flex;
  align-items: center;
  gap: 7px;
}

.game-priority-grid {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 8px;
  margin-top: var(--s-4);
}

.game-priority-confirm {
  width: 100%;
}

@media (max-width: 1099px) {
  .game-rank-top,
  .game-rank-top.is-pair {
    --game-h: 400px;
    grid-template-columns: minmax(0, 1fr);
  }

  .game-rank-top .game-rank--mid,
  .game-rank-top.is-pair .game-rank--mid { --card-h: 236px; }
  .game-rank-top:not(.is-pair) .game-rank-mids { grid-template-columns: repeat(2, minmax(0, 1fr)); }

  .game-rank--hero h3 { -webkit-line-clamp: 2; line-clamp: 2; }

  /* 小卡改成一行两张，落单的那张占满整行 */
  .game-rank-rail { display: flex; flex-wrap: wrap; }
  .game-rank-rail__row { display: contents; }
  .game-mini { flex: 1 1 calc(50% - 5px); }
}

@media (max-width: 860px) {
  .game-rank-top:not(.is-pair) .game-rank-mids { grid-template-columns: minmax(0, 1fr); }
}

@media (max-width: 680px) {
  .game-mini__reason {
    display: none;
  }

  .games-home {
    padding-top: var(--s-4);
  }

  .game-section {
    padding-top: var(--s-6);
  }

  .game-section .section__head {
    align-items: center;
  }

  .game-intent button {
    padding: 0 13px;
    font-size: 0;
  }

  .game-intent button svg {
    width: 20px;
  }

  /* 手机单列：封面固定大小嵌在左上，右边放标题、标签和按钮，推荐语整宽铺在下面 */
  .game-rank-top { --game-gap: var(--s-3); }

  .game-rank--hero,
  .game-rank--mid {
    display: grid;
    height: auto;
    padding: 14px;
    gap: var(--s-3) 14px;
    grid-template: "poster info" 1fr "poster actions" auto "reason reason" auto / var(--poster-w) minmax(0, 1fr);
  }

  .game-rank--hero { --poster-w: 132px; }
  .game-rank--mid { --poster-w: 112px; }

  .game-rank > :deep(.game-poster) {
    grid-area: poster;
    width: var(--poster-w);
    height: calc(var(--poster-w) * 4 / 3);
    border-radius: var(--r-sm);
  }

  .game-rank .game-rank__body { display: contents; }
  .game-rank__info { grid-area: info; }
  .game-rank .game-rank__actions { grid-area: actions; margin-top: 0; }
  .game-rank__reason { grid-area: reason; padding: var(--s-3); }
  .game-rank__reason small { display: none; }
  .game-rank__reason-small { grid-area: reason; max-height: calc(13px * 1.5 * 6); }

  .game-rank--hero h3 { font-size: 22px; -webkit-line-clamp: 3; line-clamp: 3; }

  .game-mini {
    --mini-w: 124px;
    flex-basis: 100%;
  }

  .game-mini__body { gap: 6px; }
  .game-rank-rail .game-rank__tags { gap: 5px; }
}
</style>
