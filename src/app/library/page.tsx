'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useRef, useState } from 'react';
import { Header } from '@/components/header';
import { Icon } from '@/components/icon';
import { TencentResults, useTencentFeed } from '@/components/tencent-feed';
import { addSearchHistory } from '@/lib/db';
import { TENCENT_CHANNELS, LIBRARY_PAGE, changeLibraryFilter, channelFromParam, libraryHref } from '@/lib/tencent-filters';
import type { TencentChannel, TencentFilterGroup } from '@/lib/types';
import { cn } from '@/lib/utils';

export default function LibraryPage() {
  return (
    <div className="flex h-dvh flex-col">
      <Header showSearch />
      <Suspense><LibraryContent /></Suspense>
    </div>
  );
}

function LibraryContent() {
  const params = useSearchParams();
  const channel = channelFromParam(params.get('channel'));
  const pageId = params.get('list_page_id') || LIBRARY_PAGE;
  const activeLink = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    activeLink.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [channel]);
  return (
    <main className="mx-auto flex min-h-0 w-full max-w-[1680px] flex-1 flex-col gap-4 px-4 pt-5 pb-0 md:flex-row md:gap-8 lg:px-8">
      <nav aria-label="片库频道" className="flex shrink-0 gap-2 overflow-x-auto overscroll-contain scrollbar-thin md:w-32 md:flex-col md:gap-1 md:overflow-x-hidden md:overflow-y-auto md:border-r md:border-line md:pr-4">
        {Object.entries(TENCENT_CHANNELS).map(([key, { name }]) => (
          <Link key={key} ref={key === channel ? activeLink : undefined} href={libraryHref(channelFromParam(key))}
            scroll={false} aria-current={key === channel ? 'page' : undefined}
            className={cn('shrink-0 whitespace-nowrap px-3 py-2 rounded-lg text-sm md:text-base', key === channel ? 'bg-accent/10 text-accent font-semibold' : 'text-muted hover:bg-hover')}>
            {name}
          </Link>
        ))}
      </nav>
      <LibraryList key={channel + pageId} channel={channel} pageId={pageId} filter={params.get('filter') ?? ''} />
    </main>
  );
}

function LibraryList({ channel, pageId, filter }: { channel: TencentChannel; pageId: string; filter: string }) {
  const router = useRouter();
  const feed = useTencentFeed(channel, pageId, filter);
  const scroller = useRef<HTMLElement>(null);
  const [expanded, setExpanded] = useState(false);
  const page = feed.query.data?.pages[0];
  const groups = page?.groups ?? [];
  // 首页「免费热剧」等入口仍携带资费条件，片库只从展示行中移除它。
  const filterRows = groups.filter(group => group.key !== 'ipay' && group.key !== 'pay');
  const foldAfter = page?.foldAfter ?? filterRows.length;
  let primaryRows = 0;
  const visibleGroups = filterRows.filter((group) => {
    if (!group.parent) primaryRows++;
    return expanded || primaryRows <= foldAfter;
  });
  const canFold = filterRows.filter((group) => !group.parent).length > foldAfter;
  const pick = (title: string) => {
    void addSearchHistory(title).catch(() => {});
    router.push('/?s=' + encodeURIComponent(title));
  };
  const select = (group: TencentFilterGroup, value: string) => {
    const next = changeLibraryFilter(groups, group.key, value);
    router.replace(libraryHref(channel, next, pageId), { scroll: false });
  };
  return (
    <section ref={scroller} tabIndex={0} aria-label={TENCENT_CHANNELS[channel].name + '片库'}
      className="min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-y-contain scrollbar-thin">
      <h1 className="sr-only">{TENCENT_CHANNELS[channel].name}片库</h1>
      <Link href={'/?channel=' + channel} className="inline-flex items-center gap-1 text-sm text-muted hover:text-content mb-3">
        <Icon name="chevronDown" className="h-4 w-4 rotate-90" />返回{TENCENT_CHANNELS[channel].name}
      </Link>
      <div className="mb-4" aria-label="分类筛选">
        {visibleGroups.map((group) => (
          <FilterRow key={group.key} group={group} pending={feed.query.isPlaceholderData} select={select} />
        ))}
        {canFold && (
          <button className="mx-auto flex items-center gap-1 px-4 py-2 text-sm text-muted hover:text-content"
            aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
            {expanded ? '收起' : '展开'}<Icon name="chevronDown" className={cn('h-3.5 w-3.5', expanded && 'rotate-180')} />
          </button>
        )}
      </div>
      <TencentResults feed={feed} scroller={scroller} library onPick={pick} />
    </section>
  );
}

function FilterRow({ group, pending, select }: {
  group: TencentFilterGroup;
  pending: boolean;
  select: (group: TencentFilterGroup, value: string) => void;
}) {
  const row = useRef<HTMLDivElement>(null);
  const active = group.options.find((option) => option.selected)?.value;
  useEffect(() => {
    const el = row.current;
    const button = el?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (el && button && el.scrollWidth > el.clientWidth) {
      el.scrollLeft += button.getBoundingClientRect().left - el.getBoundingClientRect().left
        - (el.clientWidth - button.offsetWidth) / 2;
    }
  }, [active]);

  return (
    <div ref={row} role="group" aria-label={group.name}
      className={cn('flex overflow-x-auto sm:flex-wrap items-center gap-x-5 px-2 py-1 scrollbar-thin',
        group.parent && 'bg-chip rounded-md')}>
      {group.options.map((option) => (
        <button key={option.value} aria-pressed={option.selected} disabled={pending}
          onClick={() => select(group, option.value)}
          className={cn('shrink-0 py-2 text-sm hover:text-accent', option.selected ? 'font-semibold text-accent' : 'text-muted')}>
          {option.title}
        </button>
      ))}
    </div>
  );
}
