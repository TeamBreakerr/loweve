<script setup lang="ts">
// 首页「排片榜」唯一的推荐卡：hero（第 1 名）/ mid（第 2、3 名）/ mini（第 4 名以后）。
//
// 尺寸规则（改样式前先看这里）：海报的宽和高永远显式给定，文字去适应海报，反过来不行。
// 以前是「海报高度靠卡片拉伸、宽度靠 aspect-ratio 反推」，而卡片高度又由文字撑开。这个反推
// 各家浏览器算法不一：Firefox 在第 2、3 名评语行数恰好相同时算成 0，WebKit（Safari / iOS）
// 则总是 0，海报就整张消失，而且换一批文字又「自己好了」；Chromium 不会消失，但文字一长
// 海报跟着变宽，把标题挤成一字一行。
import { computed } from 'vue';
import Poster from './Poster.vue';
import Rating from './Rating.vue';
import FeedbackBtns from './FeedbackBtns.vue';
import RecommendationReason from './RecommendationReason.vue';
import { ratingHref } from '../api/index';
import { recommendationReason, recommendationTooltip } from '../utils/recommendationDisplay';
import type { Reco } from '../types';

const props = defineProps<{ item: Reco; rank: number; variant: 'hero' | 'mid' | 'mini' }>();
defineEmits<{ open: []; feedback: [action: 'want' | 'no' | 'seen'] }>();

const reason = computed(() => recommendationReason(props.item));
const score = computed(() => (props.item.primary_rating ? props.item.primary_rating.toFixed(1) : '—'));
</script>

<template>
  <article class="rk" :class="`rk-${variant}`" :title="recommendationTooltip(item)">
    <div class="rk__poster">
      <Poster color="#2a2a30" :url="item.poster_url ?? ''" :kind="item.is_anime ? '番剧' : ''" @click="$emit('open')" />
      <div v-if="variant === 'mini' && reason" class="rk__hover" @click="$emit('open')">
        <span class="rk__label">
          <svg viewBox="0 0 24 24"><path d="M12 21s-8-4.5-8-11a4.5 4.5 0 0 1 8-2.8A4.5 4.5 0 0 1 20 10c0 6.5-8 11-8 11Z"/></svg>
          为什么推给你们
        </span>
        <p>{{ reason }}</p>
      </div>
    </div>

    <div class="rk__body">
      <header class="rk__head">
        <h3 class="rk__title" @click="$emit('open')">{{ item.title }} <span class="year">{{ item.year }}</span></h3>
        <span class="rk__num">{{ rank }}</span>
      </header>
      <div v-if="variant !== 'mini' && reason" class="rk__why">
        <span v-if="variant === 'hero'" class="rk__label">
          <svg viewBox="0 0 24 24"><path d="M12 21s-8-4.5-8-11a4.5 4.5 0 0 1 8-2.8A4.5 4.5 0 0 1 20 10c0 6.5-8 11-8 11Z"/></svg>
          为什么推给你们
        </span>
        <RecommendationReason :text="reason" :work-title="item.title" />
      </div>
      <div class="rk__foot">
        <Rating :source="item.rating_source || 'tmdb'" :score="score" :href="ratingHref(item)" />
        <div class="rk-actions">
          <FeedbackBtns @want="$emit('feedback', 'want')" @no="$emit('feedback', 'no')" @seen="$emit('feedback', 'seen')" />
        </div>
      </div>
    </div>
  </article>
</template>

<style scoped>
/* ============================================================ 三种卡共用 */
.rk{ position:relative; min-width:0; background:var(--surface); border-radius:var(--r-lg); overflow:hidden; }
.rk__poster{ position:relative; }
/* 海报铺满 .rk__poster 给定的框；框的尺寸由各 variant 显式写死，这里不参与推导 */
.rk__poster :deep(.poster){ width:100%; height:100%; aspect-ratio:auto; border:none; border-radius:0; cursor:pointer; }

