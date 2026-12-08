import { createHash } from 'node:crypto';
import { deflateRawSync, inflateRawSync } from 'node:zlib';
import { LIBRARY_PAGE, TENCENT_CHANNELS, isTencentChannel } from './tencent-filters';
import { fetchUpstreamJson, getCache, setCache } from './fetch-utils';
import type { TencentChannel, TencentFilter, TencentFilterGroup, TencentHotPage, TencentItem } from './types';

const CHANNEL_URL = 'https://pbaccess.video.qq.com/trpc.vector_layout.page_view.PageService/getPage?video_appid=3000010&vversion_platform=2';
const LIBRARY_URL = 'https://pbaccess.video.qq.com/trpc.multi_vector_layout.mvl_controller.MVLPageHTTPService/getMVLPage?vversion_platform=2';
const TTL = 2 * 60 * 60 * 1000;

export class TencentQueryError extends Error {
  constructor(message: string, readonly status = 400) { super(message); }
}

type Selection = { channel: TencentChannel; pageId: string; filter: string };
type PageContext = Record<string, unknown>;

interface Card {
  type?: string;
  params?: Record<string, unknown>;
  children_list?: Record<string, { cards?: Card[] }>;
}

interface PageResponse {
  ret: number;
  data?: {
    CardList?: Card[];
    modules?: { normal?: { cards?: Card[] } };
    has_next_page?: boolean;
    page_context?: PageContext;
  };
}

function validPageId(value: string) {
  return value === LIBRARY_PAGE || /^\d{1,12}$/.test(value);
}

export function readSelection(params: URLSearchParams): Selection {
  const channel = params.get('channel');
  if (!isTencentChannel(channel)) throw new TencentQueryError('未知的腾讯频道');
  const filter = params.get('filter') ?? '';
  const pageId = params.get('list_page_id') ?? (filter ? LIBRARY_PAGE : TENCENT_CHANNELS[channel].pageId);
  if (!validPageId(pageId) || filter.length > 512 || (filter && pageId !== LIBRARY_PAGE)) {
    throw new TencentQueryError('无效的腾讯片库筛选条件');
  }
  return { channel, pageId, filter };
}

function buildRequest({ channel, pageId, filter }: Selection, context?: PageContext) {
  if (pageId === LIBRARY_PAGE) {
    // 频道标签给出跳转页 ID；片库网页实际向 MVL 请求 channel_list。
    return {
      page_params: { channel_id: TENCENT_CHANNELS[channel].pageId, filter_params: filter, page_type: 'operation', page_id: 'channel_list' },
      page_context: context,
    };
  }
  const common = { page_id: pageId, page_type: 'channel', scene: 'channel' };
  return {
    page_params: { ...common, new_mark_label_enabled: '1', support_click_scan: '1' },
    page_bypass_params: {
      params: { ...common, new_mark_label_enabled: '1', platform_id: '2', caller_id: '3000010', data_mode: 'default', user_mode: 'default' },
      scene: 'channel',
    },
    page_context: context ?? null,
    ...(context && { user_activity_tag: '1' }),
  };
}

function string(value: unknown) {
  return typeof value === 'string' ? value.trim() : '';
}

function readGroups(mod: Card, channel: TencentChannel): TencentFilterGroup[] {
  const groups = new Map<string, TencentFilterGroup>();
  for (const card of mod.children_list?.filter_card?.cards ?? []) {
    const p = card?.params;
    if (!p || card.type !== 'searchlist_filter_card') continue;
    const key = string(p.filter_key);
    const title = string(p.option_name);
    const value = string(p.option_value);
    if (!key || !title || !value || (channel === 'tv' && key === 'theater')) continue;
    let group = groups.get(key);
    if (!group) {
      group = { key, name: string(p.index_name) || key, parent: string(p.dynamic_upper_cond), options: [] };
      groups.set(key, group);
    }
    group.options.push({ title, value, selected: p.is_selected === '1' });
  }
  return [...groups.values()];
}

function posterBadge(raw: unknown) {
  if (typeof raw !== 'string') return undefined;
  try {
    return string(JSON.parse(raw)?.['2']?.info?.text) || undefined;
  } catch {
    return undefined;
  }
}

