'use client';

import type { RefObject } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import type { FeedPageParam } from '@/lib/tencent-pagination';
import { useInfiniteQuery, type InfiniteData } from '@tanstack/react-query';
import { api } from '@/lib/client-api';
import { TMDB_REGIONS, type TmdbPage } from '@/lib/tmdb';
import { cn } from '@/lib/utils';
import { TencentResults } from './tencent-feed';
import logo from './tmdb-logo.png';

export function useTmdbFeed(type: TmdbPage['type'], region: string) {
  const queryKey = ['tmdb', type, region];
  const query = useInfiniteQuery<TmdbPage, Error, InfiniteData<TmdbPage, FeedPageParam>, typeof queryKey, FeedPageParam>({
    queryKey,
    staleTime: 15 * 60 * 1000,
    initialPageParam: { pageId: 'tmdb', cursor: '1' },
    queryFn: ({ pageParam, signal }) => api.tmdb(type, region, pageParam.cursor, signal),
    getNextPageParam: last => last.nextCursor ? { pageId: 'tmdb', cursor: last.nextCursor } : undefined,
  });
  const retry = () => query.isFetchNextPageError ? void query.fetchNextPage() : void query.refetch();
  return { query, expired: false, retry };
}

export function TmdbFeed({ onPick, scroller }: { scroller: RefObject<HTMLElement | null>; onPick: (title: string) => void }) {
  const params = useSearchParams();
  const type = params.get('type') === 'tv' ? 'tv' : 'movie';
  const region = TMDB_REGIONS.find(r => r.id === params.get('region'))?.id ?? 'all';
  const feed = useTmdbFeed(type, region);
  const href = (t: string, r: string) => '/?channel=tmdb&type=' + t + '&region=' + r;
  const chip = (label: string, active: boolean, url: string) => (
    <Link key={url} href={url} replace scroll={false} prefetch={false} aria-current={active ? 'true' : undefined}
      className={cn('shrink-0 rounded-md px-2.5 py-2 text-sm', active ? 'bg-accent/10 font-medium text-accent' : 'text-muted hover:text-content hover:bg-hover')}>
      {label}
    </Link>
  );
  return (
    <div className="flex min-h-0 min-w-0 flex-col">
      <nav aria-label="作品类型" className="flex items-center gap-1">
        {chip('电影', type === 'movie', href('movie', region))}
        {chip('剧集', type === 'tv', href('tv', region))}
        <details className="relative ml-auto">
          <summary aria-label="关于 TMDB 数据来源" className="cursor-pointer list-none p-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={logo.src} width="64" alt="TMDB" />
          </summary>
          <p className="absolute right-0 z-10 w-52 rounded-lg border border-line bg-surface p-3 text-xs text-content shadow">
            This product uses the TMDB API but is not endorsed or certified by TMDB.
          </p>
        </details>
      </nav>
      <nav aria-label="制作地区" className="mb-3 flex flex-wrap gap-1">
        {TMDB_REGIONS.map(r => chip(r.name, region === r.id, href(type, r.id)))}
      </nav>
      <TencentResults key={type + region} scroller={scroller} feed={feed} onPick={onPick} />
    </div>
  );
}
