/**
 * Proves, against the Firestore and Auth emulators, what an API key can and cannot do.
 * Run with `make test-rules` (needs Java); `npm test` skips this directory.
 */
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { deleteApp, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  connectAuthEmulator,
  createUserWithEmailAndPassword,
  inMemoryPersistence,
  initializeAuth,
} from 'firebase/auth';
import {
  collection,
  connectFirestoreEmulator,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  formatApiKey,
  generateKeyId,
  generateSecret,
  principalEmailForKeyId,
} from '../src/lib/ApiKeyFormat';

const TESTS_DIRPATH = dirname(fileURLToPath(import.meta.url));
const PROJECT_ID = 'demo-man-vs-myopia';
const OWNER_UID = 'ownerUid';
const OTHER_UID = 'otherUid';
const KEY_UID = 'keyPrincipalUid';
const STRANGER_UID = 'strangerUid';

const USER_DATA = {
  userId: OWNER_UID,
  testResults: [
    {
      leftEye: {
        logMARScore: 0.1,
        correctLetters: 18,
        totalLetters: 20,
        attemptedLetters: 20,
        completedTimestamp: 1765000000000,
        startedTimestamp: 1764999900000,
      },
      rightEye: {
        logMARScore: -0.04,
        correctLetters: 19,
        totalLetters: 20,
        attemptedLetters: 20,
        completedTimestamp: 1765000100000,
        startedTimestamp: 1765000000000,
      },
      viewingConfigurationName: 'Desk',
      distanceCentimeters: 300,
      pixelsPerCm: 37.8,
      notes: 'morning',
    },
  ],
};
const READ_GRANT = { name: 'Claude', scopes: ['read'], keyId: 'abc', createdTimestamp: 1 };

const requireEnv = (name: string): string => {
  const value = process.env[name];
  if (!value) {
    throw new Error(`${name} is unset: run these tests through 'make test-rules'`);
  }
  return value;
};

let testEnv: RulesTestEnvironment;

beforeAll(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: { rules: readFileSync(resolve(TESTS_DIRPATH, '../firestore.rules'), 'utf8') },
  });
});

afterAll(async () => {
  await testEnv.cleanup();
});

beforeEach(async () => {
  await testEnv.clearFirestore();
  await testEnv.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    await setDoc(doc(db, 'users', OWNER_UID, 'data', 'userData'), USER_DATA);
    await setDoc(doc(db, 'users', OWNER_UID, 'data', 'viewingConfigurations'), {
      configurations: [],
      deletedIds: [],
    });
    await setDoc(doc(db, 'users', OWNER_UID, 'apiKeys', KEY_UID), READ_GRANT);
    await setDoc(doc(db, 'users', OTHER_UID, 'data', 'userData'), {
      ...USER_DATA,
      userId: OTHER_UID,
    });
  });
});

const ownerDb = () => testEnv.authenticatedContext(OWNER_UID).firestore();
const keyDb = () => testEnv.authenticatedContext(KEY_UID).firestore();

describe('the owner', () => {
  it('reads and writes their own data', async () => {
    const userDataRef = doc(ownerDb(), 'users', OWNER_UID, 'data', 'userData');
    await assertSucceeds(getDoc(userDataRef));
    await assertSucceeds(setDoc(userDataRef, USER_DATA));
  });

  it('creates, lists and revokes their API key grants', async () => {
    const grantRef = doc(ownerDb(), 'users', OWNER_UID, 'apiKeys', 'anotherKeyUid');
    await assertSucceeds(setDoc(grantRef, READ_GRANT));
    await assertSucceeds(getDocs(collection(ownerDb(), 'users', OWNER_UID, 'apiKeys')));
    await assertSucceeds(deleteDoc(grantRef));
  });

  it('cannot grant themselves a key on another user', async () => {
    await assertFails(setDoc(doc(ownerDb(), 'users', OTHER_UID, 'apiKeys', OWNER_UID), READ_GRANT));
  });
});

