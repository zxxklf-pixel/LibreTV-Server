import { afterEach, describe, expect, it } from 'vitest';
import { isStreamProxyEnabled } from './env-stream-proxy';

const KEY = 'STREAM_PROXY';
const original = process.env[KEY];

afterEach(() => {
  if (original === undefined) delete process.env[KEY];
  else process.env[KEY] = original;
});

describe('isStreamProxyEnabled', () => {
  it('未配置时默认允许代理（保持历史行为）', () => {
    delete process.env[KEY];
    expect(isStreamProxyEnabled()).toBe(true);
  });

  it('空值与纯空白视为未配置', () => {
    for (const v of ['', '   ']) {
      process.env[KEY] = v;
      expect(isStreamProxyEnabled()).toBe(true);
    }
  });

  it('显式 auto 允许代理', () => {
    process.env[KEY] = 'auto';
    expect(isStreamProxyEnabled()).toBe(true);
  });

  it('关闭取值一律判定为禁止（大小写与空白不敏感）', () => {
    for (const v of ['off', 'OFF', ' off ', '0', 'false', 'FALSE', 'no', 'disabled']) {
      process.env[KEY] = v;
      expect(isStreamProxyEnabled()).toBe(false);
    }
  });

  it('无法识别的取值按默认允许处理，不误伤播放', () => {
    for (const v of ['on', 'yes', 'whatever']) {
      process.env[KEY] = v;
      expect(isStreamProxyEnabled()).toBe(true);
    }
  });
});
