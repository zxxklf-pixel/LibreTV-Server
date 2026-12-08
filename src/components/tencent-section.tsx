'use client';

import { TmdbFeed } from './tmdb-feed';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import type { RefObject } from 'react';
import { TENCENT_CHANNELS, channelFromParam, libraryHref } from '@/lib/tencent-filters';
import type { TencentChannel } from '@/lib/types';
import { cn } from '@/lib/utils';
import { TencentResults, useTencentFeed } from './tencent-feed';

/**
 * 首页推荐区：自身不再是滚动容器，标题、频道导航、筛选条与海报一起
 * 随外层滚动容器上滚；页面只保留搜索胶囊吸顶。
 */
export function RecommendSection({ scroller, onPick }: {
  /** 外层滚动容器（首页 main），供虚拟列表换算可见区间 */
  scroller: RefObject<HTMLElement | null>;
  onPick: (title: string) => void;
}) {
  const param = useSearchParams().get('channel');
  const channel = channelFromParam(param);
  const tmdb = param === 'tmdb';
  return (
    <section aria-label="影视推荐" className="pb-8">

      {/* items-start：左栏按自身高度吸顶，不随海报行高拉伸 */}
      <div className="grid grid-cols-[4.5rem_minmax(0,1fr)] items-start gap-2 sm:grid-cols-[8rem_minmax(0,1fr)] sm:gap-5 lg:grid-cols-[10rem_minmax(0,1fr)] lg:gap-6">
        {/* .home-sidebar：吸顶在搜索栏下方，自带滚动条，独立于右侧内容滚动 */}
        <nav aria-label="频道" className="home-sidebar scrollbar-thin flex min-w-0 flex-col gap-1 border-r border-line pr-1.5 sm:pr-3">
          {Object.entries({ ...TENCENT_CHANNELS, tmdb: { name: 'TMDB' } }).map(([key, { name }]) => (
            <Link key={key} href={'/?channel=' + key} replace scroll={false} aria-current={(tmdb ? 'tmdb' : channel) === key ? 'page' : undefined}
              className={cn('rounded-md px-1.5 py-2 text-sm sm:px-3', (tmdb ? 'tmdb' : channel) === key ? 'bg-accent text-on-accent' : 'text-muted hover:bg-hover hover:text-content')}>
              {name}
            </Link>
          ))}
        </nav>
        {tmdb ? <TmdbFeed onPick={onPick} scroller={scroller} /> : <ChannelFeed key={channel} channel={channel} onPick={onPick} scroller={scroller} />}
      </div>
    </section>
  );
}

function ChannelFeed({ channel, onPick, scroller }: {
  channel: TencentChannel;
  onPick: (title: string) => void;
  scroller: RefObject<HTMLElement | null>;
}) {
  const feed = useTencentFeed(channel);
  const filters = feed.query.data?.pages[0]?.filters ?? [];
  return (
    <div className="flex min-w-0 flex-col">
      <nav aria-label="片库筛选" className="mb-3 flex items-center gap-1.5 overflow-x-auto whitespace-nowrap py-1 text-xs sm:text-sm">
        <span aria-current="page" className="shrink-0 rounded-md bg-accent/10 px-2.5 py-2 font-medium text-accent">为你推荐</span>
        {filters.map((tag) => (
          <Link key={JSON.stringify([tag.pageId, tag.filterValue, tag.title])} href={libraryHref(channel, tag.filterValue, tag.pageId)}
            prefetch={false} className="shrink-0 rounded-md px-2.5 py-2 text-muted hover:bg-hover hover:text-content">
            {tag.title}
          </Link>
        ))}
      </nav>
      <TencentResults feed={feed} scroller={scroller} onPick={onPick} />
    </div>
  );
}