function homePosterUrl(url: string) {
  // QPic 封面路径末段是宽度，0 表示原图。保留查询参数以及已经足够小的图。
  const coverPath = /^(https:\/\/(?:[\w-]+\.)*puui\.qpic\.cn\/vcover_(?:vt|hz)_pic\/0\/[^/?#]+\/)(\d+)(?=[?#]|$)/i;
  return url.replace(coverPath, (original, prefix: string, size: string) => {
    const width = Number(size);
    return width === 0 || width > 350 ? prefix + '350' : original;
  });
}

function readCards(modules: Card[], { channel, pageId }: Selection) {
  const filters: TencentFilter[] = [];
  const list = new Map<string, TencentItem>();
  for (const mod of modules) {
    const slot = mod?.type === 'searchlist_card' ? 'poster_card' : 'list';
    const children = mod?.children_list?.[slot]?.cards;
    if (!Array.isArray(children)) continue;
    for (const card of children) {
      const p = card?.params;
      if (!p) continue;
      if (mod.type === 'pc_hot_filter' && card.type === 'pc_hot_filter_child') {
        const target = string(p.page_id);
        const title = string(p.label_title);
        if (channel === 'tv' && (target === '100303' || title === '剧场')) continue;
        if (title && validPageId(target)) filters.push({ title, pageId: target, filterValue: string(p.filter_value) });
        continue;
      }
      const isVideo = mod.type === 'pc_video' && card.type === 'pc_video';
      const isPoster = mod.type === 'searchlist_card' && card.type === 'searchlist_poster_card';
      const isTheatreShelf = pageId !== TENCENT_CHANNELS[channel].pageId && mod.type === 'pc_shelves' && card.type === 'pc_shelves';
      if (!isVideo && !isPoster && !isTheatreShelf) continue;
      const id = string(p.cid) || string(p.vid);
      const title = string(p.title);
      if (!id || !title || list.has(id)) continue;
      const cover = [p.new_pic_vt, p.image_url_vertical, p.new_pic_hz, p.image_url].map(string)
        .find((url) => /^(?:https?:)?\/\//i.test(url));
      const pic = cover?.replace(/^(?:http:)?\/\//i, 'https://') ?? '';
      list.set(id, {
        id, title, pic: pageId === TENCENT_CHANNELS[channel].pageId ? homePosterUrl(pic) : pic,
        channel, remark: string(p.timelong) || string(p.rec_subtitle),
        ...(isPoster && {
          subtitle: string(p.sub_title), year: string(p.year),
          badge: posterBadge(p.latest_mark_label), tag: string(p.third_title),
        }),
      });
    }
  }
  return { filters, list: [...list.values()] };
}

function scopeKey({ channel, pageId, filter }: Selection) {
  return 'tencent-hot:' + JSON.stringify([channel, pageId, filter]);
}

/**
 * 分页游标自包含：腾讯的翻页靠上一页下发的 `page_context`，这里把它压缩后编进游标本身，
 * 由前端原样回传，服务端解码即用。
 *
 * 旧实现只把 `page_context` 存进进程内缓存、游标仅是一枚随机 token，一旦缓存丢失——
 * 进程重启 / 开发热重载、多实例负载均衡、TTL 到期、500 条 LRU 淘汰——已下发的游标就
 * 永久无法解析，之后任何翻页请求只能回 410「列表已过期，请重新加载」，用户滑到底部即卡死。
 * 游标自带上下文后翻页不再依赖任何跨请求状态，上述失效场景一并消失。
 *
 * 体积实测：首页推荐上下文原始约 2.8KB，deflate 后约 0.7KB，base64url 后约 0.95KB，
 * 远低于网关 8KB 的 URL 上限；片库页上下文仅约 0.2KB。
 */
const SCOPE_TAG_LEN = 16;
const MAX_CURSOR_LEN = 8192;
/** 解压体积上限：游标来自客户端，必须防解压炸弹 */
const MAX_CONTEXT_BYTES = 64 * 1024;
const CURSOR_RE = /^[\da-f]{16}\.[A-Za-z0-9_-]+$/;

function scopeTag(scope: string) {
  return createHash('sha256').update(scope).digest('hex').slice(0, SCOPE_TAG_LEN);
}

/** 格式校验（不含 scope 与解压校验），供路由层在调用上游前快速拒绝垃圾游标。 */
export function isCursorToken(token: string) {
  return token.length <= MAX_CURSOR_LEN && CURSOR_RE.test(token);
}

export function encodeCursor(scope: string, context: PageContext): string {
  return scopeTag(scope) + '.' + deflateRawSync(Buffer.from(JSON.stringify(context))).toString('base64url');
}

/** 解码游标：只接受本选择（channel/pageId/filter）签发的 token。 */
export function decodeCursor(scope: string, token: string): PageContext | undefined {
  if (!isCursorToken(token)) return undefined;
  if (token.slice(0, SCOPE_TAG_LEN) !== scopeTag(scope)) return undefined;
  try {
    const raw = inflateRawSync(Buffer.from(token.slice(SCOPE_TAG_LEN + 1), 'base64url'), { maxOutputLength: MAX_CONTEXT_BYTES });
    const parsed: unknown = JSON.parse(raw.toString('utf8'));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as PageContext) : undefined;
  } catch {
    return undefined;
  }
}

/**
 * 页缓存键：游标可能长近 1KB，直接拼进键会让缓存持有大量长字符串，
 * 故对游标取摘要；首屏游标为空，保持可读的原键（filters 兜底会按它回查）。
 */
function pageKey(scope: string, cursor: string) {
  return cursor ? scope + ':page:' + createHash('sha256').update(cursor).digest('hex') : scope + ':page:';
}

const pending = new Map<string, Promise<TencentHotPage>>();

export async function fetchTencentHot(selection: Selection, cursor: string, refresh: boolean) {
  const scope = scopeKey(selection);
  const key = pageKey(scope, cursor);
  // 游标自带上下文，命中缓存时无需再校验「下一页上下文是否还在」——旧实现正是那条
  // 校验失败后重取上游、再因上下文缺失抛 410 的路径。
  const cached = !refresh && getCache<TencentHotPage>(key);
  if (cached) return { ...cached, fromCache: true };

  const existing = pending.get(key);
  if (existing) return existing;
  const load = loadPage(selection, scope, cursor).then((page) => {
    setCache(key, page, TTL);
    return page;
  }).finally(() => pending.delete(key));
  pending.set(key, load);
  return load;
}

async function loadPage(selection: Selection, scope: string, cursor: string): Promise<TencentHotPage> {
  const { channel, pageId, filter } = selection;
  const context = cursor ? decodeCursor(scope, cursor) : undefined;
  if (cursor && !context) throw new TencentQueryError('列表已过期，请重新加载', 410);

  const library = pageId === LIBRARY_PAGE;
  const response = await fetchUpstreamJson<PageResponse>(library ? LIBRARY_URL : CHANNEL_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Referer: 'https://v.qq.com/', Origin: 'https://v.qq.com' },
    body: JSON.stringify(buildRequest(selection, context)),
    cache: 'no-store',
  });
  const data = response?.data;
  const modules = library ? data?.modules?.normal?.cards : data?.CardList;
  if (response?.ret !== 0 || !Array.isArray(modules)) throw new Error('腾讯视频栏目响应异常');
  const { list, filters } = readCards(modules, selection);
  const libraryCard = library && !cursor ? modules.find((card) => card?.type === 'searchlist_card') : undefined;
  const groups = libraryCard ? readGroups(libraryCard, channel) : [];
  const foldCount = Number(libraryCard?.params?.i_fold_show_item_num);
  // 腾讯的折叠行数不含排序行及依赖当前类型的子类行。
  const foldAfter = foldCount > 0 ? 1 + foldCount : groups.length;
  const next = data?.page_context;
  let nextCursor: string | null = null;
  if (data?.has_next_page && next && Object.keys(next).length) {
    const token = encodeCursor(scope, next);
    if (token !== cursor) nextCursor = token;
  }
  const homePageId = TENCENT_CHANNELS[channel].pageId;
  const home = scopeKey({ channel, pageId: homePageId, filter: '' });
  return {
    channel, list, groups, foldAfter, filters: pageId === homePageId && !cursor ? filters
      : (getCache<TencentHotPage>(home + ':page:')?.filters ?? filters),
    activeFilter: filter, updatedAt: Date.now(), fromCache: false,
    hasMore: nextCursor !== null, nextCursor,
  };
}
