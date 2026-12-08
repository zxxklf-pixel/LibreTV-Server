import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { signSession } from '@/lib/auth';
import { fetchUpstreamJson } from '@/lib/fetch-utils';
import { GET } from './route';

vi.mock('@/lib/fetch-utils', async (original) => ({
  ...(await original<typeof import('@/lib/fetch-utils')>()),
  fetchUpstreamJson: vi.fn(),
}));

const upstream = vi.mocked(fetchUpstreamJson);
const library = 'channel_list_second_page';
const poster = { cid: 'series1', title: '猎杀', image_url_vertical: 'http://puui.qpic.cn/cover.jpg' };
const moduleCard = (type: string, cards: unknown[], slot = 'list') => ({
  type, children_list: { [slot]: { cards } },
});
const tags = moduleCard('pc_hot_filter', [
  { type: 'pc_hot_filter_child', params: { label_title: '爱情', page_id: library, filter_value: 'itype=1' } },
  { type: 'pc_hot_filter_child', params: { label_title: '剧场', page_id: '100303' } },
]);
const defaultPage = {
  ret: 0,
  data: {
    CardList: [tags, moduleCard('pc_card_ad', [{ type: 'pc_video', params: { ...poster, cid: 'ad' } }]),
      moduleCard('pc_video', [{ type: 'pc_video', params: poster }])],
    has_next_page: false,
  },
};

function request(query: string, authenticated = true) {
  const headers = authenticated ? { cookie: 'ltv_session=' + signSession().token } : undefined;
  return GET(new Request('http://localhost/api/tencent-hot?' + query, { headers }));
}

beforeEach(() => { vi.stubEnv('PASSWORD', 'test'); upstream.mockReset(); });
afterEach(() => vi.unstubAllEnvs());

it('requires a session and rejects invalid channels and filter/page combinations', async () => {
  expect((await request('channel=tv', false)).status).toBe(401);
  for (const qs of ['channel=constructor', 'channel=tv&list_page_id=https://example.com', 'channel=tv&filter=itype=1&list_page_id=100303']) {
    expect((await request(qs)).status).toBe(400);
  }
  expect(upstream).not.toHaveBeenCalled();
});

it('distinguishes legacy cursors from malformed ones', async () => {
  // 旧版游标（服务端内存里的 64 位 token）升级后必然解析失败，让前端按「过期」重建列表
  expect((await request('channel=tv&cursor=' + 'a'.repeat(64))).status).toBe(410);
  expect((await request('channel=tv&cursor=oops')).status).toBe(400);
  expect(upstream).not.toHaveBeenCalled();
});

it.each([
  ['cartoon', '100119', 'iarea=1'],
  ['child', '100150', 'itype=2'],
  ['doco', '100105', 'itype=4'],
])('uses the %s channel for both recommendations and filtered library requests', async (channel, pageId, filter) => {
  upstream.mockResolvedValueOnce(defaultPage).mockResolvedValueOnce({
    ret: 0, data: { modules: { normal: { cards: [] } } },
  });
  const qs = new URLSearchParams({ channel, refresh: '1' });
  expect((await request(qs.toString())).status).toBe(200);
  qs.set('filter', filter);
  expect((await request(qs.toString())).status).toBe(200);
  const [home, filtered] = upstream.mock.calls.map(([, init]) => JSON.parse(String(init?.body)).page_params);
  expect(home).toMatchObject({ page_type: 'channel', page_id: pageId });
  expect(filtered).toMatchObject({ page_id: 'channel_list', channel_id: pageId, filter_params: filter });
});

it('reads only the recommendation modules, keeps the tag order and refreshes the cache on demand', async () => {
  upstream.mockResolvedValue(defaultPage);
  const qs = 'channel=tv';
  const first = await (await request(qs + '&refresh=1')).json();
  expect(first.filters).toEqual([
    { title: '爱情', pageId: library, filterValue: 'itype=1' },
  ]);
  expect(first.list).toEqual([{ id: 'series1', title: '猎杀', pic: 'https://puui.qpic.cn/cover.jpg', remark: '', channel: 'tv' }]);
  expect(first.fromCache).toBe(false);
  expect((await (await request(qs)).json()).fromCache).toBe(true);
  expect(upstream).toHaveBeenCalledTimes(1);
  await request(qs + '&refresh=1');
  expect(upstream).toHaveBeenCalledTimes(2);
});

it('serves small QPic covers for home recommendations and preserves other image URLs', async () => {
  const portrait = 'puui.qpic.cn/vcover_vt_pic/0/series';
  const landscape = 'vcover-hz-pic.puui.qpic.cn/vcover_hz_pic/0/film';
  const covers = [
    [`http://${portrait}/0`, `https://${portrait}/350`],
    [`//${landscape}/0?format=webp`, `https://${landscape}/350?format=webp`],
    [`https://${portrait}/720`, `https://${portrait}/350`],
    [`https://${portrait}/180`, `https://${portrait}/180`],
    ['https://puui.qpic.cn/other/0', 'https://puui.qpic.cn/other/0'],
    ['https://example.org/vcover_vt_pic/0/series/0', 'https://example.org/vcover_vt_pic/0/series/0'],
  ];
  const cards = covers.map(([url], i) => ({
    type: 'pc_video', params: { cid: String(i), title: '影片', image_url_vertical: url },
  }));
  upstream.mockResolvedValue({ ret: 0, data: { CardList: [moduleCard('pc_video', cards)] } });
  const page = await (await request('channel=movie&refresh=1')).json();
  expect(page.list.map((item: { pic: string }) => item.pic)).toEqual(covers.map(([, expected]) => expected));
});

