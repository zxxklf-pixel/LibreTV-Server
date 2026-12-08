import { LIBRARY_PAGE } from './tencent-filters';

interface FeedPage {
  list: { id: string }[];
  nextCursor: string | null;
}

export interface FeedPageParam {
  pageId: string;
  cursor: string;
}

/** 检查末尾几页的影片是否已在同一来源的更早页出现。 */
export function endsWithRepeatedPages(pages: FeedPage[], count: number) {
  if (pages.length < count) return false;
  const start = pages.length - count;
  const ids = new Set(pages.slice(start).flatMap(page => page.list.map(item => item.id)));
  for (let i = 0; i < start && ids.size > 0; i++) {
    for (const item of pages[i].list) ids.delete(item.id);
  }
  return ids.size === 0;
}

export function nextTencentPage(last: FeedPage, pages: FeedPage[], current: FeedPageParam, previous: FeedPageParam[]) {
  const cursor = last.nextCursor;
  const canAdvance = cursor && !previous.some(p => p.pageId === current.pageId && p.cursor === cursor);
  // 空 pageId 是首页推荐。推荐耗尽后从同频道片库首屏续接，两个接口的游标独立。
  if (!current.pageId && (!canAdvance || endsWithRepeatedPages(pages, 2))) {
    return { pageId: LIBRARY_PAGE, cursor: '' };
  }
  return canAdvance ? { pageId: current.pageId, cursor } : undefined;
}