describe('a read-scoped API key', () => {
  it("reads the owner's data documents one at a time", async () => {
    await assertSucceeds(getDoc(doc(keyDb(), 'users', OWNER_UID, 'data', 'userData')));
    await assertSucceeds(getDoc(doc(keyDb(), 'users', OWNER_UID, 'data', 'viewingConfigurations')));
  });

  it("cannot list the owner's data collection", async () => {
    await assertFails(getDocs(collection(keyDb(), 'users', OWNER_UID, 'data')));
  });

  it("cannot write, change or delete the owner's data", async () => {
    const userDataRef = doc(keyDb(), 'users', OWNER_UID, 'data', 'userData');
    await assertFails(setDoc(userDataRef, { ...USER_DATA, testResults: [] }));
    await assertFails(updateDoc(userDataRef, { testResults: [] }));
    await assertFails(deleteDoc(userDataRef));
    await assertFails(setDoc(doc(keyDb(), 'users', OWNER_UID, 'data', 'newDoc'), { x: 1 }));
  });

  it('cannot read, list, widen or delete grants', async () => {
    const ownGrantRef = doc(keyDb(), 'users', OWNER_UID, 'apiKeys', KEY_UID);
    await assertFails(getDoc(ownGrantRef));
    await assertFails(getDocs(collection(keyDb(), 'users', OWNER_UID, 'apiKeys')));
    await assertFails(updateDoc(ownGrantRef, { scopes: ['read', 'write'] }));
    await assertFails(deleteDoc(ownGrantRef));
    await assertFails(
      setDoc(doc(keyDb(), 'users', OWNER_UID, 'apiKeys', 'mintedByKey'), READ_GRANT)
    );
  });

  it("cannot read the owner's user document or anything outside data/", async () => {
    await assertFails(getDoc(doc(keyDb(), 'users', OWNER_UID)));
    await assertFails(getDoc(doc(keyDb(), 'users', OWNER_UID, 'other', 'doc')));
  });

  it('cannot read another user, who never granted it', async () => {
    await assertFails(getDoc(doc(keyDb(), 'users', OTHER_UID, 'data', 'userData')));
  });

  it('loses access the moment its grant is deleted', async () => {
    const userDataRef = doc(keyDb(), 'users', OWNER_UID, 'data', 'userData');
    await assertSucceeds(getDoc(userDataRef));
    await assertSucceeds(deleteDoc(doc(ownerDb(), 'users', OWNER_UID, 'apiKeys', KEY_UID)));
    await assertFails(getDoc(userDataRef));
  });

  it('gets nothing from a grant without the read scope', async () => {
    await testEnv.withSecurityRulesDisabled(async context => {
      await setDoc(doc(context.firestore(), 'users', OWNER_UID, 'apiKeys', KEY_UID), {
        ...READ_GRANT,
        scopes: [],
      });
    });
    await assertFails(getDoc(doc(keyDb(), 'users', OWNER_UID, 'data', 'userData')));
  });
});

describe('anyone else', () => {
  it("cannot read the owner's data, signed in or not", async () => {
    const strangerDb = testEnv.authenticatedContext(STRANGER_UID).firestore();
    await assertFails(getDoc(doc(strangerDb, 'users', OWNER_UID, 'data', 'userData')));
    const anonymousDb = testEnv.unauthenticatedContext().firestore();
    await assertFails(getDoc(doc(anonymousDb, 'users', OWNER_UID, 'data', 'userData')));
  });
});

/**
 * The whole route an agent uses: a key minted the way the API Keys page mints one, then read by
 * scripts/read-acuity-history.sh through the Auth and Firestore REST APIs.
 */
