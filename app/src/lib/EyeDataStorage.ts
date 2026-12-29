import { doc, DocumentReference, getDoc, runTransaction } from 'firebase/firestore';
import { auth, db } from '../firebase.ts';
import { assertNotNull } from './utils.ts';
import { z } from 'zod';

export type Eye = 'left' | 'right';

export const EyeTestResultSchema = z.object({
  logMARScore: z.number(),
  correctLetters: z.number(),
  totalLetters: z.number(),
  attemptedLetters: z.number(),
  completedTimestamp: z.number(),
  startedTimestamp: z.number(),
  // Absent from tests taken before the engine estimated the slope (2026-12)
  intervalLowerBound: z.number().optional(), // The 95% confidence interval around logMARScore
  intervalUpperBound: z.number().optional(),
  slopePerLogMAR: z.number().optional(), // The engine's estimate of the psychometric slope
  // Every answer, in order. The eye's next test starts from the slope these show (SlopeHistory.ts)
  letterAnswers: z.array(z.object({ logMAR: z.number(), isCorrect: z.boolean() })).optional(),
});

export const VisionTestSchema = z.object({
  leftEye: EyeTestResultSchema,
  rightEye: EyeTestResultSchema,
  viewingConfigurationName: z.string(),
  distanceCentimeters: z.number(),
  pixelsPerCm: z.number(),
  luxDeviceId: z.string().optional(),
  luxMeasurement: z.number().optional(),
  notes: z.string().optional(),
});

export const LuxDeviceSchema = z.object({
  id: z.string(),
  deviceName: z.string(),
});

export const UserDataSchema = z.object({
  userId: z.string(),
  testResults: z.array(VisionTestSchema),
  luxDevices: z.array(LuxDeviceSchema).optional(),
});

export type LuxDevice = z.infer<typeof LuxDeviceSchema>;
export type EyeTestResult = z.infer<typeof EyeTestResultSchema>;
/** What the test itself measures, before the workflow adds when it was taken */
export type EyeTestMeasurement = Omit<EyeTestResult, 'startedTimestamp' | 'completedTimestamp'>;
export type VisionTest = z.infer<typeof VisionTestSchema>;
export type UserData = z.infer<typeof UserDataSchema>;

/** Whether two records are of one sitting: no two tests of an eye start in the same millisecond */
const isSameTest = (a: VisionTest, b: VisionTest): boolean =>
  a.leftEye.startedTimestamp === b.leftEye.startedTimestamp &&
  a.rightEye.startedTimestamp === b.rightEye.startedTimestamp;

const sortMostRecentFirst = (tests: VisionTest[]): VisionTest[] =>
  tests.sort(
    (a, b) =>
      Math.max(b.leftEye.completedTimestamp, b.rightEye.completedTimestamp) -
      Math.max(a.leftEye.completedTimestamp, a.rightEye.completedTimestamp)
  );

/**
 * Utility class for managing vision test data in firebase storage.
 *
 * Every write here replaces the user's whole document, so every write is a transaction. Offline,
 * `setDoc` would wait in memory instead of failing, then land later and erase whatever a transaction
 * had saved in between. A transaction needs the server, so offline it rejects after a few attempts.
 */
export class EyeDataStorage {
  private static async getUserUID(): Promise<string> {
    const userId = auth.currentUser?.uid;
    assertNotNull(userId, 'User ID is null');
    return userId;
  }

  private static async getUserDataDocRef(userId: string): Promise<DocumentReference<UserData>> {
    return doc(db, 'users', userId, 'data', 'userData') as DocumentReference<UserData>;
  }

  private static async storeUserData(userData: UserData): Promise<void> {
    const userDataDocRef = await this.getUserDataDocRef(userData.userId);
    sortMostRecentFirst(userData.testResults);
    await runTransaction(db, async transaction => {
      transaction.set(userDataDocRef, userData);
    });
  }

