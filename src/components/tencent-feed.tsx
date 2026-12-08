'use client';

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { keepPreviousData, useInfiniteQuery, useQueryClient, type InfiniteData } from '@tanstack/react-query';
import { defaultRangeExtractor, useVirtualizer } from '@tanstack/react-virtual';
import { api, ApiError } from '@/lib/client-api';
import { endsWithRepeatedPages, nextTencentPage, type FeedPageParam } from '@/lib/tencent-pagination';
import type { TencentChannel, TencentHotPage, TencentItem } from '@/lib/types';
import { cn } from '@/lib/utils';
import { EmptyState, ErrorState, LoadingState } from './states';

import type { useTmdbFeed } from './tmdb-feed';

type PosterItem = Omit<TencentItem, 'channel'>;

export function useTencentFeed(channel: TencentChannel, pageId = '', filter = '') {
  const client = useQueryClient();
  const queryKey = ['tencent-hot', channel, pageId, filter];
  const query = useInfiniteQuery<TencentHotPage, Error, InfiniteData<TencentHotPage, FeedPageParam>, typeof queryKey, FeedPageParam>({
    queryKey,
    staleTime: 2 * 60 * 60 * 1000,
    initialPageParam: { pageId, cursor: '' },
    placeholderData: keepPreviousData,
    queryFn: ({ pageParam, signal }) => api.tencentHot(channel, pageParam.pageId, filter, pageParam.cursor, signal),
    getNextPageParam: nextTencentPage,
  });

  const expired = query.error instanceof ApiError && query.error.status === 410;
  const retry = () => {
    if (expired) void client.resetQueries({ queryKey, exact: true });
    else if (query.isFetchNextPageError) void query.fetchNextPage();
    else void query.refetch();
  };
  return { query, expired, retry };
}

