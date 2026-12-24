// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import LogMARChart from './LogMARChart';
import {
  MAXIMUM_LETTERS_PER_EYE,
  TARGET_CONFIDENCE_INTERVAL_WIDTH,
} from '../../lib/AssessmentStopping';
import { UserLogMARGuessingEngine } from '../../lib/UserLogMARGuessingEngine';

// The graph needs a real layout engine, and is not what these tests are about
vi.mock('../AlphaProbabilityGraph.tsx', () => ({ default: () => null }));
// Exposes the answer, which the real optotype only draws
vi.mock('../LandoltCOptotype.tsx', () => ({
  LandoltCOptotype: ({ orientation }: { orientation: string }) => (
    <span data-orientation={orientation} />
  ),
}));

// Stands in for Chrome's speech recognition, which answers every question of the test
const recognizers: { onresult: (event: unknown) => void }[] = [];
class FakeSpeechRecognition {
  onresult = () => {};
  start() {
    recognizers.push(this);
  }
  stop() {}
}
class FakeSpeechGrammarList {
  addFromString() {}
}

const say = (word: string) => {
  const result = Object.assign([{ transcript: word }], { isFinal: true });
  act(() => recognizers[recognizers.length - 1].onresult({ resultIndex: 0, results: [result] }));
};

const createEngine = () => {
  const alphaPriors = new Map<number, number>();
  for (let hundredths = -100; hundredths <= 100; hundredths += 5) {
    alphaPriors.set(hundredths / 100, 1 / 41);
  }
  return new UserLogMARGuessingEngine(alphaPriors, 8, 0.95);
};

describe('LogMARChart', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.stubGlobal('webkitSpeechRecognition', FakeSpeechRecognition);
    vi.stubGlobal('webkitSpeechGrammarList', FakeSpeechGrammarList);
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('ends the test when the letters run out, and reports the interval it got to', () => {
    const onAssessmentComplete = vi.fn();
    const engine = createEngine();
    const { container } = render(
      <LogMARChart
        guessingEngine={engine}
        currentEye="left"
        calibrationData={{ pixelsPerCm: 50 }}
        viewingConfiguration={{ id: 'test', name: 'test', distanceCentimeters: 400 }}
        onAssessmentComplete={onAssessmentComplete}
      />
    );

    // Getting every third letter wrong, whatever its size, keeps the interval from ever reaching its target
    let lettersAnswered = 0;
    while (onAssessmentComplete.mock.calls.length === 0 && lettersAnswered < 100) {
      const letter = container.querySelector('.letter.current [data-orientation]')!;
      const orientation = letter.getAttribute('data-orientation')!;
      const wrongAnswer = orientation === 'NORTH' ? 'SOUTH' : 'NORTH';
      lettersAnswered++;
      say(lettersAnswered % 3 === 0 ? wrongAnswer : orientation);
      act(() => vi.runAllTimers());
    }

    const { guessedLogMAR, beta, intervalLowerBound, intervalUpperBound } =
      engine.guessUserLogMAR();
    expect(intervalUpperBound - intervalLowerBound).toBeGreaterThan(
      TARGET_CONFIDENCE_INTERVAL_WIDTH
    );
    expect(engine.getAnswers().map(answer => answer.isCorrect)).toEqual(
      Array.from({ length: MAXIMUM_LETTERS_PER_EYE }, (_, idx) => (idx + 1) % 3 !== 0)
    );
    expect(onAssessmentComplete).toHaveBeenCalledExactlyOnceWith({
      logMARScore: guessedLogMAR,
      intervalLowerBound,
      intervalUpperBound,
      slopePerLogMAR: beta,
      letterAnswers: engine.getAnswers(),
      correctLetters: 20,
      totalLetters: MAXIMUM_LETTERS_PER_EYE,
      attemptedLetters: MAXIMUM_LETTERS_PER_EYE,
    });
  });
});
