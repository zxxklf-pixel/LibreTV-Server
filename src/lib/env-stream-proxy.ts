/**
 * 部署者通过 `STREAM_PROXY` 环境变量控制「视频流是否允许经服务器中转」。
 *
 * 背景：点播与直播播放器都是**直连优先**，直连出现 CORS/防盗链/分片被拒时，
 * 会回退到同源的 `/api/proxy`、`/api/live/stream` 重试一次。回退生效期间，
 * 视频流量全程经过本服务——对按流量计费或带宽有限的部署是致命的。
 *
 * 取值：
 * - 未配置 / `auto`（默认）：保留既有回退行为，兼容其他部署；
 * - `off`（亦接受 `0`/`false`/`no`/`disabled`）：禁止视频流走代理。
 *   播放器直连失败时直接换源或报错，服务端代理入口也会拒绝视频流请求。
 *
 * 作用范围仅限**播放链路**。封面图代理（`imageProxyMode=proxy`）与用户主动
 * 「经服务器中转下载」不受影响——前者流量极小，后者是用户显式操作。
 */

/** 视为「关闭」的取值（大小写与首尾空白已归一化） */
const DISABLED_VALUES = new Set(['off', '0', 'false', 'no', 'disabled']);

/** 当前部署是否允许视频流经服务器代理；默认允许（与历史行为一致）。 */
export function isStreamProxyEnabled(): boolean {
  const raw = (process.env.STREAM_PROXY ?? '').trim().toLowerCase();
  if (!raw) return true;
  return !DISABLED_VALUES.has(raw);
}
