import { describe, expect, it } from 'vitest';
import {
  API_KEY_PRINCIPAL_EMAIL_DOMAIN,
  formatApiKey,
  generateKeyId,
  generateSecret,
  parseApiKey,
  principalEmailForKeyId,
} from './ApiKeyFormat';

const OWNER_UID = 'AbCdEf0123456789xyzXYZ01';

describe('ApiKeyFormat', () => {
  it('round-trips a generated key', () => {
    const parts = { ownerUid: OWNER_UID, keyId: generateKeyId(), secret: generateSecret() };
    expect(parseApiKey(formatApiKey(parts))).toEqual(parts);
  });

  it('generates 256-bit secrets that differ each time', () => {
    const first = generateSecret();
    expect(first).toMatch(/^[0-9a-f]{64}$/);
    expect(generateSecret()).not.toEqual(first);
  });

  it('ignores surrounding whitespace, as a key read from a file has', () => {
    const parts = { ownerUid: OWNER_UID, keyId: generateKeyId(), secret: generateSecret() };
    expect(parseApiKey(`${formatApiKey(parts)}\n`)).toEqual(parts);
  });

  it.each([
    ['empty', ''],
    ['wrong prefix', `mvm2.${OWNER_UID}.${'a'.repeat(16)}.${'b'.repeat(64)}`],
    ['too few parts', `mvm1.${OWNER_UID}.${'a'.repeat(16)}`],
    ['too many parts', `mvm1.${OWNER_UID}.${'a'.repeat(16)}.${'b'.repeat(64)}.x`],
    ['short secret', `mvm1.${OWNER_UID}.${'a'.repeat(16)}.${'b'.repeat(63)}`],
    ['uppercase secret', `mvm1.${OWNER_UID}.${'a'.repeat(16)}.${'B'.repeat(64)}`],
    ['uid with a slash', `mvm1.abc/def.${'a'.repeat(16)}.${'b'.repeat(64)}`],
  ])('rejects a malformed key (%s)', (_label, apiKey) => {
    expect(parseApiKey(apiKey)).toBeNull();
  });

  it('refuses to format an owner uid the wire format cannot carry', () => {
    expect(() =>
      formatApiKey({ ownerUid: 'a.b', keyId: generateKeyId(), secret: generateSecret() })
    ).toThrow();
  });

  it('puts key principals on a reserved domain no mail reaches', () => {
    expect(principalEmailForKeyId('0123456789abcdef')).toBe(
      `key-0123456789abcdef@${API_KEY_PRINCIPAL_EMAIL_DOMAIN}`
    );
    expect(API_KEY_PRINCIPAL_EMAIL_DOMAIN.endsWith('.invalid')).toBe(true);
  });
});
