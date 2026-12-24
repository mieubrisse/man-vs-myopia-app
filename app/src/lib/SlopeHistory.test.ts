import { describe, expect, it } from 'vitest';
import { isAssessmentDone } from './AssessmentStopping';
import { createRandom } from './SeededRandom.testHelper';
import { calculateBetaPriors } from './SlopeHistory';
import {
  BETAS_PER_LOGMAR_THOUSANDTH,
  calculateLogisticPsychometric,
  type LetterAnswer,
  UserLogMARGuessingEngine,
} from './UserLogMARGuessingEngine';

const NUM_OPTOTYPES = 8;

const ALPHA_PRIORS = new Map<number, number>();
for (let hundredths = -99; hundredths <= 81; hundredths += 3) {
  ALPHA_PRIORS.set(hundredths / 100, 1 / 61);
}

const calculatePriors = (pastTests: LetterAnswer[][]) =>
  calculateBetaPriors(pastTests, ALPHA_PRIORS, NUM_OPTOTYPES);

const averageBeta = (betaPriors: number[]) =>
  1000 *
  Math.exp(
    betaPriors.reduce(
      (sum, probability, idx) => sum + probability * Math.log(BETAS_PER_LOGMAR_THOUSANDTH[idx]),
      0
    )
  );

function answersAt(logMAR: number, numCorrect: number, numWrong: number): LetterAnswer[] {
  return [
    ...Array.from({ length: numCorrect }, () => ({ logMAR, isCorrect: true })),
    ...Array.from({ length: numWrong }, () => ({ logMAR, isCorrect: false })),
  ];
}

// All right at 0.06 and at chance level at -0.06: reading falls off within 0.12 LogMAR
const STEEP_TEST = [...answersAt(0.06, 15, 0), ...answersAt(-0.06, 2, 13)];
// Still getting letters wrong 0.3 above, and right 0.3 below
const SHALLOW_TEST = [...answersAt(0.3, 12, 3), ...answersAt(0, 8, 7), ...answersAt(-0.3, 5, 10)];

describe('calculateBetaPriors', () => {
  it('has nothing to say without earlier answers', () => {
    expect(calculatePriors([])).toBeUndefined();
    expect(calculatePriors([[], []])).toBeUndefined();
  });

  it('gives the engine priors it accepts, leaning to the slope the tests showed', () => {
    const steepPriors = calculatePriors([STEEP_TEST])!;
    const shallowPriors = calculatePriors([SHALLOW_TEST])!;

    for (const priors of [steepPriors, shallowPriors]) {
      expect(priors).toHaveLength(BETAS_PER_LOGMAR_THOUSANDTH.length);
      expect(priors.reduce((sum, probability) => sum + probability, 0)).toBeCloseTo(1, 10);
      new UserLogMARGuessingEngine(ALPHA_PRIORS, NUM_OPTOTYPES, 0.95, priors);
    }
    // Equally likely slopes average 23.8
    expect(averageBeta(steepPriors)).toBeGreaterThan(30);
    expect(averageBeta(shallowPriors)).toBeLessThan(17);
  });

  it('never rules a slope out, however many tests agree', () => {
    const priors = calculatePriors(Array.from({ length: 20 }, () => STEEP_TEST))!;
    expect(Math.min(...priors)).toBeGreaterThanOrEqual(0.02);
  });

  it('counts recent tests for more than old ones', () => {
    const shallowLast = calculatePriors([STEEP_TEST, SHALLOW_TEST])!;
    const steepLast = calculatePriors([SHALLOW_TEST, STEEP_TEST])!;
    expect(averageBeta(shallowLast)).toBeLessThan(averageBeta(steepLast));
  });

  // The full simulation behind the drift allowance is described in SlopeHistory.ts; these two guard it
  describe('over repeated tests of simulated users', () => {
    const NUM_USERS = 25;
    const LETTERS_PER_ROW = 3;
    const SIMULATION_TIMEOUT_MILLIS = 60_000;

    /** The share of tests whose interval held the true acuity, for each test after the first */
    function simulateRepeatedTests(
      numTests: number,
      nextTrueBeta: (test: number, previousBeta: number, random: () => number) => number
    ): number[] {
      const random = createRandom(2180);
      const numInsideInterval: number[] = Array.from({ length: numTests }, () => 0);

      for (let user = 0; user < NUM_USERS; user++) {
        const pastTests: LetterAnswer[][] = [];
        let trueBeta = 0;
        for (let test = 0; test < numTests; test++) {
          trueBeta = nextTrueBeta(test, trueBeta, random);
          const trueLogMAR = -0.4 + random() * 0.5;
          const engine = new UserLogMARGuessingEngine(
            ALPHA_PRIORS,
            NUM_OPTOTYPES,
            0.95,
            calculatePriors(pastTests)
          );

          let guess = engine.guessUserLogMAR();
          let lettersShown = 0;
          while (
            !isAssessmentDone(guess.intervalUpperBound - guess.intervalLowerBound, lettersShown)
          ) {
            const logMAR = engine.proposeNextTrialLogMAR();
            const probCorrect = calculateLogisticPsychometric(
              logMAR,
              trueLogMAR,
              trueBeta,
              1 / NUM_OPTOTYPES,
              UserLogMARGuessingEngine.LOGISTIC_PSYCHOMETRIC_LAMBDA
            );
            for (let i = 0; i < LETTERS_PER_ROW; i++) {
              engine.updateGivenTrialResult(logMAR, random() < probCorrect);
            }
            lettersShown += LETTERS_PER_ROW;
            guess = engine.guessUserLogMAR();
          }

          pastTests.push(engine.getAnswers());
          if (guess.intervalLowerBound <= trueLogMAR && trueLogMAR <= guess.intervalUpperBound) {
            numInsideInterval[test]++;
          }
        }
      }
      return numInsideInterval.slice(1).map(num => num / NUM_USERS);
    }

    const average = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;

    it(
      'has their acuity inside its 95% interval while the slope wanders',
      () => {
        const fractionsInside = simulateRepeatedTests(5, (test, previousBeta, random) =>
          test === 0
            ? 5 * Math.pow(2, random() * 4.5)
            : Math.min(113, Math.max(5, previousBeta * Math.pow(2, random() * 2 - 1)))
        );
        expect(average(fractionsInside)).toBeGreaterThanOrEqual(0.9);
      },
      SIMULATION_TIMEOUT_MILLIS
    );

    it(
      'keeps their acuity inside its interval when a slope long steep turns shallow',
      () => {
        // Without the drift allowance, about half of the tests after the change miss
        const fractionsInside = simulateRepeatedTests(5, test => (test < 3 ? 80 : 14));
        expect(average(fractionsInside.slice(2))).toBeGreaterThanOrEqual(0.8);
      },
      SIMULATION_TIMEOUT_MILLIS
    );
  });
});
