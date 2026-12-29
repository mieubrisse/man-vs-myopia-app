import { expect, test, type Locator, type Page } from '@playwright/test';
import { MAXIMUM_LETTERS_PER_EYE } from '../src/lib/AssessmentStopping.ts';
import { installSpeechStub } from './speechStub.ts';

// The simulated user reads every letter at or above this size and none below it. The eyes differ
// so that a result saved under the wrong eye fails the test.
const LEFT_EYE_ACUITY_LOGMAR = 0.1;
const RIGHT_EYE_ACUITY_LOGMAR = 0.5;
const ACUITY_TOLERANCE_LOGMAR = 0.1;

const LETTER_HEIGHT_CM = '15'; // Of the 600px calibration letter, so 40 px/cm
const PIXELS_PER_CM = 40;
const VIEWING_DISTANCE_CM = 300;
const VIEWING_CONFIGURATION_NAME = 'E2E desk';
const NOTES = 'Taken by the end-to-end suite';

const FIRESTORE_COMMIT_URL = /\/documents:commit/;
// Firestore makes five attempts, further apart each time, before it reports a failure.
const FAILED_SAVE_TIMEOUT_MS = 45_000;

// Where each compass direction lies on the screen, in degrees clockwise from the right-hand side.
// The app has a table of its own, which is left out here on purpose: sharing it would hide its faults.
const SCREEN_ANGLES: Record<string, number> = {
  EAST: 0,
  SOUTHEAST: 45,
  SOUTH: 90,
  SOUTHWEST: 135,
  WEST: 180,
  NORTHWEST: 225,
  NORTH: 270,
  NORTHEAST: 315,
};
const DIRECTIONS = Object.keys(SCREEN_ANGLES);

/** The direction the current letter's gap points and its height, both measured from the drawn shape. */
const measureCurrentLetter = async (page: Page) => {
  const { heightPx, gaps } = await page
    .locator('.letter.current svg path')
    .evaluate((path: SVGPathElement, screenAngles) => {
      const toScreen = path.getScreenCTM()!;
      // The box before rotation, since a box around a letter turned by 45 degrees is taller than it.
      const box = path.getBBox();
      const heightPx = box.height * Math.hypot(toScreen.c, toScreen.d);

      // The ring's stroke is a fifth of the letter's height, so its middle lies at two fifths.
      const isInk = (degrees: number) => {
        const radians = (degrees * Math.PI) / 180;
        const x = toScreen.e + 0.4 * heightPx * Math.cos(radians);
        const y = toScreen.f + 0.4 * heightPx * Math.sin(radians);
        return path.isPointInFill(new DOMPoint(x, y).matrixTransform(toScreen.inverse()));
      };
      const gaps = Object.keys(screenAngles).filter(name => !isInk(screenAngles[name]));
      return { heightPx, gaps };
    }, SCREEN_ANGLES);
  expect(gaps, 'directions in which the letter has a gap').toHaveLength(1);
  return { direction: gaps[0], heightPx };
};

/** A letter of LogMAR 0 is 5 arcminutes tall to the eye, and each LogMAR makes it ten times taller. */
const expectHeightForLogMAR = (heightPx: number, logMAR: number) => {
  const angleRadians = ((5 / 60) * 10 ** logMAR * Math.PI) / 180;
  const expectedPx = 2 * VIEWING_DISTANCE_CM * Math.tan(angleRadians / 2) * PIXELS_PER_CM;
  // The app draws whole pixels, and its label is rounded to 0.001 LogMAR, about 0.12% of the height.
  const tolerancePx = 0.51 + 0.0012 * expectedPx;
  expect(
    Math.abs(heightPx - expectedPx),
    `LogMAR ${logMAR} drawn ${heightPx}px tall, not ${expectedPx}px`
  ).toBeLessThanOrEqual(tolerancePx);
};

/** Answers letters aloud until the app ends this eye's test; returns how many it read correctly. */
const answerEyeTest = async (page: Page, acuityLogMAR: number, nextScreen: Locator) => {
  await expect(page.getByText('Waiting for speech...')).toBeVisible();

  let correct = 0;
  for (let answered = 1; answered <= MAXIMUM_LETTERS_PER_EYE; answered++) {
    const { direction, heightPx } = await measureCurrentLetter(page);
    const sizeText = await page.getByText(/^LogMAR: /).innerText();
    const logMAR = Number(sizeText.replace('LogMAR: ', ''));
    expectHeightForLogMAR(heightPx, logMAR);
    const canRead = logMAR >= acuityLogMAR;
    const wrongDirection = DIRECTIONS[(DIRECTIONS.indexOf(direction) + 1) % DIRECTIONS.length];

    await page.evaluate(
      transcript => window.e2eSay(transcript),
      (canRead ? direction : wrongDirection).toLowerCase()
    );
    if (canRead) correct += 1;

    // The app either scores the answer and shows the next letter, or ends this eye's test.
    const hitRate = page.getByRole('cell', { name: `${correct} / ${answered}`, exact: true });
    await expect(hitRate.or(nextScreen)).toBeVisible();
    await expect(page.locator('.letter.current').or(nextScreen)).toBeVisible();
    if (await nextScreen.isVisible()) return { correct, answered };
  }
  throw new Error(`The test had not ended after ${MAXIMUM_LETTERS_PER_EYE} letters`);
};

