import type { TencentChannel, TencentFilterGroup } from './types';

export const TENCENT_CHANNELS = {
  tv: { name: '电视剧', pageId: '100113' },
  movie: { name: '电影', pageId: '100173' },
  variety: { name: '综艺', pageId: '100109' },
  cartoon: { name: '动漫', pageId: '100119' },
  child: { name: '少儿', pageId: '100150' },
  doco: { name: '纪录片', pageId: '100105' },
} satisfies Record<TencentChannel, { name: string; pageId: string }>;
export const LIBRARY_PAGE = 'channel_list_second_page';

export function isTencentChannel(value: string | null): value is TencentChannel {
  return value !== null && Object.hasOwn(TENCENT_CHANNELS, value);
}

export function channelFromParam(value: string | null): TencentChannel {
  return isTencentChannel(value) ? value : 'tv';
}

export function libraryHref(channel: TencentChannel, filter = '', pageId = LIBRARY_PAGE) {
  const params = new URLSearchParams({ channel });
  if (filter) params.set('filter', filter);
  if (pageId !== LIBRARY_PAGE) params.set('list_page_id', pageId);
  return '/library?' + params;
}

export function changeLibraryFilter(groups: TencentFilterGroup[], key: string, value: string) {
  const selected = new URLSearchParams();
  for (const group of groups) {
    const next = group.key === key ? value : group.options.find((option) => option.selected)?.value;
    if (next !== undefined) selected.set(group.key, next);
  }
  for (const group of groups) {
    if (!group.parent) continue;
    // 子类只在腾讯下发的父条件成立时有效，例如 itype_family 依赖 itype=12。
    for (const [parentKey, required] of new URLSearchParams(group.parent)) {
      if (selected.get(parentKey) !== required) selected.delete(group.key);
    }
  }
  return selected.toString();
}
