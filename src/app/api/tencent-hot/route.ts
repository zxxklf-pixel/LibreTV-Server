import { NextResponse } from 'next/server';
import { guardRequest, jsonError } from '@/lib/api-guard';
import { fetchTencentHot, isCursorToken, readSelection, TencentQueryError } from '@/lib/tencent-hot';

export const runtime = 'nodejs';

export async function GET(req: Request) {
  const guarded = guardRequest(req);
  if (guarded) return guarded;
  const params = new URL(req.url).searchParams;
  try {
    const selection = readSelection(params);
    const cursor = params.get('cursor') ?? '';
    // 游标自包含（scope 标签 + 压缩后的 page_context）。旧版 64 位十六进制游标只存在于
    // 服务端内存里，升级后必然无法解析，按 410 让前端重建列表而不是报「无效参数」。
    if (cursor && !isCursorToken(cursor)) {
      return /^[\da-f]{64}$/.test(cursor) ? jsonError('列表已过期，请重新加载', 410) : jsonError('无效的分页游标', 400);
    }
    const page = await fetchTencentHot(selection, cursor, params.get('refresh') === '1');
    return NextResponse.json(page, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (err) {
    if (err instanceof TencentQueryError) return jsonError(err.message, err.status);
    return jsonError(err instanceof Error ? err.message : '腾讯推荐加载失败', 502);
  }
}
