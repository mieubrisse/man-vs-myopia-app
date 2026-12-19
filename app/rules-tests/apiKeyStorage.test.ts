/**
 * Drives the API Keys page's own code, ApiKeyStorage, against the emulators: create a key, read
 * with it through scripts/read-acuity-history.sh, list it, revoke it.
 *
 * src/firebase.ts is replaced by emulator-wired instances. The real module must never load here:
 * under Vitest NODE_ENV is 'test', so it would skip its emulator hookup and reach production.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createUserWithEmailAndPassword } from 'firebase/auth';
import { doc, setDoc } from 'firebase/firestore';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { auth, db } from '../src/firebase.ts';
import { ApiKeyStorage } from '../src/lib/ApiKeyStorage.ts';
import { parseApiKey } from '../src/lib/ApiKeyFormat.ts';
import { PROJECT_ID, runReader, sampleUserData } from './emulatorHelpers';

vi.mock('../src/firebase.ts', async () => {
  const { initializeApp } = await import('firebase/app');
  const { connectAuthEmulator, inMemoryPersistence, initializeAuth } = await import(
    'firebase/auth'
  );
  const { connectFirestoreEmulator, getFirestore } = await import('firebase/firestore');
  const helpers = await import('./emulatorHelpers');
  const app = initializeApp({ projectId: helpers.PROJECT_ID, apiKey: 'emulator' }, 'under-test');
  const auth = initializeAuth(app, { persistence: inMemoryPersistence });
  connectAuthEmulator(auth, helpers.authEmulatorUrl(), { disableWarnings: true });
  const db = getFirestore(app);
  connectFirestoreEmulator(db, ...helpers.firestoreEmulatorHostAndPort());
  return {
    app,
    auth,
    db,
    IS_USING_EMULATORS: true,
    AUTH_EMULATOR_URL: helpers.authEmulatorUrl(),
  };
});

describe('ApiKeyStorage', () => {
  let keyDirpath: string | undefined;

  afterEach(() => {
    if (keyDirpath !== undefined) {
      rmSync(keyDirpath, { recursive: true, force: true });
    }
  });

  it('creates a read-only key that reads, is listed, and stops working once revoked', async () => {
    // Stop before any request if the mock did not take and the real project is wired in.
    expect(auth.app.options.projectId).toBe(PROJECT_ID);
    const ownerCredential = await createUserWithEmailAndPassword(
      auth,
      `owner-${crypto.randomUUID()}@example.com`,
      'owner-password'
    );
    const ownerUid = ownerCredential.user.uid;
    await setDoc(doc(db, 'users', ownerUid, 'data', 'userData'), sampleUserData(ownerUid));

    const apiKey = await ApiKeyStorage.createReadOnlyKey('Claude on the box');
    expect(parseApiKey(apiKey)?.ownerUid).toBe(ownerUid);
    // Minting ran in its own app: the owner is still the one signed in.
    expect(auth.currentUser?.uid).toBe(ownerUid);

    keyDirpath = mkdtempSync(join(tmpdir(), 'mvm-api-key-'));
    const keyFilepath = join(keyDirpath, 'api-key');
    writeFileSync(keyFilepath, `${apiKey}\n`, { mode: 0o600 });

    const readResult = runReader(keyFilepath);
    expect(readResult.stderr).toBe('');
    expect(JSON.parse(readResult.stdout)).toEqual(sampleUserData(ownerUid));

    const listed = await ApiKeyStorage.listKeys();
    expect(listed).toHaveLength(1);
    expect(listed[0]).toMatchObject({ name: 'Claude on the box', scopes: ['read'] });

    await ApiKeyStorage.revokeKey(listed[0].principalUid);
    expect(await ApiKeyStorage.listKeys()).toEqual([]);
    const revokedResult = runReader(keyFilepath);
    expect(revokedResult.status).not.toBe(0);
    expect(revokedResult.stderr).toContain('HTTP 403');
  });
});
