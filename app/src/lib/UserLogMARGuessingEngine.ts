// The smallest resolution of a logMAR that we'll...
// - Allow the user to enter
// - Output, for proposing logMAR sizes
const MAXIMUM_LOGMAR_PRECISION: number = 1000;

// The slopes (beta, per LogMAR) the engine considers possible, in steps of a factor of sqrt(2) from 5 to 113. A test
// starts out believing what the eye's earlier tests showed (see SlopeHistory.ts), or each equally likely where there
// are none, and learns from the answers which fit, alongside alpha.
//
// Nobody has measured this user's slope, and individual slopes "varied widely" in fits of Landolt C results
// (https://pubmed.ncbi.nlm.nih.gov/17219125/), so the slope is estimated and not assumed. What that buys is an honest
// confidence interval: the same study found no gain in the acuity estimate itself. The range covers:
// - 7, what the Freiburg acuity test (FrACT) uses for its error bars, in this same logistic form per LogMAR, chosen to
//   match test-retest variability (gSlopeCI95 in https://github.com/michaelbach/FrACT10/blob/main/Globals.j)
// - 80, the fixed value this engine assumed until 2026-12
// A fixed slope that is steeper than the user's real one makes the confidence interval far too narrow: in simulation,
// an engine fixed at 80 testing a user whose slope is 14 had the true acuity inside its 95% interval 35% of the time.
const SHALLOWEST_BETA_PER_LOGMAR = 5;
const NUM_BETAS = 10;
export const BETAS_PER_LOGMAR_THOUSANDTH: readonly number[] = Array.from(
  { length: NUM_BETAS },
  (_, idx) => (SHALLOWEST_BETA_PER_LOGMAR * Math.pow(2, idx / 2)) / MAXIMUM_LOGMAR_PRECISION
);

/** The user's answer to one letter: the size it was shown at, and whether they got it right */
export interface LetterAnswer {
  logMAR: number;
  isCorrect: boolean;
}

function sumVector(vector: number[]): number {
  return vector.reduce((sum, value) => sum + value, 0);
}

export function normalizeVector(vector: number[]): number[] {
  const sum = vector.reduce((prevVal, curr) => prevVal + curr, 0);
  return sum ? vector.map(val => val / sum) : vector;
}

// See https://en.wikipedia.org/wiki/Entropy_(information_theory)
export function calculateShannonEntropy(probabilities: number[]): number {
  const totalEntropy = probabilities.reduce((totalEntropy, probability) => {
    let entropy = 0;
    if (probability !== 0) {
      entropy = probability * Math.log(probability);
    }
    return totalEntropy - entropy;
  }, 0);

  return totalEntropy;
}

/**
 * Calculates a value using the logistic psychometric function: https://en.wikipedia.org/wiki/Logistic_function .
 * The units are unimportant, just so long as the units of "x", "alpha", and "beta" match.
 *
 * @param x The LogMAR value for which to calculate the probability, given the following logistic psychometric parameters.
 *
 * @param alpha The alpha parameter of the logistic psychometric function - the LogMAR value at which the user's probability
 * to correctly identify the letter is 50%.
 *
 * @param beta The beta parameter of the logistic psychometric function - the slope around the alpha value indicating
 * how quickly the user becomes able to identify the latter as font size (LogMAR) gets bigger.
 *
 * @param gamma The gamma parameter of the logistic psychometric function - the chance that the user will get the
 * letter right purely by guessing.
 *
 * @param lambda The lambda param of the logistic psychometric function - the chance that the user will err a letter
 * purely due to human error (even though it's well within their viewing ability).
 *
 * @returns The probability [0,1] that the user will correctly identify the letter at the given logMAR for
 * the logistic psychometric distribution characterized by the given parameters.
 */
export function calculateLogisticPsychometric(
  x: number,
  alpha: number,
  beta: number,
  gamma: number,
  lambda: number
): number {
  return gamma + (1 - lambda - gamma) / (1 + Math.exp(-beta * (x - alpha)));
}

