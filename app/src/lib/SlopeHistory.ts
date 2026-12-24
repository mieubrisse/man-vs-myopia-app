import {
  BETAS_PER_LOGMAR_THOUSANDTH,
  type LetterAnswer,
  normalizeVector,
  UserLogMARGuessingEngine,
} from './UserLogMARGuessingEngine.ts';

// An eye's slope differs from one test to the next (light, defocus), so what earlier tests showed is loosened a little
// for each test since. Both numbers were chosen in simulation (KEV-2180): eight tests each for a few hundred users whose
// slope stayed at 7, 14, 28 or 80 per LogMAR, wandered, jumped, or kept falling. The true acuity was inside the 95%
// interval in 94% to 99% of tests two to eight, and in 92% when the slope halved every two tests. On the one test right
// after a sudden drop from 80 to 14 it was in 89%; with neither allowance, 49%.

// How far the slope is expected to move between two tests: one standard deviation, in doublings
const SLOPE_DRIFT_PER_TEST_DOUBLINGS = 0.5;

// The chance that the slope has changed so much since the last test that earlier tests say nothing about it
const SLOPE_RESET_PROBABILITY = 0.2;

const CONFIDENCE_INTERVAL_UNUSED_FOR_SLOPE = 0.95;

/** What is believed about the slope by the time of the next test, given what is believed at the end of this one. */
function loosenForNextTest(betaProbabilities: number[]): number[] {
  const numBetas = betaProbabilities.length;
  const drifted: number[] = betaProbabilities.map(() => 0);
  for (const [fromIdx, probability] of betaProbabilities.entries()) {
    const driftWeights = normalizeVector(
      BETAS_PER_LOGMAR_THOUSANDTH.map(toBeta => {
        const doublings = Math.log2(toBeta / BETAS_PER_LOGMAR_THOUSANDTH[fromIdx]);
        return Math.exp(-0.5 * Math.pow(doublings / SLOPE_DRIFT_PER_TEST_DOUBLINGS, 2));
      })
    );
    for (const [toIdx, weight] of driftWeights.entries()) {
      drifted[toIdx] += probability * weight;
    }
  }
  return drifted.map(
    probability => (1 - SLOPE_RESET_PROBABILITY) * probability + SLOPE_RESET_PROBABILITY / numBetas
  );
}

/**
 * Works out what an eye's earlier tests say about its slope, as the beta priors for its next test.
 *
 * Each test's answers are weighed again from the letters up, rather than from a summary the test saved, so a change to
 * the engine applies to the whole history.
 *
 * @param pastTests The answers of each of the eye's earlier tests, **oldest first**
 * @param uninformedAlphaPriors Every acuity under consideration, equally likely. Acuity moves between tests, so each
 * test is weighed without assuming one.
 * @param numDistinctOptotypes As for UserLogMARGuessingEngine
 * @returns A probability for each beta the engine considers, or undefined if there are no earlier answers
 */
export function calculateBetaPriors(
  pastTests: LetterAnswer[][],
  uninformedAlphaPriors: Map<number, number>,
  numDistinctOptotypes: number
): number[] | undefined {
  let betaPriors: number[] | undefined = undefined;
  for (const answers of pastTests) {
    if (answers.length === 0) {
      continue;
    }
    const engine: UserLogMARGuessingEngine = new UserLogMARGuessingEngine(
      uninformedAlphaPriors,
      numDistinctOptotypes,
      CONFIDENCE_INTERVAL_UNUSED_FOR_SLOPE,
      betaPriors
    );
    for (const { logMAR, isCorrect } of answers) {
      engine.updateGivenTrialResult(logMAR, isCorrect);
    }
    betaPriors = loosenForNextTest(engine.getBetaProbabilities());
  }
  return betaPriors;
}
