import React from 'react';
import EyeAssessmentWorkflow from '../components/EyeAssessmentWorkflow';
import { EyeDataStorage } from '../lib/EyeDataStorage';
import type { Eye, EyeTestResult } from '../lib/EyeDataStorage';
import { calculateBetaPriors } from '../lib/SlopeHistory';
import { UserLogMARGuessingEngine } from '../lib/UserLogMARGuessingEngine';
import { orientationToRotation } from '../components/LandoltCOptotype';

// LogMAR engine configuration constants
const LOGMAR_CONFIG = {
  MIN_LOGMAR: -1.0,
  MAX_LOGMAR: 1.2,
  STEP_SIZE: 0.01,
  CONFIDENCE_INTERVAL: 0.95,
  NORMAL_PRIOR_STANDARD_DEVIATION: 0.2,
} as const;

// Helper function to normalize a vector of probabilities
function normalizeVector(vector: number[]): number[] {
  const sum = vector.reduce((prevVal, curr) => prevVal + curr, 0);
  return sum ? vector.map(val => val / sum) : vector;
}

/**
 * Creates a normal distribution centered around a previous LogMAR value.
 */
function createNormalPriors(
  centerLogMAR: number,
  standardDeviation: number,
  minLogMAR: number,
  maxLogMAR: number,
  stepSize: number
): Map<number, number> {
  const priors = new Map<number, number>();

  // Generate LogMAR values using pure integer arithmetic to avoid floating point errors
  const stepSizeThousandths = Math.round(stepSize * 1000);
  const minLogMARThousandths = Math.round(minLogMAR * 1000);
  const maxLogMARThousandths = Math.round(maxLogMAR * 1000);
  const logMARValues: number[] = [];

  for (
    let logMARTh = minLogMARThousandths;
    logMARTh <= maxLogMARThousandths;
    logMARTh += stepSizeThousandths
  ) {
    const logMAR = logMARTh / 1000;
    logMARValues.push(logMAR);
  }

  // Calculate normal distribution probabilities
  const unnormalizedProbabilities: number[] = logMARValues.map(logMAR => {
    const exponent = -0.5 * Math.pow((logMAR - centerLogMAR) / standardDeviation, 2);
    return Math.exp(exponent);
  });

  // Normalize probabilities
  const normalizedProbabilities = normalizeVector(unnormalizedProbabilities);

  // Create the Map
  for (let i = 0; i < logMARValues.length; i++) {
    priors.set(logMARValues[i], normalizedProbabilities[i]);
  }

  return priors;
}

/** Creates a prior that holds every LogMAR value equally likely. */
function createUniformPriors(
  minLogMAR: number,
  maxLogMAR: number,
  stepSize: number
): Map<number, number> {
  const stepSizeThousandths = Math.round(stepSize * 1000);
  const minLogMARThousandths = Math.round(minLogMAR * 1000);
  const maxLogMARThousandths = Math.round(maxLogMAR * 1000);
  const logMARValues: number[] = [];

  for (
    let logMARTh = minLogMARThousandths;
    logMARTh <= maxLogMARThousandths;
    logMARTh += stepSizeThousandths
  ) {
    logMARValues.push(logMARTh / 1000);
  }

  return new Map(logMARValues.map(logMAR => [logMAR, 1 / logMARValues.length]));
}

// Factory function to create a guessing engine for a specific eye
const createGuessingEngine = async (eye: Eye): Promise<UserLogMARGuessingEngine> => {
  const numDistinctOptotypes = Object.keys(orientationToRotation).length;

  // Check for this eye's earlier tests
  let eyeTests: EyeTestResult[] = []; // Most recent first
  try {
    eyeTests = await EyeDataStorage.getEyeData(eye);
  } catch (error) {
    console.error(`Error retrieving ${eye} eye tests from storage:`, error);
  }

  const uniformAlphaPriors = createUniformPriors(
    LOGMAR_CONFIG.MIN_LOGMAR,
    LOGMAR_CONFIG.MAX_LOGMAR,
    LOGMAR_CONFIG.STEP_SIZE
  );

  let alphaPriors = uniformAlphaPriors;
  if (eyeTests.length > 0) {
    // Use normal distribution centered on previous LogMAR
    const storedLogMAR = eyeTests[0].logMARScore;
    alphaPriors = createNormalPriors(
      storedLogMAR,
      LOGMAR_CONFIG.NORMAL_PRIOR_STANDARD_DEVIATION,
      LOGMAR_CONFIG.MIN_LOGMAR,
      LOGMAR_CONFIG.MAX_LOGMAR,
      LOGMAR_CONFIG.STEP_SIZE
    );
    console.log('Initialized with normal priors centered at stored LogMAR:', storedLogMAR);
  } else {
    console.log('Initialized with uniform priors (no stored LogMAR found)');
  }

  let betaPriors: number[] | undefined;
  try {
    const answersOldestFirst = eyeTests.map(test => test.letterAnswers ?? []).reverse();
    betaPriors = calculateBetaPriors(answersOldestFirst, uniformAlphaPriors, numDistinctOptotypes);
  } catch (error) {
    // A test that starts with every slope equally likely beats no test
    console.error(`Error learning the ${eye} eye's slope from its earlier tests:`, error);
  }

  return new UserLogMARGuessingEngine(
    alphaPriors,
    numDistinctOptotypes,
    LOGMAR_CONFIG.CONFIDENCE_INTERVAL,
    betaPriors
  );
};

const AssessmentPage: React.FC = () => {
  return <EyeAssessmentWorkflow createGuessingEngine={createGuessingEngine} />;
};

export default AssessmentPage;