describe('scripts/read-acuity-history.sh', () => {
  const READER_SCRIPT_FILEPATH = resolve(TESTS_DIRPATH, '../../scripts/read-acuity-history.sh');
  let ownerApp: FirebaseApp;
  let mintingApp: FirebaseApp;
  let keyDirpath: string;
  let keyFilepath: string;
  let ownerUid: string;
  let principalUid: string;

  const runReader = () =>
    spawnSync('bash', [READER_SCRIPT_FILEPATH], {
      encoding: 'utf8',
      env: {
        ...process.env,
        MVM_API_KEY_FILEPATH: keyFilepath,
        MVM_PROJECT_ID: PROJECT_ID,
        MVM_AUTH_BASE_URL: `http://${requireEnv('FIREBASE_AUTH_EMULATOR_HOST')}/identitytoolkit.googleapis.com`,
        MVM_FIRESTORE_BASE_URL: `http://${requireEnv('FIRESTORE_EMULATOR_HOST')}`,
      },
    });

  const firebaseAppNamed = (name: string) => {
    const firebaseApp = initializeApp({ projectId: PROJECT_ID, apiKey: 'emulator' }, name);
    const firebaseAuth = initializeAuth(firebaseApp, { persistence: inMemoryPersistence });
    connectAuthEmulator(firebaseAuth, `http://${requireEnv('FIREBASE_AUTH_EMULATOR_HOST')}`, {
      disableWarnings: true,
    });
    return { firebaseApp, firebaseAuth };
  };

  beforeEach(async () => {
    const owner = firebaseAppNamed(`owner-${crypto.randomUUID()}`);
    ownerApp = owner.firebaseApp;
    const ownerCredential = await createUserWithEmailAndPassword(
      owner.firebaseAuth,
      `owner-${crypto.randomUUID()}@example.com`,
      'owner-password'
    );
    ownerUid = ownerCredential.user.uid;
    const ownerFirestore = getFirestore(ownerApp);
    const [firestoreHost, firestorePort] = requireEnv('FIRESTORE_EMULATOR_HOST').split(':');
    connectFirestoreEmulator(ownerFirestore, firestoreHost, Number(firestorePort));
    await setDoc(doc(ownerFirestore, 'users', ownerUid, 'data', 'userData'), {
      ...USER_DATA,
      userId: ownerUid,
    });

    // Minted as ApiKeyStorage.createReadOnlyKey does: a principal, then the owner's grant.
    const keyId = generateKeyId();
    const secret = generateSecret();
    const minting = firebaseAppNamed(`minting-${crypto.randomUUID()}`);
    mintingApp = minting.firebaseApp;
    const principalCredential = await createUserWithEmailAndPassword(
      minting.firebaseAuth,
      principalEmailForKeyId(keyId),
      secret
    );
    principalUid = principalCredential.user.uid;
    await setDoc(doc(ownerFirestore, 'users', ownerUid, 'apiKeys', principalUid), {
      ...READ_GRANT,
      keyId,
    });

    keyDirpath = mkdtempSync(join(tmpdir(), 'mvm-api-key-'));
    keyFilepath = join(keyDirpath, 'api-key');
    writeFileSync(keyFilepath, `${formatApiKey({ ownerUid, keyId, secret })}\n`, { mode: 0o600 });
  });

  afterEach(async () => {
    rmSync(keyDirpath, { recursive: true, force: true });
    await deleteApp(ownerApp);
    await deleteApp(mintingApp);
  });

  it('prints the acuity history as plain JSON', () => {
    const result = runReader();
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual({ ...USER_DATA, userId: ownerUid });
  });

  it('fails with a 403, printing no key material, once the grant is revoked', async () => {
    const ownerFirestore = getFirestore(ownerApp);
    await deleteDoc(doc(ownerFirestore, 'users', ownerUid, 'apiKeys', principalUid));
    const result = runReader();
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('HTTP 403');
    expect(result.stdout).toBe('');
    const apiKey = readFileSync(keyFilepath, 'utf8').trim();
    expect(result.stderr).not.toContain(apiKey.split('.')[3]);
  });

  it('fails without echoing the key when the secret is wrong', () => {
    const apiKey = readFileSync(keyFilepath, 'utf8').trim();
    const wrongSecret = generateSecret();
    writeFileSync(keyFilepath, apiKey.replace(/[0-9a-f]{64}$/, wrongSecret), { mode: 0o600 });
    const result = runReader();
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('Signing in with the API key failed');
    expect(result.stderr).not.toContain(wrongSecret);
  });

  it('refuses a file that does not hold a key, without echoing it', () => {
    writeFileSync(keyFilepath, 'not-a-key-but-secret-looking-text', { mode: 0o600 });
    const result = runReader();
    expect(result.status).not.toBe(0);
    expect(result.stderr).not.toContain('secret-looking');
  });

  it('refuses a key file that others can read', () => {
    chmodSync(keyFilepath, 0o644);
    const result = runReader();
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('chmod 600');
    expect(result.stdout).toBe('');
  });
});