/**
 * Weighs each (alpha, beta) pair by how well it predicted the user's performance on a letter identification task.
 *
 * @param testedLogMARThousandths The LogMAR value (in thousandths) of the symbol the user read (also known as tau, 𝝉)
 * @param gotCorrect Whether the user correctly identified the letter
 * @param alphaLogMARThousandths All the alphas under consideration, in thousandths of LogMAR
 * @param betasPerLogMARThousandth All the betas under consideration, per thousandth of LogMAR
 * @param priors priors[a][b] is the probability that alpha number a and beta number b are the user's
 * @param gamma Psychometric gamma (guess rate)
 * @param lambda Psychometric lambda (lapse rate)
 * @returns The posterior of each pair, in the shape of the priors. **Not normalized:** the sum of all of them is the
 * probability, given the priors, of the user answering as they did.
 */
export function calculateLikelihoods(
  testedLogMARThousandths: number,
  gotCorrect: boolean,
  alphaLogMARThousandths: number[],
  betasPerLogMARThousandth: readonly number[],
  priors: number[][],
  gamma: number,
  lambda: number
): number[][] {
  return alphaLogMARThousandths.map((alpha, alphaIdx) =>
    betasPerLogMARThousandth.map((beta, betaIdx) => {
      const probCorrect = calculateLogisticPsychometric(
        testedLogMARThousandths,
        alpha,
        beta,
        gamma,
        lambda
      );
      return (gotCorrect ? probCorrect : 1 - probCorrect) * priors[alphaIdx][betaIdx];
    })
  );
}

/**
 * Picks the size whose answer is expected to leave the least uncertainty (Shannon entropy) about alpha.
 *
 * Beta is averaged out before the entropy is taken, so a size chosen to pin down beta is only worth showing insofar as
 * that helps with alpha, which is what the test measures. This is the psi-marginal method (Prins 2013,
 * https://doi.org/10.1167/13.7.3). In simulation it needed about as many letters as minimizing the entropy of alpha and
 * beta together, and fewer when the slope was shallow.
 *
 * The parameters are those of calculateLikelihoods.
 */
export function proposeNextTrialLogMARThousandths(
  alphaLogMARThousandths: number[],
  betasPerLogMARThousandth: readonly number[],
  priors: number[][],
  gamma: number,
  lambda: number
): number {
  const alphaPriors = priors.map(sumVector);

  let bestLogMARThousandths: number = alphaLogMARThousandths[0];
  let minimumEntropy = Infinity;

  for (const testLogMARThousandths of alphaLogMARThousandths) {
    const likelihoodsIfCorrect = calculateLikelihoods(
      testLogMARThousandths,
      true,
      alphaLogMARThousandths,
      betasPerLogMARThousandth,
      priors,
      gamma,
      lambda
    ).map(sumVector);
    // Whatever probability doesn't go to a right answer goes to a wrong one
    const likelihoodsIfWrong = alphaPriors.map(
      (alphaPrior, idx) => alphaPrior - likelihoodsIfCorrect[idx]
    );

    let expectedEntropy = 0;
    for (const alphaLikelihoods of [likelihoodsIfCorrect, likelihoodsIfWrong]) {
      // The probability, given our priors, of the user answering this way
      const probabilityOfAnswer = sumVector(alphaLikelihoods);
      expectedEntropy +=
        probabilityOfAnswer * calculateShannonEntropy(normalizeVector(alphaLikelihoods));
    }

    if (expectedEntropy < minimumEntropy) {
      bestLogMARThousandths = testLogMARThousandths;
      minimumEntropy = expectedEntropy;
    }
  }
  return bestLogMARThousandths;
}

/**
 * This class takes a very well-informed guess at what the user's LogMAR prescription is based on
 * their performance on the LogMAR chart.
 *
 * It does this by implementing the QUEST+ algorithm ( https://jov.arvojournals.org/article.aspx?doi=10.1167/17.3.10 )
 * for identifying the psychometric distribution corresponding to the user's results.
 *
 * You can think of it like a fancy form of linear regression:
 * "Given the user's results, which parameters define a psychometric function, Ψ ( https://en.wikipedia.org/wiki/Psychometric_function )
 * that most closely matches the user's results?""
 *
 * I'd like to thank ChatGPT for doing a GREAT job explaining this to me.
 */
