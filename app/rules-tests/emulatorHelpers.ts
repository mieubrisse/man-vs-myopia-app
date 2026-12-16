import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const PROJECT_ID = 'demo-man-vs-myopia';

const READER_SCRIPT_FILEPATH = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../scripts/read-acuity-history.sh'
);

/** One test's worth of a user's acuity history, shaped as EyeDataStorage writes it. */
export const sampleUserData = (userId: string) => ({
  userId,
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
});

export const requireEnv = (name: string): string => {
  const value = process.env[name];
  if (!value) {
    throw new Error(`${name} is unset: run these tests through 'make test-rules'`);
  }
  return value;
};

export const authEmulatorUrl = (): string => `http://${requireEnv('FIREBASE_AUTH_EMULATOR_HOST')}`;

export const firestoreEmulatorHostAndPort = (): [string, number] => {
  const [host, port] = requireEnv('FIRESTORE_EMULATOR_HOST').split(':');
  return [host, Number(port)];
};

/** Runs scripts/read-acuity-history.sh against the emulators with the key in `keyFilepath`. */
export const runReader = (keyFilepath: string) =>
  spawnSync('bash', [READER_SCRIPT_FILEPATH], {
    encoding: 'utf8',
    env: {
      ...process.env,
      MVM_API_KEY_FILEPATH: keyFilepath,
      MVM_PROJECT_ID: PROJECT_ID,
      MVM_AUTH_BASE_URL: `${authEmulatorUrl()}/identitytoolkit.googleapis.com`,
      MVM_FIRESTORE_BASE_URL: `http://${requireEnv('FIRESTORE_EMULATOR_HOST')}`,
    },
  });