export function TencentResults({ feed, onPick, scroller: externalScroller, library }: {
  feed: ReturnType<typeof useTencentFeed | typeof useTmdbFeed>;
  onPick: (title: string) => void;
  /**
   * 外部滚动容器（首页推荐区 / 片库页）：
   * 传入后本组件不再自建滚动区，由外层（含标题、频道、筛选条）统一滚动。
   */
  scroller?: RefObject<HTMLElement | null>;
  /** 片库版式：大卡 + 年份/副标题/标签 */
  library?: boolean;
}) {
  const libraryMode = Boolean(library);
  const { query, expired, retry } = feed;
  const { hasNextPage, isFetching, isPlaceholderData, isError, fetchNextPage } = query;
  const { items, waitForScroll } = useMemo(() => {
    const pages = query.data?.pages ?? [];
    const params = query.data?.pageParams ?? [];
    const unique = new Map<string, PosterItem>();
    for (const page of pages) {
      for (const item of page.list) if (!unique.has(item.id)) unique.set(item.id, item);
    }
    // 两个来源可以出现同一部影片。片库首屏与推荐重叠时，继续取片库下一页。
    const pageId = params.at(-1)?.pageId;
    const start = pageId ? params.findIndex(p => p.pageId === pageId) : -1;
    const waitForScroll = start >= 0 && endsWithRepeatedPages(pages.slice(start), 3);
    return { items: [...unique.values()], waitForScroll };
  }, [query.data]);
  const sentinel = useRef<HTMLDivElement>(null);
  const homeScroller = useRef<HTMLDivElement>(null);
  const pane = externalScroller ?? homeScroller;
  const autoFillTimes = useRef<number[]>([]);
  useEffect(() => {
    const node = sentinel.current;
    const scroller = pane.current;
    if (!node || !scroller || !hasNextPage || isFetching || isPlaceholderData || isError) return;
    const fetchMore = () => void fetchNextPage({ cancelRefetch: false });
    if (!libraryMode || waitForScroll || typeof IntersectionObserver === 'undefined') {
      let frame = 0;
      let cooldown = 0;
      const schedule = (autoFill: boolean) => {
        if (frame) return;
        frame = requestAnimationFrame(() => {
          frame = 0;
          const threshold = libraryMode ? 200 : Math.max(1200, scroller.clientHeight * 2);
          const nearEnd = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight <= threshold;
          if (!nearEnd || !navigator.onLine) return;
          if (autoFill && !libraryMode) {
            // 窄屏可能要连续补多页才铺满预取区，限制无滚动时的请求频率。
            const now = Date.now();
            const recent = autoFillTimes.current.filter(time => now - time < 5000);
            autoFillTimes.current = recent;
            if (recent.length >= 10) {
              cooldown = window.setTimeout(() => schedule(true), recent[0] + 5000 - now);
              return;
            }
            recent.push(now);
          }
          fetchMore();
        });
      };
      const check = () => schedule(false);
      const wheel = (event: WheelEvent) => { if (event.deltaY > 0) check(); };
      const keydown = (event: KeyboardEvent) => {
        if (['End', 'PageDown', 'ArrowDown', ' '].includes(event.key)) check();
      };
      if (!waitForScroll) schedule(true);
      scroller.addEventListener('scroll', check, { passive: true });
      window.addEventListener('resize', check);
      window.addEventListener('online', check);
      scroller.addEventListener('wheel', wheel, { passive: true });
      scroller.addEventListener('touchmove', check, { passive: true });
      scroller.addEventListener('keydown', keydown);
      return () => {
        cancelAnimationFrame(frame);
        clearTimeout(cooldown);
        scroller.removeEventListener('scroll', check);
        window.removeEventListener('resize', check);
        window.removeEventListener('online', check);
        scroller.removeEventListener('wheel', wheel);
        scroller.removeEventListener('touchmove', check);
        scroller.removeEventListener('keydown', keydown);
      };
    }
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) fetchMore();
    }, { root: scroller, rootMargin: '0px 0px 200px' });
    observer.observe(node);
    return () => observer.disconnect();
  }, [pane, libraryMode, hasNextPage, isFetching, isPlaceholderData, isError, fetchNextPage, waitForScroll, query.data]);

  return (
    <div aria-busy={isFetching} {...(!libraryMode && !externalScroller && {
      ref: homeScroller, role: 'region', 'aria-label': '为你推荐', tabIndex: 0,
      className: 'min-h-0 flex-1 overflow-y-auto overscroll-y-contain scrollbar-thin',
    })}>
      {query.isPending && (libraryMode ? <LoadingState label="正在加载影片…" /> : <PosterSkeleton />)}
      {items.length > 0 && (libraryMode ? (
        <div className="grid items-start grid-cols-2 min-[480px]:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6 gap-x-3 gap-y-6 sm:gap-x-5">
          {items.map((item) => <Poster key={item.id} item={item} onPick={onPick} library />)}
        </div>
      ) : <HomePosterGrid items={items} onPick={onPick} scroller={pane} />)}
      {isError && <ErrorState message={expired ? '列表已过期，请重新加载' : '影片加载失败'} onRetry={retry} />}
      {query.isSuccess && !items.length && !hasNextPage && <EmptyState variant="plain" title="当前筛选暂无影片" />}
      <div ref={sentinel} aria-hidden="true" className="h-px w-full" />
      {/* 加载提示浮在视口底部，不占列表末尾的任何高度 */}
      {query.isFetchingNextPage && (
        <div role="status" className="pointer-events-none sticky bottom-0 z-10 h-0">
          <div className="-translate-y-full flex justify-center pb-3">
            <span className="rounded-full border border-line bg-surface px-2.5 py-1 text-xs text-muted shadow-md">
              正在加载更多影片…
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

/** 移动端保底列数：保持旧版 4 列紧凑排布，窄屏不因列宽下限退化成 1~2 列 */
const MIN_COLUMNS = 4;
/** 超宽屏列数上限：继续加列会让单张封面过小，反而增加视觉噪音 */
const MAX_COLUMNS = 12;
/** 单列封面的期望最小宽度（px）：屏宽每增加这么多就多一列，而不是把封面无限拉大。
 *  200px 与旧版限宽 1152px 下 4 列的实际封面宽度（约 234px）接近，视觉密度不变 */
const MIN_POSTER_WIDTH = 200;
const homeRowClass = 'grid items-start gap-x-1.5 pb-3 sm:gap-x-4 sm:pb-4';
const gridTemplate = (columns: number) => `repeat(${columns}, minmax(0, 1fr))`;

/**
 * 全幅版式下列数必须跟着容器宽度走：固定 4 列在 1920px 下会得到 400px+ 的巨型封面。
 * 用 ResizeObserver 测量网格自身宽度，换算成「每列不小于 148px」的列数。
 */
function usePosterColumns(ref: RefObject<HTMLElement | null>) {
  const [columns, setColumns] = useState(MIN_COLUMNS);
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    const measure = () => {
      const width = node.clientWidth;
      if (width <= 0) return;
      const next = Math.min(MAX_COLUMNS, Math.max(MIN_COLUMNS, Math.floor(width / MIN_POSTER_WIDTH)));
      setColumns((prev) => (prev === next ? prev : next));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [ref]);
  return columns;
}

/** 首屏骨架：列数与真实网格同一套换算，占位形状不会与结果错位 */
function PosterSkeleton() {
  const ref = useRef<HTMLDivElement>(null);
  const columns = usePosterColumns(ref);
  return (
    <div role="status" ref={ref} className={homeRowClass} style={{ gridTemplateColumns: gridTemplate(columns) }}>
      <span className="sr-only">正在加载影片…</span>
      {Array.from({ length: columns * 2 }, (_, index) => (
        <div key={index} aria-hidden="true" className="card">
          <div className="aspect-[2/3] rounded-lg bg-chip" />
          <div className="m-2 h-4 w-2/3 rounded bg-chip" />
        </div>
      ))}
    </div>
  );
}
function HomePosterGrid({ items, onPick, scroller }: {
  items: PosterItem[];
  onPick: (title: string) => void;
  scroller: RefObject<HTMLElement | null>;
}) {
  // 第一行留在文档流，用真实卡片（含行距）测量其余行在当前屏宽下的高度；
  // 同时用它的宽度决定列数（全幅版式下列数随屏宽增长，固定 4 列会放大成巨型封面）。
  const firstRow = useRef<HTMLDivElement>(null);
  const columns = usePosterColumns(firstRow);
  /** 虚拟行容器（第 2 行起的绝对定位基准） */
  const listBox = useRef<HTMLDivElement>(null);
  const [rowHeight, setRowHeight] = useState(0);
  const [listOffset, setListOffset] = useState(0);
  const [focusedRow, setFocusedRow] = useState<number | null>(null);
  useLayoutEffect(() => {
    const row = firstRow.current!;
    const measure = () => setRowHeight(row.getBoundingClientRect().height);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(row);
    return () => observer.disconnect();
  }, []);

  // 滚动容器里还有标题、频道导航、筛选条等前置内容，虚拟列表必须知道自己在
  // 滚动内容中的绝对起点（scrollMargin），否则可见区间会整体偏移、漏渲染行。
  useLayoutEffect(() => {
    const box = listBox.current;
    const pane = scroller.current;
    if (!box || !pane) return;
    const measure = () => {
      const offset = box.getBoundingClientRect().top - pane.getBoundingClientRect().top + pane.scrollTop;
      setListOffset(Math.max(0, Math.round(offset)));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    observer.observe(pane);
    window.addEventListener('resize', measure);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [scroller, rowHeight]);

  const rows = useVirtualizer({
    getScrollElement: () => scroller.current,
    count: Math.max(0, Math.ceil(items.length / columns) - 1),
    enabled: rowHeight > 0,
    estimateSize: () => rowHeight,
    scrollMargin: listOffset,
    overscan: 2,
    rangeExtractor: range => {
      const visible = defaultRangeExtractor(range);
      if (focusedRow !== null && focusedRow < range.count && !visible.includes(focusedRow)) {
        visible.push(focusedRow);
        visible.sort((a, b) => a - b);
      }
      return visible;
    },
  });
  useLayoutEffect(() => { rows.measure(); }, [rows, rowHeight]);

  const posters = (row: number) => items.slice(row * columns, (row + 1) * columns)
    .map(item => <Poster key={item.id} item={item} onPick={onPick} library={false} />);
  return (
    <>
      <div ref={firstRow} className={homeRowClass} style={{ gridTemplateColumns: gridTemplate(columns) }}>
        {posters(0)}
      </div>
      <div ref={listBox} className="relative" style={{ height: rows.getTotalSize() }}>
        {rows.getVirtualItems().map(row => (
          <div key={row.key} className={cn(homeRowClass, 'absolute inset-x-0')}
            style={{ top: row.start - listOffset, gridTemplateColumns: gridTemplate(columns) }}
            onFocus={() => setFocusedRow(row.index)} onBlur={() => setFocusedRow(null)}>
            {posters(row.index + 1)}
          </div>
        ))}
      </div>
    </>
  );
}

function Poster({ item, onPick, library }: { item: PosterItem; onPick: (title: string) => void; library: boolean }) {
  const [failedUrl, setFailedUrl] = useState('');
  return (
    <button className={cn('text-left min-w-0 group', !library && 'card overflow-hidden hover:shadow-md')}
      onClick={() => onPick(item.title)} aria-label={`搜索《${item.title}》`}>
      <div className="relative aspect-[2/3] rounded-lg overflow-hidden bg-chip flex items-center justify-center">
        {item.pic && failedUrl !== item.pic ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={item.pic} alt="" loading="lazy" referrerPolicy="no-referrer"
            className="w-full h-full object-cover" onError={() => setFailedUrl(item.pic)} />
        ) : <span className="text-xs text-faint">暂无封面</span>}
        {library && item.year && <span className="absolute top-0 left-0 bg-black/65 text-white rounded-br px-1.5 py-0.5 text-xs">{item.year}</span>}
        {item.remark && <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent px-2 pb-1 pt-4 text-right text-xs text-white truncate">{item.remark}</span>}
      </div>
      <p className={cn('font-medium truncate text-content group-hover:text-accent', library ? 'mt-2 text-base' : 'p-2 text-xs')} title={item.title}>{item.title}</p>
      {library && item.subtitle && <p className="text-sm text-muted truncate mt-0.5">{item.subtitle}</p>}
      {library && item.tag && <span className="inline-block max-w-full truncate rounded bg-chip px-1.5 text-xs text-muted mt-1">{item.tag}</span>}
    </button>
  );
}