// TODO Incorporate the Stanford Visual Acuity Test?? https://stanford.edu/~cpiech/bio/papers/StAT.pdf?utm_source=chatgpt.com
export class UserLogMARGuessingEngine {
  public static LOGISTIC_PSYCHOMETRIC_LAMBDA: number = 0.01; // Chose this number completely arbitrarily

  private alphaLogMARThousandths: number[];
  private probabilities: number[][]; // The posterior: probabilities[a][b] is for alpha number a with beta number b
  private answers: LetterAnswer[] = [];
  private nextTrialLogMARThousandths: number | undefined; // Cached, because it's slow to compute and read on every render
  private logMARGap: number;
  private numDistinctOptotypes: number;
  private confidenceInterval: number;
  // private psychometricCore: PsychometricCoreFunction;

  /**
   * Creates an engine for probabilitistically determining the user's LogMAR prescription.
   *
   * **NOTE:** The smallest LogMAR value that this engine will operate on is 0.001 LogMAR!
   *
   * @param alphaPriors A probability graph of LogMAR -> probability that
   * a psychometric function with an "alpha" parameter of that LogMAR value most
   * closely matches the user's data.
   *
   * Precisely, each entry is treated as a bucket with
   * the total probability evenly distributed across the bucket. The width of the bucket
   * will be alpha_logMAR_N+1 - alpha_logMAR_N.
   *
   * **NOTE:** The LogMAR values here must not exceed the maximum 0.001 LogMAR resolution.
   *
   * @param numDistinctOptotypes The number of possible optotypes that could be shown
   * to a user during any given trial (e.g. if we're using Sloan letters, that would be 10
   * because there are 10 Sloan letters).
   *
   * @param confidenceInterval The width of the confidence interval that will be returned upon a guess
   * of the user's LogMAR.
   *
   * @param betaPriors The probability of each slope in BETAS_PER_LOGMAR_THOUSANDTH, whatever the alpha. Left out, every
   * slope is equally likely.
   */
  constructor(
    alphaPriors: Map<number, number>,
    numDistinctOptotypes: number,
    confidenceInterval: number,
    betaPriors: number[] = BETAS_PER_LOGMAR_THOUSANDTH.map(() => 1 / NUM_BETAS)
  ) {
    if (alphaPriors.size < 2) {
      throw new Error('Must have at least two alpha priors');
    }

    const alphaLogMARs: number[] = [...alphaPriors.keys()].sort((a, b) => a - b);
    const alphaLogMARThousandths = alphaLogMARs.map(alphaLogMAR => {
      const logMARThousandths = Math.floor(alphaLogMAR * MAXIMUM_LOGMAR_PRECISION);
      if (logMARThousandths !== alphaLogMAR * MAXIMUM_LOGMAR_PRECISION) {
        throw new Error(
          `The maximum LogMAR precision supported by this engine is 1/${MAXIMUM_LOGMAR_PRECISION} LogMAR, ` +
            `but provided LogMAR value ${alphaLogMAR} has granularity finer than that`
        );
      }
      return logMARThousandths;
    });

    const alphaProbabilities: number[] = alphaLogMARs.map(alphaLogMAR => {
      const alphaProbability = alphaPriors.get(alphaLogMAR);
      if (alphaProbability === undefined) {
        throw new Error(
          `No probability was defined for alpha LogMAR ${alphaLogMAR}; this should never happen`
        );
      }
      return alphaProbability;
    });

    const sumProbability = alphaProbabilities.reduce(
      (prevVal, probability) => prevVal + probability,
      0
    );

    /*
    const alphaPriorsLogMARThousandths = new Map<number, number>();
    let sumProbability = 0;
    for (const [alphaLogMAR, probability] of alphaPriors.entries()) {
      const logMARThousandths = Math.floor(alphaLogMAR * MAXIMUM_LOGMAR_PRECISION);
      if (logMARThousandths !== alphaLogMAR * MAXIMUM_LOGMAR_PRECISION) {
        throw new Error(
          `The maximum LogMAR precision supported by this engine is 1/${MAXIMUM_LOGMAR_PRECISION} LogMAR, ` +
            `but provided LogMAR value ${alphaLogMAR} has granularity finer than that`
        );
      }

      alphaPriorsLogMARThousandths.set(logMARThousandths, probability);
      sumProbability += probability;
    }
      */

    if (Math.abs(sumProbability - 1.0) > 1e-7) {
      throw new Error(`Total alpha probability must == 1.0 but is ${sumProbability}`);
    }

    /*
    // Verify that the alpha LogMAR values don't exceed our resolution and are equally-spaced, just to not be insane
    const sortedAlphaLogMARThousandths = [...alphaPriorsLogMARThousandths.keys()].sort(
      (a, b) => a - b
    );
    */

    const expectedLogMARGap = alphaLogMARThousandths[1] - alphaLogMARThousandths[0];
    for (const [idx, logMARThousandths] of alphaLogMARThousandths.entries()) {
      if (idx === 0) {
        continue;
      }
      const prevLogMARThousandths = alphaLogMARThousandths[idx - 1];
      const actualLogMARGap = logMARThousandths - prevLogMARThousandths;
      if (actualLogMARGap != expectedLogMARGap) {
        throw new Error(
          `The gap between alpha priors is inconsistent: expected ${
            expectedLogMARGap / MAXIMUM_LOGMAR_PRECISION
          } gap throughout, but ` +
            `found ${actualLogMARGap / MAXIMUM_LOGMAR_PRECISION} gap between ${
              logMARThousandths / MAXIMUM_LOGMAR_PRECISION
            } and ${prevLogMARThousandths / MAXIMUM_LOGMAR_PRECISION}`
        );
      }
    }

    if (confidenceInterval <= 0 || confidenceInterval >= 1.0) {
      throw new Error(`Confidence interval must be (0.0, 1.0) but was ${confidenceInterval}`);
    }

    if (numDistinctOptotypes <= 0) {
      throw new Error(`Number of distinct optotypes must be > 0 but was ${numDistinctOptotypes}`);
    }
    if (!Number.isInteger(numDistinctOptotypes)) {
      throw new Error(
        `Number of distinct optotypes must be an integer but was ${numDistinctOptotypes}`
      );
    }

    if (betaPriors.length !== NUM_BETAS) {
      throw new Error(`Must have ${NUM_BETAS} beta priors but got ${betaPriors.length}`);
    }
    const sumBetaProbability = sumVector(betaPriors);
    // Written so that a NaN fails too
    if (!(Math.abs(sumBetaProbability - 1.0) <= 1e-7)) {
      throw new Error(`Total beta probability must == 1.0 but is ${sumBetaProbability}`);
    }

    this.alphaLogMARThousandths = alphaLogMARThousandths;
    this.probabilities = alphaProbabilities.map(alphaProbability =>
      betaPriors.map(betaProbability => alphaProbability * betaProbability)
    );
    this.logMARGap = expectedLogMARGap;
    this.numDistinctOptotypes = numDistinctOptotypes;
    this.confidenceInterval = confidenceInterval;
    // this.psychometricCore = sigmoidFunction;
  }

