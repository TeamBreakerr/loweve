<script setup lang="ts">
import { ref, computed, onMounted } from 'vue';
import { useRouter } from 'vue-router';
import { useRecos } from '../stores/recos';
import { useSessions } from '../stores/sessions';
import { usePlan } from '../stores/plan';
import { useIdentity } from '../stores/identity';
import Poster from '../components/Poster.vue';
import Rating from '../components/Rating.vue';
import RecoCard from '../components/RecoCard.vue';
import Priority from '../components/Priority.vue';
import AddModal from '../components/AddModal.vue';
import WatchedTimeline from '../components/WatchedTimeline.vue';
import HorizontalRail from '../components/HorizontalRail.vue';
import { ratingHref } from '../api/index';

const router = useRouter();

const identity = useIdentity();

// —— AI 推荐排片榜 ——
const recos = useRecos();
const intent = ref('');
// 当前批次若是按要求生成的，进页面时把那条要求回填到输入框：刷新后看到的推荐和要求一致，
// 此时「换一批」会按同一要求重来；清空输入框再点才回到默认推荐。
onMounted(async () => { await recos.load(); intent.value = recos.userPrompt || ''; });
const hero = computed(() => recos.items[0]);
const mids = computed(() => recos.items.slice(1, 3));
const minis = computed(() => recos.items.slice(3));
// 自定义要求可能只出一两部，反馈后也会越剩越少：不足三张时换栅格，不留半边空白
const topLayout = computed(() => ({ 'is-solo': mids.value.length === 0, 'is-pair': mids.value.length === 1 }));
function refresh() { intent.value.trim() ? recos.custom(intent.value.trim()) : recos.refresh(); }
function submitIntent() { if (intent.value.trim()) recos.custom(intent.value.trim()); }
// 爱心(想看)→ 先弹优先级，选完再加入「想看就一起看」；没兴趣/看过即时处理
const wantPickerOpen = ref(false);
const wantRec = ref<any>(null);
const wantPriority = ref(0);
function onFeedback(rec: any, emitName: any) {
  if (emitName === 'want') { wantRec.value = rec; wantPriority.value = 0; wantPickerOpen.value = true; }
  else recos.feedback(rec, emitName);
}
function confirmWant() {
  if (wantRec.value) recos.feedback(wantRec.value, 'want', wantPriority.value);
  wantPickerOpen.value = false; wantRec.value = null;
}
function openWork(rec: any) { if (rec.work_id) router.push(`/work/${rec.work_id}`); }

// —— 一起看过 ——
const sessions = useSessions();
onMounted(() => sessions.load());

const watchedModalOpen = ref(false);

// —— 想看就一起看（扁平清单：只显示还想看的，已看过/弃了不展示）——
const plan = usePlan();
onMounted(() => plan.load());
const visiblePlan = computed(() =>
  plan.list.filter(p => p.status !== 'done' && p.status !== 'dropped'));
const planModalOpen = ref(false);
</script>

