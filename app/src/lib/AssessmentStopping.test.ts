import { describe, it, expect } from 'vitest';
import {
  calculateAssessmentProgress,
  isAssessmentDone,
  MAXIMUM_LETTERS_PER_EYE,
  TARGET_CONFIDENCE_INTERVAL_WIDTH,
} from './AssessmentStopping';

describe('isAssessmentDone', () => {
  it('carries on while the interval is wide and letters remain', () => {
    expect(isAssessmentDone(0.2, MAXIMUM_LETTERS_PER_EYE - 1)).toBe(false);
  });

  it('stops as soon as the interval is narrow enough', () => {
    expect(isAssessmentDone(TARGET_CONFIDENCE_INTERVAL_WIDTH, 12)).toBe(true);
  });

  it('stops when the letters run out, however wide the interval is', () => {
    expect(isAssessmentDone(0.2, MAXIMUM_LETTERS_PER_EYE)).toBe(true);
  });
});

describe('calculateAssessmentProgress', () => {
  it('is 0 before the first letter', () => {
    expect(calculateAssessmentProgress(0.8, 0.8, 0)).toBe(0);
  });

  it('follows the interval on a log scale when that is ahead', () => {
    // Halving from 0.8 to 0.05 takes four steps, and 0.2 is two of them
    expect(calculateAssessmentProgress(0.2, 0.8, 3)).toBeCloseTo(0.5);
  });

  it('follows the letters when those are ahead', () => {
    expect(calculateAssessmentProgress(0.8, 0.8, MAXIMUM_LETTERS_PER_EYE / 2)).toBeCloseTo(0.5);
  });

  it('stays between 0 and 1', () => {
    expect(calculateAssessmentProgress(1.0, 0.8, 0)).toBe(0);
    expect(calculateAssessmentProgress(0.01, 0.8, MAXIMUM_LETTERS_PER_EYE)).toBe(1);
  });
});