  /**
   * Given the current priors in the engine (i.e. the current best guess about which psychometric function
   * most closely matches the results we've seen), have the engine propose the size of the next
   * letters to show to the user such that we maximize the information the engine gains from
   * the user getting tested against that line.
   */
  proposeNextTrialLogMAR(): number {
    this.nextTrialLogMARThousandths ??= proposeNextTrialLogMARThousandths(
      this.alphaLogMARThousandths,
      BETAS_PER_LOGMAR_THOUSANDTH,
      this.probabilities,
      1 / this.numDistinctOptotypes,
      UserLogMARGuessingEngine.LOGISTIC_PSYCHOMETRIC_LAMBDA
    );

    return this.nextTrialLogMARThousandths / MAXIMUM_LOGMAR_PRECISION;
  }

  /**
   * Updates the engine with the result of a test.
   * @param logMARTested The size of the letter that was tested, in LogMAR. **NOTE:** Must not exceed thousandths of LogMAR!
   * @param gotCorrectResult Whether the user correctly ascertained the letter (either through guessing or actually identifying).
   */
  updateGivenTrialResult(logMARTested: number, gotCorrectResult: boolean) {
    const testedLogMARThousandths = Math.floor(logMARTested * MAXIMUM_LOGMAR_PRECISION);
    if (testedLogMARThousandths !== logMARTested * MAXIMUM_LOGMAR_PRECISION) {
      throw new Error(
        `Maximum LogMAR resolution is 1/${MAXIMUM_LOGMAR_PRECISION} but provided tested LogMAR ${logMARTested} exceeds this resolution`
      );
    }

    const likelihoods = calculateLikelihoods(
      testedLogMARThousandths,
      gotCorrectResult,
      this.alphaLogMARThousandths,
      BETAS_PER_LOGMAR_THOUSANDTH,
      this.probabilities,
      1 / this.numDistinctOptotypes,
      UserLogMARGuessingEngine.LOGISTIC_PSYCHOMETRIC_LAMBDA
    );

    // Normalize relative belief back into probabilities, and use the posterior as the prior for our next trial
    const totalLikelihood = sumVector(likelihoods.map(sumVector));
    this.probabilities = likelihoods.map(row => row.map(value => value / totalLikelihood));
    this.answers.push({ logMAR: logMARTested, isCorrect: gotCorrectResult });
    this.nextTrialLogMARThousandths = undefined;
  }

