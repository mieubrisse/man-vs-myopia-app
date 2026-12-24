import { describe, expect, it, vi } from 'vitest';
import { EyeTestResultSchema } from './EyeDataStorage';

vi.mock('../firebase.ts', () => ({ auth: {}, db: {} }));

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