<template>
  <main class="page">

    <!-- ① AI 推荐 · 排片榜 -->
    <section class="section" id="reco">
      <div class="section__head reco-head">
        <h2 class="section__title">今晚为<span class="accent">你们</span>排片</h2>
        <div class="intent">
          <svg class="intent__ic" viewBox="0 0 24 24"><path d="M12 3v2M12 19v2M5 12H3M21 12h-2M7 7 5.5 5.5M17 17l1.5 1.5M17 7l1.5-1.5M7 17l-1.5 1.5"/><circle cx="12" cy="12" r="4"/></svg>
          <input class="intent__input" type="text" v-model="intent" @keyup.enter="submitIntent" aria-label="按要求推荐"
                 placeholder="想看什么？例如「90 分钟内的轻松治愈片」" />
          <button class="intent__btn" data-tip="按要求推荐" aria-label="按要求推荐" @click="submitIntent" :disabled="recos.loading || recos.generating">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M5 12h14M13 6l6 6-6 6"/></svg>
          </button>
        </div>
        <button class="btn btn--icon btn--ghost reco-head__refresh" data-tip="换一批" aria-label="换一批" @click="refresh" :disabled="recos.loading || recos.generating">
          <svg class="btn__ic" viewBox="0 0 24 24" :class="{ 'spin-loop': recos.loading || recos.generating }"><path d="M21 12a9 9 0 1 1-2.64-6.36M21 3v6h-6"/></svg>
        </button>
      </div>

      <!-- 生成中：会蹦的爆米花 + 流光「思考」文字 -->
      <div v-if="recos.loading || recos.generating" class="reco-think" :class="{ 'reco-think--inline': recos.items.length }">
        <svg class="popcorn" viewBox="0 0 48 48" aria-hidden="true">
          <defs><clipPath id="pcCup"><path d="M14 24 H34 L31 44 H17 Z"/></clipPath></defs>
          <g clip-path="url(#pcCup)">
            <rect x="14" y="24" width="20" height="20" fill="#f2ebe0"/>
            <rect x="16.5" y="24" width="3.2" height="20" fill="#e0584f"/>
            <rect x="23" y="24" width="3.2" height="20" fill="#e0584f"/>
            <rect x="29.5" y="24" width="3.2" height="20" fill="#e0584f"/>
          </g>
          <path d="M14 24 H34 L31 44 H17 Z" fill="none" stroke="#d6504a" stroke-width="1.6" stroke-linejoin="round"/>
          <line x1="13" y1="24" x2="35" y2="24" stroke="#d6504a" stroke-width="2.4" stroke-linecap="round"/>
          <g class="pc-corn">
            <circle class="pc-k pc-k1" cx="18" cy="20" r="4.2"/>
            <circle class="pc-k pc-k2" cx="24" cy="15" r="5"/>
            <circle class="pc-k pc-k3" cx="30" cy="20" r="4.2"/>
            <circle class="pc-k pc-k4" cx="24" cy="21" r="4.4"/>
          </g>
        </svg>
        <span class="reco-think__txt">{{ recos.generating ? '正在后台为你们换一批，当前推荐仍可浏览…' : '正在加载推荐…' }}</span>
      </div>
      <p v-if="recos.error && recos.items.length" class="reco-error-note">
        {{ recos.errorMessage || (recos.error === 'generation_timeout' ? '这次生成比较久，后台还在继续，过几分钟刷新页面看看。'
         : recos.error === 'custom_empty' ? '没找到符合这条要求的作品，已保留当前推荐，换个说法试试？'
         : '推荐更新失败，已保留上一批推荐，请稍后重试。') }}
      </p>
      <p v-if="!recos.items.length && !recos.loading && !recos.generating" class="reco-empty-note">
        {{ recos.errorMessage || (recos.error === 'llm_unconfigured' ? '推荐未启用' : '推荐暂时不可用，点右上角换一批重试') }}
      </p>
      <template v-if="recos.items.length">

      <!-- 1 号大卡 + 2/3 号中卡 -->
      <div class="reco-top" :class="topLayout">
        <RecoCard v-if="hero" :key="hero.id" variant="hero" :item="hero" :rank="1"
                  @open="openWork(hero)" @feedback="a => onFeedback(hero, a)" />
        <RecoCard v-for="(d, i) in mids" :key="d.id" variant="mid" :item="d" :rank="i + 2"
                  @open="openWork(d)" @feedback="a => onFeedback(d, a)" />
      </div>

      <!-- 第 4 名以后的小卡 -->
      <div v-if="minis.length" class="reco-rest">
        <RecoCard v-for="(d, i) in minis" :key="d.id" variant="mini" :item="d" :rank="i + 4"
                  @open="openWork(d)" @feedback="a => onFeedback(d, a)" />
      </div>
      </template>
    </section>

    <!-- ② 一起看过 -->
    <section class="section" id="together">
      <div class="section__head">
        <h2 class="section__title">一起看过</h2>
        <div class="section__actions">
          <button class="btn btn--icon btn--rose" data-tip="添加" @click="watchedModalOpen = true">
            <svg class="btn__ic" viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>
          </button>
          <router-link class="link-more" to="/together" data-tip="查看全部">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M5 12h14M13 6l6 6-6 6"/></svg>
          </router-link>
        </div>
      </div>

      <WatchedTimeline :sessions="sessions.list" />
    </section>

    <!-- ③ 想看就一起看 -->
    <section class="section" id="plan">
      <div class="section__head">
        <h2 class="section__title">想看就一起看</h2>
        <div class="section__actions">
          <button class="btn btn--icon btn--rose" data-tip="添加" @click="planModalOpen = true">
            <svg class="btn__ic" viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>
          </button>
          <router-link class="link-more" to="/plan" data-tip="查看全部">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M5 12h14M13 6l6 6-6 6"/></svg>
          </router-link>
        </div>
      </div>

      <HorizontalRail class="hrail" aria-label="想看就一起看">
        <p v-if="!visiblePlan.length" class="plan-empty-note">
          想看清单还是空的。
        </p>
        <article v-for="p in visiblePlan" :key="p.id" class="hcard">
          <div class="hcard__pw">
            <Poster :color="'#2a2a30'" :url="p.work?.primary_poster_url" :kind="p.work?.is_anime ? '番剧' : ''"
                    class="hcard__poster" @click="p.work_id && router.push(`/work/${p.work_id}`)" />
          </div>
          <div class="hcard__body">
            <h3 class="hcard__title hcard__title--clickable" @click="p.work_id && router.push(`/work/${p.work_id}`)">{{ p.work?.title }} <span class="year">{{ p.work?.year }}</span></h3>
            <div class="hcard__row">
              <Rating v-if="p.work" :source="p.work.rating_source" :score="p.work.primary_rating?.toFixed(1) || '—'" :href="ratingHref(p.work)" />
              <Priority :value="p.priority" />
              <span class="adder adder--push-end" :data-who="identity.whoKey(p.added_by)" :data-tip="(identity.userById(p.added_by)?.display_name || '') + ' 添加'">
                <span class="adder__dot">{{ identity.userById(p.added_by)?.display_name?.[0] || (p.added_by === 1 ? 'A' : 'B') }}</span>
              </span>
            </div>
          </div>
        </article>
      </HorizontalRail>
    </section>

    <!-- 推荐爱心 → 选优先级再加入想看 -->
    <div v-if="wantPickerOpen" class="modal-overlay is-open" @pointerdown.self="wantPickerOpen = false">
      <div class="modal want-modal" role="dialog" aria-modal="true">
        <div class="modal__head">
          <h3 class="modal__title">加入想看 · 优先级</h3>
          <button class="modal__close" @click="wantPickerOpen = false" aria-label="关闭">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M18 6 6 18M6 6l12 12"/></svg>
          </button>
        </div>
        <div class="modal__body">
          <p class="want-modal__subject">{{ wantRec?.title }}<span v-if="wantRec?.year" class="year"> {{ wantRec.year }}</span></p>
          <div class="rate-row">
            <button v-for="n in [0,1,2,3]" :key="n" class="target prio-opt want-modal__prio-opt"
                    :class="{ 'is-active': wantPriority === n }" @click="wantPriority = n">
              <span v-if="n === 0">无</span><Priority v-else :value="n" :total="n" />
            </button>
          </div>
        </div>
        <div class="modal__foot">
          <button class="btn btn--primary want-modal__confirm" @click="confirmWant">加入想看</button>
          <button class="btn" @click="wantPickerOpen = false">取消</button>
        </div>
      </div>
    </div>

    <AddModal v-model="watchedModalOpen" initial-target="couple_watched" @added="sessions.load" />
    <AddModal v-model="planModalOpen" initial-target="couple_plan" @added="plan.load" />
  </main>