const expectEyeResult = async (
  page: Page,
  eyeName: 'Left' | 'Right',
  acuityLogMAR: number,
  letters: { correct: number; answered: number }
) => {
  const eyeResult = page
    .locator('.eye-result')
    .filter({ has: page.getByRole('heading', { name: `${eyeName} Eye` }) });
  await expect(eyeResult).toContainText(`Letters:${letters.correct}/${letters.answered}`);
  const score = Number(await eyeResult.locator('.logmar-score').innerText());
  expect(Math.abs(score - acuityLogMAR), `${eyeName} eye scored ${score}`).toBeLessThanOrEqual(
    ACUITY_TOLERANCE_LOGMAR
  );
};

test('a new user signs up, calibrates, tests both eyes, retries a failed save and finds one result', async ({
  page,
}) => {
  await installSpeechStub(page);

  await page.goto('/signup');
  await page.getByLabel('Email').fill(`e2e-${crypto.randomUUID()}@example.com`);
  await page.getByLabel('Password', { exact: true }).fill('e2e-password');
  await page.getByLabel('Confirm Password').fill('e2e-password');
  await page.getByRole('button', { name: 'Sign Up', exact: true }).click();
  const startAssessment = page.getByRole('button', { name: 'Start Assessment' });
  await expect(startAssessment).toBeDisabled();

  await page.getByRole('button', { name: 'Font Size Calibration' }).click();
  await page.getByLabel('Height of the letter "H"').fill(LETTER_HEIGHT_CM);
  await page.getByRole('button', { name: 'Save Calibration' }).click();
  await expect(page.getByText('15.0cm (40.0 px/cm)')).toBeVisible();
  await page.getByRole('button', { name: '← Home' }).click();

  await page.getByRole('button', { name: 'Viewing Configurations' }).click();
  await page.getByLabel('Configuration Name').fill(VIEWING_CONFIGURATION_NAME);
  await page.getByLabel('Distance (centimeters)').fill(String(VIEWING_DISTANCE_CM));
  await page.getByRole('button', { name: 'Add Configuration' }).click();
  await expect(page.getByRole('heading', { name: VIEWING_CONFIGURATION_NAME })).toBeVisible();
  await page.getByRole('button', { name: '← Home' }).click();

  await startAssessment.click();
  await expect(page.getByRole('heading', { name: 'Select Viewing Configuration' })).toBeVisible();
  await startAssessment.click();
  await page.getByRole('button', { name: 'Continue' }).click();

  const startRightEye = page.getByRole('button', { name: 'Start Right Eye Test' });
  const notes = page.getByPlaceholder('Enter any relevant observations');
  await page.getByRole('button', { name: 'Start Left Eye Test' }).click();
  const leftLetters = await answerEyeTest(page, LEFT_EYE_ACUITY_LOGMAR, startRightEye);
  await startRightEye.click();
  const rightLetters = await answerEyeTest(page, RIGHT_EYE_ACUITY_LOGMAR, notes);

  // The save fails as it would offline: the app must say so, and keep the test for another try.
  await page.route(FIRESTORE_COMMIT_URL, route => route.abort('internetdisconnected'));
  await notes.fill(NOTES);
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('heading', { name: 'Assessment Complete' })).toBeVisible();
  await expect(page.getByText('This assessment was not saved.')).toBeVisible({
    timeout: FAILED_SAVE_TIMEOUT_MS,
  });
  await expectEyeResult(page, 'Left', LEFT_EYE_ACUITY_LOGMAR, leftLetters);

  await page.unroute(FIRESTORE_COMMIT_URL);
  await page.getByRole('button', { name: 'Try saving again' }).click();
  await expect(page.getByText('This assessment is saved in your results.')).toBeVisible();
  await expect(page.getByText('This assessment was not saved.')).toBeHidden();

  // A full page load, so that the result comes from storage.
  await page.goto('/app/results');
  await expect(page.locator('.test-card')).toHaveCount(1);
  await expect(page.locator('.test-metadata')).toHaveText(
    `${VIEWING_CONFIGURATION_NAME}300cm40.0 px/cm`
  );
  await expect(page.getByText(NOTES)).toBeVisible();
  await expectEyeResult(page, 'Left', LEFT_EYE_ACUITY_LOGMAR, leftLetters);
  await expectEyeResult(page, 'Right', RIGHT_EYE_ACUITY_LOGMAR, rightLetters);
});
