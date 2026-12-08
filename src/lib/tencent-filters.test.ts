import { expect, it } from 'vitest';
import { changeLibraryFilter, channelFromParam, libraryHref } from './tencent-filters';

it.each(['cartoon', 'child', 'doco'])('preserves the %s channel when opening its library', (key) => {
  const url = new URL(libraryHref(channelFromParam(key), 'sort=75'), 'https://libretv.example');
  expect(url.searchParams.get('channel')).toBe(key);
  expect(url.searchParams.get('filter')).toBe('sort=75');
});

const groups = [
  { key: 'sort', name: '排序', parent: '', options: [{ title: '最热', value: '75', selected: true }] },
  { key: 'itype', name: '类型', parent: '', options: [{ title: '家庭', value: '12', selected: true }] },
  { key: 'itype_family', name: '家庭', parent: 'itype=12', options: [{ title: '家庭喜剧', value: '2', selected: true }] },
  { key: 'iarea', name: '地区', parent: '', options: [{ title: '内地', value: '0', selected: true }] },
];
it('keeps independent selections, including zero, when changing a child or resetting it', () => {
  expect(changeLibraryFilter(groups, 'itype_family', '-1')).toBe('sort=75&itype=12&itype_family=-1&iarea=0');
});
it('changing genre removes the prior dependent subtype while retaining sort and region', () => {
  expect(changeLibraryFilter(groups, 'itype', '1')).toBe('sort=75&itype=1&iarea=0');
});