</template>

<style scoped>
.spin-once { animation: spin 0.6s cubic-bezier(.22,.61,.36,1); }
.spin-loop { animation: spin 0.9s linear infinite; }
@keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }

/* 推荐生成中：会蹦的爆米花 + 流光「思考」文字 */
.reco-think {
  display: flex; align-items: center; justify-content: center; gap: 12px;
  padding: var(--s-10) var(--s-3); font-size: var(--fs-md);
}
/* 已有推荐可看时只占一条窄行，不把整个榜单往下顶一大截 */
.reco-think--inline { padding: 0 0 var(--s-3); font-size: var(--fs-sm); }
.reco-think--inline .popcorn { width: 28px; height: 28px; }
.popcorn { width: 44px; height: 44px; flex-shrink: 0; }
.pc-corn { fill: #f6e6a6; }
.pc-k {
  transform-box: fill-box; transform-origin: center bottom;
  animation: pcPop 1.05s ease-in-out infinite;
}
.pc-k2 { animation-delay: .12s; }
.pc-k3 { animation-delay: .26s; }
.pc-k4 { animation-delay: .4s; }
@keyframes pcPop {
  0%, 100% { transform: translateY(0) scale(1); }
  45% { transform: translateY(-2.6px) scale(1.16); }
}
.reco-think__txt {
  background: linear-gradient(100deg, var(--text-faint) 36%, var(--text) 50%, var(--text-faint) 64%);
  background-size: 220% 100%;
  -webkit-background-clip: text; background-clip: text;
  -webkit-text-fill-color: transparent; color: transparent;
  animation: thinkShimmer 2s linear infinite;
}
@keyframes thinkShimmer { from { background-position: 220% 0; } to { background-position: -220% 0; } }

/* ============================================================ 布局骨架（Home.vue 专属部分） */
/* 从 styles/loweve.css「布局骨架」段搬入（T10 批 5，纯剪切，未改声明）。.section__title
   本身是 primitives 类，但 .section__title .accent 最右侧 .accent 只在本文件出现。*/
.section__title .accent{ color:var(--rose); }
.link-more{ font-size:var(--fs-sm); color:var(--rose); display:inline-flex; align-items:center; justify-content:center; gap:4px; width:34px; height:34px; border:1px solid var(--line); border-radius:var(--r-pill); background:var(--surface-2); transition:all .2s; }
.link-more:hover{ color:oklch(0.16 0.02 30); background:var(--rose); border-color:var(--rose); }
.link-more svg{ width:16px; height:16px; }

/* ============================================================ ① AI 推荐 */
.reco-head{ align-items:center; }
.intent{
  display:flex; gap:var(--s-2); align-items:center;
  flex:0 1 520px; min-width:0; margin-left:auto;
  background:var(--surface); border:1px solid var(--line-soft);
  border-radius:var(--r-pill); padding:2px 3px 2px var(--s-4);
  box-shadow:var(--shadow-sm); transition:border-color .2s;
}
.intent:focus-within{ border-color:var(--rose-line); }
.intent__ic{ width:18px; height:18px; stroke:var(--rose); fill:none; stroke-width:1.7; flex-shrink:0; }
.intent__input{
  flex:1; background:none; border:none; outline:none;
  color:var(--text); font-size:var(--fs-body); min-width:0;
}
.intent__input::placeholder{ color:var(--text-faint); }
.intent__btn{
  background:var(--rose); border:1px solid var(--rose);
  color:oklch(0.16 0.02 30); font-weight:600; font-size:var(--fs-sm);
  padding:5px 16px; border-radius:var(--r-pill); white-space:nowrap;
  transition:background .2s, transform .2s;
}
.intent__btn:hover{ background:var(--rose-bright); border-color:var(--rose-bright); transform:translateY(-1px); }
.intent__btn:disabled{ opacity:.5; cursor:not-allowed; transform:none; }

/* —— 排片榜栅格：这里只管「几列、多高」，卡片内部长什么样全在 RecoCard.vue ——
   --reco-h 是大卡高度，也是整块区域唯一的尺寸来源：中卡高、两种海报的宽高都由它算出，
   和文字多少无关，所以换一批、反馈移除卡片时版面都不会变形。*/
.reco-top{
  --reco-h:clamp(384px, 33vw, 440px);
  --reco-gap:var(--s-4);
  display:grid; grid-template-columns:minmax(0,1.38fr) minmax(0,1fr); gap:var(--reco-gap);
  margin-bottom:var(--reco-gap);
}
.reco-top > .rk-hero{ grid-row:span 2; }
.reco-top.is-solo{ grid-template-columns:minmax(0,1fr); }
.reco-top.is-pair{ --reco-h:clamp(330px, 33vw, 440px); grid-template-columns:repeat(2, minmax(0,1fr)); }
.reco-top.is-pair > .rk{ grid-row:auto; }
.reco-top.is-pair > .rk-mid{ --card-h:var(--reco-h); }
/* 固定列数（6/3/2 都能整除默认的 6 张）：不用 auto-fit，否则张数一少每张就被拉成巨幅海报 */
.reco-rest{ display:grid; grid-template-columns:repeat(6, minmax(0,1fr)); gap:var(--s-3); }

/* 平板：大卡独占一行，两张中卡并排 */
@media (max-width:1023px){
  .reco-top, .reco-top.is-pair{ --reco-h:340px; grid-template-columns:repeat(2, minmax(0,1fr)); }
  .reco-top > .rk-hero{ grid-row:auto; grid-column:1 / -1; }
  .reco-top > .rk-mid{ --card-h:184px; }
  .reco-top.is-pair > .rk-mid{ --card-h:220px; grid-column:1 / -1; }
}
@media (max-width:859px){
  .reco-rest{ grid-template-columns:repeat(3, minmax(0,1fr)); }
}
/* 手机：全部单列，卡高由内容定（见 RecoCard.vue 同一断点）；搜索框独占一行 */
@media (max-width:759px){
  .reco-top, .reco-top.is-pair, .reco-top.is-solo{ --reco-gap:var(--s-3); grid-template-columns:minmax(0,1fr); }
  .reco-head{ flex-wrap:wrap; }
  .reco-head__refresh{ margin-left:auto; }
  .intent{ order:1; flex:1 0 100%; margin-left:0; }
}
@media (max-width:479px){
  .reco-rest{ grid-template-columns:repeat(2, minmax(0,1fr)); }
}

/* —— 横向卡片轨道：想看就一起看 —— */
.hrail{ --horizontal-rail-gap:var(--s-4); }

/* ============================================================ 内联样式收编（T12）
   以下均由原静态内联 style 属性收编而成，声明逐字节保持原值，零像素改动。
   .hcard__title/.adder 是跨文件共用类名（分别
   见 primitives.css 与 WatchedTimeline.vue/Plan.vue），为避免误读为「全局改动」，
   改用独立的修饰类名（而非同名类里加声明），双重保险不影响其他实例。 */
.reco-empty-note{ color:var(--text-faint); padding:var(--s-4) var(--s-3); }
.reco-error-note{ color:var(--rose); padding:0 var(--s-3) var(--s-4); }
.plan-empty-note{ color:var(--text-faint); padding:0 var(--s-3); }
.hcard__poster{ cursor:pointer; }
.hcard__title--clickable{ cursor:pointer; }
.adder--push-end{ margin-left:auto; }
.want-modal{ max-width:380px; }
.want-modal__subject{ color:var(--text-dim); font-size:var(--fs-body); }
.want-modal__prio-opt{ flex:1; padding:9px 0; }
.want-modal__confirm{ flex:1; }
</style>
