import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EyeDataStorage, EyeTestResultSchema, type VisionTest } from './EyeDataStorage';

// Stands in for the server's copy of the user's document
const server = vi.hoisted(() => ({ data: undefined as unknown, isDown: false }));

vi.mock('../firebase.ts', () => ({ auth: { currentUser: { uid: 'test-user' } }, db: {} }));
// No `setDoc`, so a storage method that calls it fails here: offline it queues a stale copy of the
// whole document, which lands later over newer data.
vi.mock('firebase/firestore', () => ({
  doc: () => ({}),
  getDoc: async () => {
    if (server.isDown) throw new Error('unavailable');
    return { exists: () => server.data !== undefined, data: () => server.data };
  },
  runTransaction: async (_db: unknown, update: (transaction: unknown) => Promise<unknown>) => {
    if (server.isDown) throw new Error('unavailable');
    return update({
      get: async () => ({ exists: () => server.data !== undefined, data: () => server.data }),
      set: (_ref: unknown, data: unknown) => {
        server.data = data;
      },
    });
  },
}));

const OLDEST_FORM = {
  logMARScore: -0.29,
  correctLetters: 13,
  totalLetters: 21,
  attemptedLetters: 21,
  startedTimestamp: 1754855530387,
  completedTimestamp: 1754855642183,
};

describe('EyeTestResultSchema', () => {
  it('still loads results saved before intervals, slopes and answers were', () => {
    expect(EyeTestResultSchema.parse(OLDEST_FORM)).toEqual(OLDEST_FORM);
  });

  it('keeps every answer of a new result', () => {
    const result = {
      ...OLDEST_FORM,
      intervalLowerBound: -0.35,
      intervalUpperBound: -0.2,
      slopePerLogMAR: 21,
      letterAnswers: [
        { logMAR: -0.29, isCorrect: true },
        { logMAR: -0.29, isCorrect: false },
      ],
    };
    expect(EyeTestResultSchema.parse(result)).toEqual(result);
  });
});

const testStartedAt = (startedTimestamp: number): VisionTest => {
  const eye = { ...OLDEST_FORM, startedTimestamp, completedTimestamp: startedTimestamp + 1000 };
  return {
    leftEye: eye,
    rightEye: eye,
    viewingConfigurationName: 'Desk',
    distanceCentimeters: 300,
    pixelsPerCm: 40,
  };
};

describe('EyeDataStorage', () => {
  const EARLIER = testStartedAt(1_000_000);
  const LATER = testStartedAt(2_000_000);
  const LUX_DEVICES = [{ id: 'lux', deviceName: 'Meter' }];

  beforeEach(() => {
    server.data = undefined;
    server.isDown = false;
  });

  it("saves a new user's first test", async () => {
    await EyeDataStorage.saveTest(EARLIER);
    expect(server.data).toEqual({ userId: 'test-user', testResults: [EARLIER] });
  });

  it('adds a test, most recent first, and keeps the rest of the document', async () => {
    server.data = { userId: 'test-user', testResults: [EARLIER], luxDevices: LUX_DEVICES };
    await EyeDataStorage.saveTest(LATER);
    expect(server.data).toEqual({
      userId: 'test-user',
      testResults: [LATER, EARLIER],
      luxDevices: LUX_DEVICES,
    });
  });

  it('stores a test once when it is saved again', async () => {
    await EyeDataStorage.saveTest(EARLIER);
    await EyeDataStorage.saveTest(EARLIER);
    expect(server.data).toEqual({ userId: 'test-user', testResults: [EARLIER] });
  });

  it('tells its caller when the server cannot be reached', async () => {
    server.isDown = true;
    await expect(EyeDataStorage.saveTest(EARLIER)).rejects.toThrow('unavailable');
    await expect(EyeDataStorage.getAllTests()).rejects.toThrow('unavailable');
    await expect(EyeDataStorage.clearAllData()).rejects.toThrow('unavailable');
    await expect(EyeDataStorage.saveLuxDevice(LUX_DEVICES[0])).rejects.toThrow('unavailable');
  });

  it("creates a new user's document on first read", async () => {
    const empty = { userId: 'test-user', testResults: [] };
    expect(await EyeDataStorage.getCurrentUserData()).toEqual(empty);
    expect(server.data).toEqual(empty);
  });

  it('adds, renames and deletes a lux device without touching the tests', async () => {
    const withLuxDevices = (luxDevices: { id: string; deviceName: string }[]) => ({
      userId: 'test-user',
      testResults: [EARLIER],
      luxDevices,
    });
    const phone = { id: 'phone', deviceName: 'Phone' };
    server.data = withLuxDevices(LUX_DEVICES);

    await EyeDataStorage.saveLuxDevice(phone);
    expect(server.data).toEqual(withLuxDevices([...LUX_DEVICES, phone]));
    await EyeDataStorage.saveLuxDevice({ id: 'lux', deviceName: 'New name' });
    expect(server.data).toEqual(withLuxDevices([{ id: 'lux', deviceName: 'New name' }, phone]));
    await EyeDataStorage.deleteLuxDevice('lux');
    expect(server.data).toEqual(withLuxDevices([phone]));
  });

  it('clears every test', async () => {
    server.data = { userId: 'test-user', testResults: [EARLIER] };
    await EyeDataStorage.clearAllData();
    expect(server.data).toEqual({ userId: 'test-user', testResults: [] });
  });
});
