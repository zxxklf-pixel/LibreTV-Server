export const TMDB_REGIONS = [
  { id: 'all', name: '全部地区', countries: '' },
  { id: 'cn', name: '中国大陆', countries: 'CN' },
  { id: 'hmt', name: '港澳台', countries: 'HK|MO|TW' },
  { id: 'jp', name: '日本', countries: 'JP' },
  { id: 'kr', name: '韩国', countries: 'KR' },
  { id: 'us', name: '美国', countries: 'US' },
  { id: 'europe', name: '欧洲', countries: 'AD|AL|AT|AX|BA|BE|BG|BY|CH|CZ|DE|DK|EE|ES|FI|FO|FR|GB|GG|GI|GR|HR|HU|IE|IM|IS|IT|JE|LI|LT|LU|LV|MC|MD|ME|MK|MT|NL|NO|PL|PT|RO|RS|RU|SE|SI|SJ|SK|SM|UA|VA|XK' },
  { id: 'ca', name: '加拿大', countries: 'CA' },
  { id: 'in', name: '印度', countries: 'IN' },
  { id: 'th', name: '泰国', countries: 'TH' },
] as const;

export interface TmdbPage {
  channel: 'tmdb';
  type: 'movie' | 'tv';
  region: string;
  regions: { id: string; name: string }[];
  list: { id: string; title: string; pic: string; remark: string }[];
  nextCursor: string | null;
}
