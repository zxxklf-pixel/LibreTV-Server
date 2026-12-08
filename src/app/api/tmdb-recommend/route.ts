import { NextResponse } from 'next/server';
import { guardRequest, jsonError } from '@/lib/api-guard';
import { fetchUpstream, getCache, setCache } from '@/lib/fetch-utils';

import { TMDB_REGIONS, type TmdbPage } from '@/lib/tmdb';

export const runtime = 'nodejs';

const MAX_PAGE = 500;
const text = (value: unknown) => typeof value === 'string' ? value.trim() : '';

export async function GET(req: Request) {
  const guarded = guardRequest(req);
  if (guarded) return guarded;
  const params = new URL(req.url).searchParams;
  const type = params.get('type') ?? 'movie';
  const regionId = (params.get('region') ?? 'all').toLowerCase();
  const region = TMDB_REGIONS.find(option => option.id === regionId);
  if (!region) return jsonError('无效的 TMDB 地区', 400);
  const rawPage = params.get('page') ?? '1';
  const page = Number(rawPage);
  if ((type !== 'movie' && type !== 'tv') || !/^[1-9]\d{0,2}$/.test(rawPage) || page > MAX_PAGE) {
    return jsonError('无效的 TMDB 类别或页码', 400);
  }

  const token = process.env.TMDB_READ_TOKEN?.trim();
  const key = process.env.TMDB_API_KEY?.trim();
  if (!token && !key) return jsonError('服务器尚未配置 TMDB 访问凭据', 503);

  const cacheKey = `tmdb:zh-CN:${type}:${region.id}:${page}`;
  const cached = getCache<TmdbPage>(cacheKey);
  const headers = { 'Cache-Control': 'private, no-store' };
  if (cached) return NextResponse.json(cached, { headers });
  const url = new URL(region.countries ? `https://api.tmdb.org/3/discover/${type}` : `https://api.tmdb.org/3/${type}/popular`);
  if (region.countries) {
    url.searchParams.set('with_origin_country', region.countries);
    url.searchParams.set('sort_by', 'popularity.desc');
  }
  url.searchParams.set('language', 'zh-CN');
  url.searchParams.set('page', rawPage);
  if (!token && key) url.searchParams.set('api_key', key);

  try {
    const res = await fetchUpstream(url.href, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      safeRedirects: false, redirect: 'error', cache: 'no-store', timeoutMs: 10000,
    });
    if (res.status === 401 || res.status === 403) return jsonError('TMDB 拒绝了服务器的访问凭据', 502);
    if (res.status === 429) return jsonError('TMDB 请求频繁，请稍后再试', 429);
    if (!res.ok) return jsonError('TMDB 推荐暂时不可用', 502);
    const data = await res.json();
    if (!Array.isArray(data?.results) || data.page !== page || !Number.isInteger(data.total_pages) || data.total_pages < 0) {
      return jsonError('TMDB 返回了无效的推荐数据', 502);
    }
    const list: TmdbPage['list'] = [];
    for (const item of data.results) {
      if (!item || !Number.isSafeInteger(item.id) || item.id < 1 || item.adult === true) continue;
      const title = type === 'movie' ? text(item.title) || text(item.original_title) : text(item.name) || text(item.original_name);
      if (!title) continue;
      const path = text(item.poster_path);
      const year = text(type === 'movie' ? item.release_date : item.first_air_date).match(/^\d{4}/)?.[0];
      const score = typeof item.vote_average === 'number' && item.vote_average > 0 && item.vote_average <= 10
        ? item.vote_average.toFixed(1) + ' 分' : '';
      list.push({
        id: `${type}-${item.id}`, title,
        pic: /^\/[a-zA-Z0-9_-]+\.(?:jpg|png|webp)$/.test(path) ? 'https://image.tmdb.org/t/p/w342' + path : '',
        remark: [year, score].filter(Boolean).join(' · '),
      });
    }
    const result: TmdbPage = { channel: 'tmdb', type, region: region.id,
      regions: TMDB_REGIONS.map(({ id, name }) => ({ id, name })), list, nextCursor: page < Math.min(data.total_pages, MAX_PAGE) ? String(page + 1) : null };
    setCache(cacheKey, result, 15 * 60 * 1000);
    return NextResponse.json(result, { headers });
  } catch {
    return jsonError('无法连接 TMDB，请稍后再试', 502);
  }
}
