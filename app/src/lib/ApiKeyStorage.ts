import { deleteApp, initializeApp } from 'firebase/app';
import {
  connectAuthEmulator,
  createUserWithEmailAndPassword,
  inMemoryPersistence,
  initializeAuth,
  signOut,
} from 'firebase/auth';
import { collection, deleteDoc, doc, getDocs, setDoc } from 'firebase/firestore';
import { z } from 'zod';
import { app, auth, AUTH_EMULATOR_URL, db, IS_USING_EMULATORS } from '../firebase.ts';
import {
  formatApiKey,
  generateKeyId,
  generateSecret,
  principalEmailForKeyId,
  type ApiKeyScope,
} from './ApiKeyFormat.ts';
import { assertNotNull } from './utils.ts';

/**
 * A grant: `users/{ownerUid}/apiKeys/{principalUid}`. `firestore.rules` reads it on every request
 * a key makes, so deleting it revokes the key. It never holds the secret.
 */
export const ApiKeyGrantSchema = z.object({
  name: z.string(),
  scopes: z.array(z.literal('read')),
  keyId: z.string(),
  createdTimestamp: z.number(),
});

export type ApiKeyGrant = z.infer<typeof ApiKeyGrantSchema>;

export interface ApiKeyListing extends ApiKeyGrant {
  principalUid: string;
}

const READ_ONLY_SCOPES: ApiKeyScope[] = ['read'];

const getOwnerUid = (): string => {
  const ownerUid = auth.currentUser?.uid;
  assertNotNull(ownerUid, 'User ID is null');
  return ownerUid;
};

const apiKeysCollection = (ownerUid: string) => collection(db, 'users', ownerUid, 'apiKeys');

/**
 * Creates the key principal in a throwaway Firebase app with in-memory persistence, so the owner's
 * own session is untouched and the principal's session is never written to browser storage.
 */
const createKeyPrincipal = async (email: string, secret: string): Promise<string> => {
  const mintingApp = initializeApp(app.options, `api-key-minting-${crypto.randomUUID()}`);
  try {
    const mintingAuth = initializeAuth(mintingApp, { persistence: inMemoryPersistence });
    if (IS_USING_EMULATORS) {
      connectAuthEmulator(mintingAuth, AUTH_EMULATOR_URL, { disableWarnings: true });
    }
    const credential = await createUserWithEmailAndPassword(mintingAuth, email, secret);
    await signOut(mintingAuth);
    return credential.user.uid;
  } finally {
    await deleteApp(mintingApp);
  }
};

export class ApiKeyStorage {
  /**
   * Creates a read-only key and returns its value. The value is shown to the user once and never
   * stored by the app: callers must not log it.
   */
  static async createReadOnlyKey(name: string): Promise<string> {
    const ownerUid = getOwnerUid();
    const keyId = generateKeyId();
    const secret = generateSecret();
    // Format first: a uid the key cannot carry must fail before a principal and grant exist.
    const apiKey = formatApiKey({ ownerUid, keyId, secret });
    const principalUid = await createKeyPrincipal(principalEmailForKeyId(keyId), secret);
    const grant: ApiKeyGrant = {
      name,
      scopes: READ_ONLY_SCOPES,
      keyId,
      createdTimestamp: Date.now(),
    };
    await setDoc(doc(apiKeysCollection(ownerUid), principalUid), grant);
    return apiKey;
  }

  static async listKeys(): Promise<ApiKeyListing[]> {
    const snapshot = await getDocs(apiKeysCollection(getOwnerUid()));
    // A grant that does not parse is still listed, so it can be seen and revoked.
    return snapshot.docs
      .map(grantDoc => {
        const result = ApiKeyGrantSchema.safeParse(grantDoc.data());
        const grant: ApiKeyGrant = result.success
          ? result.data
          : { name: '(unrecognised grant)', scopes: [], keyId: '', createdTimestamp: 0 };
        return { ...grant, principalUid: grantDoc.id };
      })
      .sort((a, b) => b.createdTimestamp - a.createdTimestamp);
  }

  /** Revokes at once: the rules stop honouring the key as soon as its grant is gone. */
  static async revokeKey(principalUid: string): Promise<void> {
    await deleteDoc(doc(apiKeysCollection(getOwnerUid()), principalUid));
  }
}
