import { describe, expect, it } from 'vitest';
import { decodeCursor, encodeCursor, isCursorToken } from './tencent-hot';

/**
 * 游标编解码单测：翻页上下文必须完全由游标自带，服务端不持有跨请求状态。
 * 这里覆盖往返、跨选择隔离、篡改/超长/解压体积三类防御。
 */

const SCOPE = 'tencent-hot:["tv","100113",""]';
const OTHER = 'tencent-hot:["tv","channel_list_second_page",""]';
const CONTEXT = { page_index: '2', _ctrl_page_index: '2', sdk_page_ctx: '{"page_offset":2}' };

describe('分页游标', () => {
  it('往返保留完整 page_context，且格式可被路由层识别', () => {
    const token = encodeCursor(SCOPE, CONTEXT);
    expect(isCursorToken(token)).toBe(true);
    expect(decodeCursor(SCOPE, token)).toEqual(CONTEXT);
  });

  it('同一上下文重复编码得到相同游标（客户端据此判断游标不再前进）', () => {
    expect(encodeCursor(SCOPE, CONTEXT)).toBe(encodeCursor(SCOPE, CONTEXT));
  });

  it('跨选择（换频道/换片库筛选）的游标不被接受', () => {
    const token = encodeCursor(SCOPE, CONTEXT);
    expect(decodeCursor(OTHER, token)).toBeUndefined();
  });

  it('旧版 64 位十六进制游标与垃圾串一律判为非法', () => {
    expect(isCursorToken('a'.repeat(64))).toBe(false);
    expect(isCursorToken('not-a-cursor')).toBe(false);
    expect(isCursorToken('')).toBe(false);
    // 前缀对但载荷被截断
    const token = encodeCursor(SCOPE, CONTEXT);
    expect(decodeCursor(SCOPE, token.slice(0, token.length - 6))).toBeUndefined();
  });

  it('超长游标直接拒绝，避免把巨型查询串送进解压', () => {
    // 高重复度内容压缩比很高，长度仍在限内
    expect(isCursorToken(encodeCursor(SCOPE, { blob: 'x'.repeat(20000) }))).toBe(true);
    expect(isCursorToken('0'.repeat(16) + '.' + 'A'.repeat(9000))).toBe(false);
  });

  it('解压后超过体积上限的载荷被拒绝（防解压炸弹）', () => {
    const token = encodeCursor(SCOPE, { blob: 'x'.repeat(200 * 1024) });
    // 压缩后仍远小于 8KB，能通过格式校验，只能靠解压上限挡下
    expect(isCursorToken(token)).toBe(true);
    expect(decodeCursor(SCOPE, token)).toBeUndefined();
  });
});