.rk__head{ display:flex; align-items:flex-start; gap:var(--s-2); flex:0 0 auto; }
.rk__title{
  flex:1; min-width:0; font-family:var(--font-serif); cursor:pointer; overflow-wrap:anywhere;
  display:-webkit-box; -webkit-box-orient:vertical; -webkit-line-clamp:2; line-clamp:2; overflow:hidden;
}
.rk__num{
  flex:0 0 auto; font-family:var(--font-brand); font-style:italic; font-weight:600;
  font-variant-numeric:lining-nums;   /* 默认的老式数字高低不齐，3/4/5/7/9 会往下掉 */
  line-height:.8; color:var(--rose); padding:0 .08em; pointer-events:none;
}
.rk__label{ flex:0 0 auto; display:inline-flex; align-items:center; gap:6px; color:var(--rose); font-size:var(--fs-sm); }
.rk__label svg{ width:14px; height:14px; stroke:currentColor; fill:none; stroke-width:1.8; }

/* ============================================================ 大卡 / 中卡：左海报 + 右正文
   卡高 --card-h 由 variant 从 Home 给的 --reco-h 算出，海报宽 = 卡高 × 2/3。
   正文放不下时只收缩评语（RecommendationReason 会给出「展开推荐语」），标题和按钮不让位。*/
.rk-hero, .rk-mid{ display:flex; height:var(--card-h); }
.rk-hero{ --card-h:var(--reco-h); }
.rk-mid{ --card-h:calc((var(--reco-h) - var(--reco-gap)) / 2); }
.rk-hero .rk__poster, .rk-mid .rk__poster{ flex:0 0 auto; width:calc(var(--card-h) * 2 / 3); height:var(--card-h); }
/* 海报右缘渐隐到卡片底色，与正文衔接；只占最后一小段，不盖住海报上的片名 */
.rk-hero .rk__poster::after, .rk-mid .rk__poster::after{
  content:""; position:absolute; inset:0 -1px 0 auto; width:24%; z-index:2; pointer-events:none;
  background:linear-gradient(90deg, transparent, var(--surface));
}
.rk-hero .rk__body, .rk-mid .rk__body{ flex:1; min-width:0; min-height:0; display:flex; flex-direction:column; }
.rk__why{ min-height:0; display:flex; flex-direction:column; gap:6px; color:var(--text-dim); }
.rk-hero .rk__foot, .rk-mid .rk__foot{ flex:0 0 auto; margin-top:auto; display:flex; align-items:center; justify-content:space-between; gap:var(--s-2); }
.rk-actions{ display:flex; gap:var(--s-2); min-width:0; }

.rk-hero .rk__body{ gap:var(--s-4); padding:var(--s-5); }
.rk-hero .rk__title{ font-weight:700; font-size:var(--fs-xl); line-height:1.2; }
.rk-hero .rk__title .year{ font-size:var(--fs-md); }
.rk-hero .rk__num{ font-size:72px; height:31px; }   /* 大数字只占一行标题的高度，不把评语往下顶 */
.rk-hero .rk-actions :deep(.feedback){ flex:0 1 auto; min-width:0; }
.rk-hero .rk__why{ font-size:16px; }
.rk-hero .rk__why :deep(.recommendation-reason__preview){ line-height:1.75; }

.rk-mid .rk__body{ gap:var(--s-2); padding:14px var(--s-4); }
.rk-mid .rk__title{ font-weight:600; font-size:var(--fs-md); line-height:1.25; }
.rk-mid .rk__title .year{ font-size:var(--fs-sm); }
.rk-mid .rk__num{ font-size:34px; }
.rk-mid .rk__why{ font-size:var(--fs-sm); }
.rk-mid .rk-actions{ gap:6px; }
/* 宽度写在 width 而不是 flex-basis 上：WebKit 按 width 算这一排的总宽，两者不一致就靠不齐右边 */
.rk-mid .rk-actions :deep(.feedback){ flex:0 1 auto; width:40px; min-width:0; height:34px; }

/* ============================================================ 小卡：上海报 + 下正文 */
.rk-mini{ display:flex; flex-direction:column; border-radius:var(--r-md); transition:transform .25s var(--ease); }
.rk-mini:hover{ transform:translateY(-4px); }
.rk-mini .rk__poster{ width:100%; aspect-ratio:2/3; }
/* 框高已由上面的宽度定死，内层绝对铺满，不再让 height:100% 去解析一个 aspect-ratio 推出来的高度 */
.rk-mini .rk__poster :deep(.poster){ position:absolute; inset:0; }
.rk-mini .rk__body{ flex:1; padding:var(--s-3); display:flex; flex-direction:column; gap:var(--s-2); }
.rk-mini .rk__title{ font-weight:600; font-size:var(--fs-sm); line-height:1.35; }
.rk-mini .rk__num{ font-size:26px; }
.rk-mini .rk__foot{ margin-top:auto; display:flex; flex-direction:column; align-items:flex-start; gap:var(--s-2); }
.rk-mini .rk-actions{ width:100%; gap:5px; }
.rk-mini .rk-actions :deep(.feedback){ flex:1; width:auto; height:34px; }
.rk-mini .rk-actions :deep(.feedback svg){ width:15px; height:15px; }