  /** Every answer the engine has been given, in order. */
  getAnswers(): LetterAnswer[] {
    return [...this.answers];
  }

  /**
   * Guesses the user's LogMAR based on the data the engine has seen so far.
   *
   * @returns A guess of the user's visual acuity, in LogMAR, with a confidence interval
   * of a width matching the interval that was passed in the constructor. The user's guess
   * will be the posterior mean (expected value), which [the QUEST+ paper says to be the
   * best choice for error minimization](https://jov.arvojournals.org/article.aspx?articleid=2611972#:~:text=subsequently%20showed%20through%20simulation%20that%20the%20mean%20of%20the%20density%20was%20a%20better%20choice).
   */
  guessUserLogMAR(): {
    guessedLogMAR: number; // The 𝛂 value of the logistic Ψ function the engine thinks fits the user's observations
    beta: number; // The β value the engine thinks fits, per LogMAR: the geometric mean of β's posterior
    intervalLowerBound: number;
    intervalUpperBound: number;
  } {
    const alphaProbabilities = this.probabilities.map(sumVector);

    // Get the guessed LogMAR (which is the mean of the alpha probability distribution)
    let guessedLogMARThousandths: number = 0;
    for (const [idx, alphaLogMARThousandths] of this.alphaLogMARThousandths.entries()) {
      const alphaProbability = alphaProbabilities[idx];
      guessedLogMARThousandths += alphaLogMARThousandths * alphaProbability;
    }
    const guessedLogMAR = Math.round(guessedLogMARThousandths) / MAXIMUM_LOGMAR_PRECISION;

    const tailProbabilityMass = (1 - this.confidenceInterval) / 2;
    const lowerBoundProbabilityMass = tailProbabilityMass;
    const upperBoundProbabilityMass = 1 - tailProbabilityMass;

    // Find the lower & upper LogMAR values between which is >= CONFIDENCE_INTERVAL belief
    // We do this by building a stepwise probability density function, treating each alpha LogMAR's pointwise probability
    // as equally distributed across a bin of width logMARGap, and then summing the probability density function from
    // left to right
    let sumProbabilitySoFar = 0;
    let lowerBoundThousandths;
    let upperBoundThousandths;
    for (const [idx, alphaLogMARThousandths] of this.alphaLogMARThousandths.entries()) {
      const probabilityForAlpha = alphaProbabilities[idx];

      if (lowerBoundThousandths === undefined) {
        lowerBoundThousandths = UserLogMARGuessingEngine.getConfidenceIntervalBoundInBucket(
          sumProbabilitySoFar,
          alphaLogMARThousandths,
          probabilityForAlpha,
          this.logMARGap,
          lowerBoundProbabilityMass
        );
      }

      if (upperBoundThousandths === undefined) {
        upperBoundThousandths = UserLogMARGuessingEngine.getConfidenceIntervalBoundInBucket(
          sumProbabilitySoFar,
          alphaLogMARThousandths,
          probabilityForAlpha,
          this.logMARGap,
          upperBoundProbabilityMass
        );
      }

      sumProbabilitySoFar += probabilityForAlpha;
    }

    if (lowerBoundThousandths === undefined) {
      throw new Error(
        "Somehow we didn't find the confidence interval lower bound after iterating through the entire alpha probability distribution; this is a bug in the code"
      );
    }
    if (upperBoundThousandths === undefined) {
      throw new Error(
        "Somehow we didn't find the confidence interval upper bound after iterating through the entire alpha probability distribution; this is a bug in the code"
      );
    }

    // Averaged on a log scale, because the betas are evenly spaced on one
    const meanLogBeta = sumVector(
      this.probabilities.map(row =>
        sumVector(row.map((prob, betaIdx) => prob * Math.log(BETAS_PER_LOGMAR_THOUSANDTH[betaIdx])))
      )
    );

    return {
      guessedLogMAR: guessedLogMAR,
      beta: Math.exp(meanLogBeta) * MAXIMUM_LOGMAR_PRECISION,
      intervalLowerBound: lowerBoundThousandths / MAXIMUM_LOGMAR_PRECISION,
      intervalUpperBound: upperBoundThousandths / MAXIMUM_LOGMAR_PRECISION,
    };
  }