it('sends captured library parameters and round-trips the whole page context only for that selection', async () => {
  const context = { _ctrl_page_index: '1', sdk_page_ctx: '{"page_offset":1}' };
  const libraryPage = {
    ret: 0, data: {
      modules: { normal: { cards: [moduleCard('searchlist_card', [
        { type: 'searchlist_poster_card', params: { cid: 'c', title: '尚公主', new_pic_vt: 'https://puui.qpic.cn/c', timelong: '全40集' } },
      ], 'poster_card')] } },
      has_next_page: true, page_context: context,
    },
  };
  upstream.mockResolvedValue(libraryPage);
  const qs = 'channel=tv&list_page_id=' + library + '&filter=itype%3D1';
  const first = await (await request(qs + '&refresh=1')).json();
  expect(first).toMatchObject({ activeFilter: 'itype=1', hasMore: true, list: [{ id: 'c', title: '尚公主', remark: '全40集' }] });
  const [url, init] = upstream.mock.calls[0];
  expect(url).toContain('/getMVLPage?');
  expect(JSON.parse(String(init?.body))).toEqual({ page_params: {
    channel_id: '100113', filter_params: 'itype=1', page_type: 'operation', page_id: 'channel_list',
  } });
  expect((await request(qs.replace('channel=tv', 'channel=movie') + '&cursor=' + first.nextCursor)).status).toBe(410);
  const next = await (await request(qs + '&cursor=' + first.nextCursor)).json();
  expect(JSON.parse(String(upstream.mock.calls[1][1]?.body)).page_context).toEqual(context);
  expect(next.hasMore).toBe(false); // repeated cursor
});

it('reads the shelves of a theatre channel and reports upstream failure without caching it', async () => {
  const qs = 'channel=tv&list_page_id=100303';
  upstream.mockResolvedValueOnce({ ret: -1 }).mockResolvedValueOnce({
    ret: 0, data: { CardList: [moduleCard('pc_shelves', [{ type: 'pc_shelves', params: poster }])] },
  });
  expect((await request(qs)).status).toBe(502);
  expect((await (await request(qs)).json()).list[0].title).toBe('猎杀');
  expect(JSON.parse(String(upstream.mock.calls[1][1]?.body)).page_params.page_id).toBe('100303');
});

it('keeps active library cursors usable during a long scroll across two channels', async () => {
  const cursors = new Map<string, string>();
  for (let i = 0; i < 260; i++) {
    upstream.mockResolvedValueOnce({
      ret: 0, data: { modules: { normal: { cards: [] } }, has_next_page: true, page_context: { index: i + 1 } },
    });
    const channel = i % 2 ? 'movie' : 'tv';
    const cursor = cursors.get(channel) ?? '';
    const result = await request(`channel=${channel}&list_page_id=${library}&cursor=${cursor}&refresh=1`);
    expect(result.status, `page ${i} of the scroll`).toBe(200);
    cursors.set(channel, (await result.json()).nextCursor);
  }
});

it('returns the actual family subgenres, selected values and poster metadata', async () => {
  const option = (key: string, name: string, value: string, title: string, extra = {}) => ({
    type: 'searchlist_filter_card',
    params: { filter_key: key, index_name: name, option_value: value, option_name: title, ...extra },
  });
  upstream.mockResolvedValue({ ret: 0, data: { modules: { normal: { cards: [{
    type: 'searchlist_card',
    children_list: {
      filter_card: { cards: [
        option('itype', '类型', '12', '家庭', { is_selected: '1' }),
        option('itype_family', '家庭', '-1', '全部', { dynamic_upper_cond: 'itype=12' }),
        option('itype_family', '家庭', '2', '家庭喜剧', { dynamic_upper_cond: 'itype=12', is_selected: '1' }),
        option('theater', '剧场', '-1', '剧场'),
      ] },
      poster_card: { cards: [{ type: 'searchlist_poster_card', params: {
        ...poster, year: '2026', sub_title: '平凡人家大戏启幕',
        latest_mark_label: '{"2":{"info":{"text":"上新"}}}',
      } }] },
    },
  }] } } } });
  const page = await (await request('channel=tv&filter=itype%3D12%26itype_family%3D2')).json();
  expect(page.groups.map((group: {key: string}) => group.key)).toEqual(['itype', 'itype_family']);
  expect(page.groups[1]).toMatchObject({ name: '家庭', parent: 'itype=12', options: [
    { title: '全部', value: '-1', selected: false }, { title: '家庭喜剧', value: '2', selected: true },
  ] });
  expect(page.list[0]).toMatchObject({ subtitle: '平凡人家大戏启幕', year: '2026', badge: '上新' });
});
