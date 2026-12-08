import { expect, it } from 'vitest';
import { LIBRARY_PAGE } from './tencent-filters';
import { endsWithRepeatedPages, nextTencentPage } from './tencent-pagination';

const page = (ids: string[], nextCursor: string | null) => ({ list: ids.map(id => ({ id })), nextCursor });
const home = (cursor: string) => ({ pageId: '', cursor });
const library = (cursor: string) => ({ pageId: LIBRARY_PAGE, cursor });

it('continues recommendations after an overlap and switches to the channel library after two wholly repeated pages', () => {
  const pages = [page(['a', 'b'], '1'), page(['a'], '2')];
  const params = [home(''), home('1')];
  expect(nextTencentPage(pages[1], pages, params[1], params)).toEqual(home('2'));
  expect(nextTencentPage(page(['b', 'c'], '3'), [...pages, page(['b', 'c'], '3')], home('2'), [...params, home('2')])).toEqual(home('3'));
  pages.push(page(['b'], '3'));
  params.push(home('2'));
  expect(nextTencentPage(pages[2], pages, params[2], params)).toEqual(library(''));

  // 片库首屏可以全是推荐过的旧片，且游标值可以恰好和推荐游标相同。
  pages.push(page(['a', 'b'], '1'));
  params.push(library(''));
  expect(nextTencentPage(pages[3], pages, params[3], params)).toEqual(library('1'));
  expect(endsWithRepeatedPages(pages.slice(3), 3)).toBe(false);
  pages.push(page(['c'], null));
  params.push(library('1'));
  expect(nextTencentPage(pages[4], pages, params[4], params)).toBeUndefined();
});

it('hands off exhausted recommendations but ends ordinary library and special category feeds', () => {
  const last = page(['a'], null);
  expect(nextTencentPage(last, [last], home(''), [home('')])).toEqual(library(''));
  for (const pageId of [LIBRARY_PAGE, '100303']) {
    const param = { pageId, cursor: 'seen' };
    expect(nextTencentPage(last, [last], param, [param])).toBeUndefined();
    expect(nextTencentPage(page(['b'], 'seen'), [last], param, [param])).toBeUndefined();
  }
  expect(nextTencentPage(page(['b'], 'seen'), [last], home('seen'), [home('seen')])).toEqual(library(''));
});
