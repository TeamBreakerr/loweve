import { afterEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { api } from '../api/index';
import { useRecos } from './recos';
import { useGameRecos } from './gameRecos';

vi.mock('../api/index', () => ({ api: vi.fn() }));

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.resetAllMocks();
});

describe.each([
  ['影视', useRecos],
  ['游戏', useGameRecos],
] as const)('%s推荐等待', (_name, useStore) => {
  it('超过原40次轮询限制后仍等待，完成时更新并停止轮询', async () => {
    vi.useFakeTimers();
    setActivePinia(createPinia());
    const request = vi.mocked(api);
    request.mockResolvedValue({ items: [], stale: true, generating: true });
    const store = useStore();
    await store.refresh();
    await vi.advanceTimersByTimeAsync(8_000 * 45);
    expect(request).toHaveBeenCalledTimes(46);
    expect(store.generating).toBe(true);
    expect(store.error).toBeNull();

    request.mockResolvedValue({ items: [{ id: 123 }], stale: false, generating: false });
    await vi.advanceTimersByTimeAsync(8_000);
    expect(store.items).toEqual([{ id: 123 }]);
    expect(store.generating).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('按要求推荐被反向代理 504 断开时，保留当前推荐并提示后台仍在继续', async () => {
    setActivePinia(createPinia());
    const request = vi.mocked(api);
    request.mockResolvedValueOnce({ items: [{ id: 1 }], stale: false, generating: false });
    const store = useStore();
    await store.load();
    request.mockRejectedValueOnce(Object.assign(new Error(''), { status: 504, body: {} }));
    await store.custom('轻松喜剧');
    expect(store.error).toBe('generation_timeout');
    expect(store.items).toEqual([{ id: 1 }]);
    expect(store.loading).toBe(false);
  });
});
