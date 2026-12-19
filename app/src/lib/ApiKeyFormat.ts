/**
 * The shape of a Man vs Myopia API key, kept free of Firebase imports so it can be tested and
 * mirrored by `scripts/read-acuity-history.sh`.
 *
 * A key is a Firebase Auth email/password account of its own (the "key principal"). The owner
 * grants that account a scope by writing `users/{ownerUid}/apiKeys/{principalUid}`, and
 * `firestore.rules` enforces the scope. So Firebase Auth holds the only copy of the secret, hashed;
 * the grant document holds no secret; and deleting the grant revokes the key at once.
 *
 * Wire format: `mvm1.<ownerUid>.<keyId>.<secret>`. The owner uid is in the key so a reader needs
 * one value to find the data; it is an identifier, not a credential.
 */

export const API_KEY_PREFIX = 'mvm1';
export const API_KEY_PRINCIPAL_EMAIL_DOMAIN = 'api-keys.man-vs-myopia.invalid';

export type ApiKeyScope = 'read';

/** 8 bytes of randomness, enough to keep principal emails from colliding. */
const KEY_ID_BYTE_COUNT = 8;
/** 32 bytes (256 bits) of randomness: the secret is the key principal's password. */
const SECRET_BYTE_COUNT = 32;

const OWNER_UID_PATTERN = /^[A-Za-z0-9]+$/;
const KEY_ID_PATTERN = new RegExp(`^[0-9a-f]{${KEY_ID_BYTE_COUNT * 2}}$`);
const SECRET_PATTERN = new RegExp(`^[0-9a-f]{${SECRET_BYTE_COUNT * 2}}$`);

export interface ApiKeyParts {
  ownerUid: string;
  keyId: string;
  secret: string;
}

const randomHex = (byteCount: number): string =>
  Array.from(crypto.getRandomValues(new Uint8Array(byteCount)), byte =>
    byte.toString(16).padStart(2, '0')
  ).join('');

export const generateKeyId = (): string => randomHex(KEY_ID_BYTE_COUNT);

export const generateSecret = (): string => randomHex(SECRET_BYTE_COUNT);

export const principalEmailForKeyId = (keyId: string): string =>
  `key-${keyId}@${API_KEY_PRINCIPAL_EMAIL_DOMAIN}`;

export const formatApiKey = ({ ownerUid, keyId, secret }: ApiKeyParts): string => {
  if (!OWNER_UID_PATTERN.test(ownerUid)) {
    throw new Error('Owner uid has characters an API key cannot carry');
  }
  if (!KEY_ID_PATTERN.test(keyId) || !SECRET_PATTERN.test(secret)) {
    throw new Error('Key id or secret is not in the generated form');
  }
  return [API_KEY_PREFIX, ownerUid, keyId, secret].join('.');
};

/** Returns null for anything not in the wire format, so a caller never echoes a bad value back. */
export const parseApiKey = (apiKey: string): ApiKeyParts | null => {
  const parts = apiKey.trim().split('.');
  if (parts.length !== 4) {
    return null;
  }
  const [prefix, ownerUid, keyId, secret] = parts;
  if (
    prefix !== API_KEY_PREFIX ||
    !OWNER_UID_PATTERN.test(ownerUid) ||
    !KEY_ID_PATTERN.test(keyId) ||
    !SECRET_PATTERN.test(secret)
  ) {
    return null;
  }
  return { ownerUid, keyId, secret };
};