/* 小卡推荐评语：悬浮 ~0.4s 后磨砂玻璃浮层上滑淡入，移开即收。悬浮时浮层接管指针，
   评语超长可直接滚轮/触摸滚动（不显示滚动条，底部渐隐提示还有），点浮层同点海报。*/
.rk__hover{
  cursor:pointer; position:absolute; inset:0; z-index:2; padding:13px 13px 14px;
  display:flex; flex-direction:column; gap:var(--s-2);
  background:linear-gradient(180deg, oklch(0.15 0.025 25 / 0.74), oklch(0.10 0.02 28 / 0.97) 58%);
  backdrop-filter:blur(7px) saturate(1.05); -webkit-backdrop-filter:blur(7px) saturate(1.05);
  opacity:0; pointer-events:none; transform:translateY(8px);
  transition:opacity .28s ease, transform .28s ease;
}
.rk-mini:hover .rk__hover{ opacity:1; transform:translateY(0); transition-delay:.4s; pointer-events:auto; }
.rk__hover .rk__label{ gap:5px; font-size:12px; font-weight:700; letter-spacing:.02em; }
.rk__hover .rk__label svg{ width:13px; height:13px; fill:currentColor; stroke:none; }
.rk__hover p{
  margin:0; color:oklch(0.93 0.012 60); font-size:var(--fs-sm); line-height:1.6;
  overflow-y:auto; flex:1 1 auto; min-height:0; padding-bottom:16px; scrollbar-width:none;
  -webkit-mask:linear-gradient(180deg, #000 calc(100% - 24px), transparent);
  mask:linear-gradient(180deg, #000 calc(100% - 24px), transparent);
}
.rk__hover p::-webkit-scrollbar{ display:none; }

/* ============================================================ 手机单列
   卡高改由内容决定，海报换成固定尺寸内嵌；正文 display:contents，三块内容直接进卡片网格。
   大卡：海报右侧放片名/评分/按钮，评语整宽铺在下面，读完整段。
   中卡：海报右侧放片名和评语（最多 6 行，不超过海报高），评分和按钮整宽一行，好点按。*/
@media (max-width:759px){
  .rk-hero, .rk-mid{ display:grid; height:auto; gap:var(--s-3) 14px; padding:14px; }
  .rk-hero .rk__poster, .rk-mid .rk__poster{ grid-area:poster; width:var(--poster-w); height:calc(var(--poster-w) * 1.5); }
  .rk-hero .rk__poster :deep(.poster), .rk-mid .rk__poster :deep(.poster){ border-radius:var(--r-sm); }
  .rk-hero .rk__poster::after, .rk-mid .rk__poster::after{ display:none; }
  .rk-hero .rk__body, .rk-mid .rk__body{ display:contents; }
  .rk-hero .rk__head, .rk-mid .rk__head{ grid-area:head; }
  .rk-hero .rk__why, .rk-mid .rk__why{ grid-area:why; }
  .rk-hero .rk__foot, .rk-mid .rk__foot{ grid-area:foot; margin-top:0; }

  .rk-hero{
    --poster-w:128px;
    grid-template:"poster head" 1fr "poster foot" auto "why why" auto / var(--poster-w) minmax(0,1fr);
  }
  .rk-hero .rk__title{ font-size:22px; -webkit-line-clamp:3; line-clamp:3; }
  .rk-hero .rk__num{ font-size:52px; height:auto; }
  .rk-hero .rk__foot{ flex-direction:column; align-items:flex-start; gap:var(--s-3); }
  .rk-hero .rk__why{ font-size:var(--fs-body); }

  .rk-mid{
    --poster-w:104px;
    grid-template:"poster head" auto "poster why" 1fr "foot foot" auto / var(--poster-w) minmax(0,1fr);
  }
  .rk-mid .rk__why{ max-height:calc(var(--fs-sm) * 1.5 * 6); }
  .rk-mid .rk-actions{ gap:var(--s-2); }
  .rk-mid .rk-actions :deep(.feedback){ width:46px; height:38px; }
}
</style>