  /**
   * Changes the current user's document from what the server holds at that moment, creating it if
   * missing. An `update` that returns what it was given writes nothing.
   */
  private static async updateCurrentUserData(
    update: (current: UserData) => UserData
  ): Promise<UserData> {
    const userId = await this.getUserUID();
    const userDataDocRef = await this.getUserDataDocRef(userId);
    return runTransaction(db, async transaction => {
      const userDataDoc = await transaction.get(userDataDocRef);
      const current: UserData = userDataDoc.exists()
        ? UserDataSchema.parse(userDataDoc.data())
        : { userId, testResults: [] };
      const next = update(current);
      if (next !== current || !userDataDoc.exists()) transaction.set(userDataDocRef, next);
      return next;
    });
  }

  public static async getCurrentUserData(): Promise<UserData> {
    const userId = await this.getUserUID();
    const userDataDocRef = await this.getUserDataDocRef(userId);
    const userDataDoc = await getDoc(userDataDocRef);
    if (userDataDoc.exists()) {
      return UserDataSchema.parse(userDataDoc.data());
    } else {
      return this.updateCurrentUserData(current => current);
    }
  }

  /**
   * Get user data for any user by their ID (admin function)
   */
  public static async getUserDataById(userId: string): Promise<UserData | null> {
    try {
      const userDataDocRef = await this.getUserDataDocRef(userId);
      const userDataDoc = await getDoc(userDataDocRef);
      if (userDataDoc.exists()) {
        return UserDataSchema.parse(userDataDoc.data());
      }
      return null;
    } catch (error) {
      console.error('Error fetching user data:', error);
      return null;
    }
  }

  /**
   * Update user data for any user by their ID (admin function)
   */
  public static async updateUserDataById(userData: UserData): Promise<void> {
    const validatedUserData = UserDataSchema.parse(userData);
    await this.storeUserData(validatedUserData);
  }

  /**
   * Get all vision tests from storage, sorted by most recent first
   */
  static async getAllTests(): Promise<VisionTest[]> {
    const userData = await this.getCurrentUserData();
    return sortMostRecentFirst(userData.testResults);
  }

  static async getAllLuxDevices(): Promise<LuxDevice[]> {
    try {
      const userData = await this.getCurrentUserData();
      return userData.luxDevices || [];
    } catch (error) {
      console.error('Error reading lux device data from firebase:', error);
      return [];
    }
  }

  static async saveLuxDevice(luxDevice: LuxDevice): Promise<void> {
    await this.updateCurrentUserData(current => {
      const luxDevices = current.luxDevices ?? [];
      const isKnown = luxDevices.some(device => device.id === luxDevice.id);
      return {
        ...current,
        luxDevices: isKnown
          ? luxDevices.map(device => (device.id === luxDevice.id ? luxDevice : device))
          : [...luxDevices, luxDevice],
      };
    });
  }

  static async deleteLuxDevice(luxDeviceId: string): Promise<void> {
    await this.updateCurrentUserData(current =>
      current.luxDevices
        ? {
            ...current,
            luxDevices: current.luxDevices.filter(device => device.id !== luxDeviceId),
          }
        : current
    );
  }

  /**
   * Get all data for a specific eye from all tests, sorted by most recent first
   */
  static async getEyeData(eye: Eye): Promise<EyeTestResult[]> {
    const allTests = await this.getAllTests();
    return allTests.map(test => test[eye === 'left' ? 'leftEye' : 'rightEye']);
  }

  /**
   * Save a complete vision test (both eyes). Resolves only once the server has it, and rejects
   * otherwise; calling it again with the same test never stores that test twice.
   */
  static async saveTest(test: VisionTest): Promise<void> {
    await this.updateCurrentUserData(current =>
      // An earlier attempt can have been stored with only its reply lost
      current.testResults.some(saved => isSameTest(saved, test))
        ? current
        : { ...current, testResults: sortMostRecentFirst([...current.testResults, test]) }
    );
  }

  /**
   * Clear all test data
   */
  static async clearAllData(): Promise<void> {
    const userId = await this.getUserUID();
    const emptyUserData: UserData = {
      userId,
      testResults: [],
    };
    await this.storeUserData(emptyUserData);
    console.log('Cleared all test data');
  }
}