  getAlphaProbabilities(): Map<number, number> {
    const returnVal = new Map<number, number>();
    for (const [idx, alphaLogMARThousandths] of this.alphaLogMARThousandths.entries()) {
      const alphaProbability = sumVector(this.probabilities[idx]);
      returnVal.set(alphaLogMARThousandths / MAXIMUM_LOGMAR_PRECISION, alphaProbability);
    }
    return new Map(returnVal);
  }

  /** The probability of each slope in BETAS_PER_LOGMAR_THOUSANDTH, whatever the alpha. */
  getBetaProbabilities(): number[] {
    return BETAS_PER_LOGMAR_THOUSANDTH.map((_, betaIdx) =>
      sumVector(this.probabilities.map(row => row[betaIdx]))
    );
  }

  /**
   * When looking for the lower & upper confidence interval edges, we'll eventually come across a bucket that contains the edge we're looking for.
   *
   * This function finds the exact LogMAR value at which our edge exists.
   *
   * @param sumProbabilitySoFar How much probability we've seen so far from the buckets that have come before this one.
   *
   * @param bucketLogMAR The LogMAR value of the bucket (assumed to be in the center of the bucket)
   *
   * @param bucketProbability The pointwise probability of the bucket's LogMAR (assumed to be distributed evenly across the bucket)
   *
   * @param logMARGap The LogMAR width of the bucket
   *
   * @param confidenceIntervalBound The bound that we're looking for
   *
   * @returns The LogMAR value at which confidenceIntervalBound is met if it occurs within the bucket, or undefined if the confidence interval bound is not
   * crossed within the bucket.
   */
  static getConfidenceIntervalBoundInBucket(
    sumProbabilitySoFar: number,
    bucketLogMAR: number,
    bucketProbability: number,
    logMARGap: number,
    confidenceIntervalBound: number
  ) {
    if (confidenceIntervalBound < sumProbabilitySoFar) {
      throw new Error(
        `Confidence interval bound ${confidenceIntervalBound} was crossed in a previous bucket; this function should not have been called`
      );
    }

    if (sumProbabilitySoFar + bucketProbability < confidenceIntervalBound) {
      // The confidence interval bound isn't crossed in this bucket
      return undefined;
    }

    const missingProbability = confidenceIntervalBound - sumProbabilitySoFar;

    const bucketProbabilityPerLogMAR = bucketProbability / logMARGap;

    const boundLogMARRelativeToBucket = missingProbability / bucketProbabilityPerLogMAR;

    const absoluteBoundLogMAR = bucketLogMAR - logMARGap / 2 + boundLogMARRelativeToBucket;

    return absoluteBoundLogMAR;
  }
}
