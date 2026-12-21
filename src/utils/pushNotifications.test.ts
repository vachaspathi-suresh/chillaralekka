import { describe, expect, it } from 'vitest';
import { parsePushDeepLink, urlBase64ToUint8Array } from './pushNotifications';

describe('urlBase64ToUint8Array', () => {
  it('decodes base64url strings accurately into Uint8Array', () => {
    // "hello" in base64url without padding is "aGVsbG8"
    const bytes = urlBase64ToUint8Array('aGVsbG8');
    expect(Array.from(bytes)).toEqual([104, 101, 108, 108, 111]);
  });
});

describe('parsePushDeepLink', () => {
  it('parses valid group and tab query params', () => {
    expect(parsePushDeepLink('?group=abc-123&tab=settlements')).toEqual({
      groupId: 'abc-123',
      tab: 'settlements',
    });
  });

  it('rejects invalid tab values and handles missing params', () => {
    expect(parsePushDeepLink('?group=abc-123&tab=unknown')).toEqual({
      groupId: 'abc-123',
      tab: null,
    });
    expect(parsePushDeepLink('')).toEqual({
      groupId: null,
      tab: null,
    });
  });
});
