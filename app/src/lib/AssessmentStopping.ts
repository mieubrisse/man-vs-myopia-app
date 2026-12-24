/*
WHAT CHATGPT HAS TO SAY ABOUT LOGMAR CONFIDENCE INTERVALS:

Because the natural repeatability floor of a paper ETDRS is already ± 0.15 logMAR, any algorithm that
tightens the credible interval width to ≤ 0.10 logMAR is unequivocally more precise than standard care.
Going down to ± 0.05 logMAR buys you a factor-of-three margin over the paper chart's noise—very useful for:
•	Detecting modest disease progression early (e.g., −0.08 logMAR change).
•	Reducing sample size in trials that use acuity as an endpoint.
•	Giving home users feedback sensitive enough to see day-to-day fluctuations.

Trade-off rule of thumb
  •	Halving the confidence interval width roughly doubles the number of informative trials once you're below ± 0.10 logMAR.
  •	Below ± 0.03 logMAR the benefit/effort curve flattens; observer variability (blinks, attention) dominates.
*/
export const TARGET_CONFIDENCE_INTERVAL_WIDTH = 0.05;

// The most letters shown to one eye before the test ends, however wide the interval still is. Without it, a user with a
// shallow slope would never finish: in simulation, a slope of 14 per LogMAR takes about 200 letters to reach the target
// width. 30 is the longest test this app had recorded for one eye when it began estimating the slope (2026-12); at that
// length the interval for a slope of 14 is about 0.19 wide.
export const MAXIMUM_LETTERS_PER_EYE = 30;

/** Whether an eye's test is over, judged at the end of a row. */
export function isAssessmentDone(confidenceIntervalWidth: number, lettersShown: number): boolean {
  return (
    confidenceIntervalWidth <= TARGET_CONFIDENCE_INTERVAL_WIDTH ||
    lettersShown >= MAXIMUM_LETTERS_PER_EYE
  );
}

/**
 * How far through its test an eye is, from 0 to 1: whichever is closer of the interval reaching its target width (on a
 * log scale) and the letters running out.
 */
export function calculateAssessmentProgress(
  confidenceIntervalWidth: number,
  initialConfidenceIntervalWidth: number,
  lettersShown: number
): number {
  const precisionProgress =
    Math.log(initialConfidenceIntervalWidth / confidenceIntervalWidth) /
    Math.log(initialConfidenceIntervalWidth / TARGET_CONFIDENCE_INTERVAL_WIDTH);
  const letterProgress = lettersShown / MAXIMUM_LETTERS_PER_EYE;
  return Math.min(1, Math.max(0, precisionProgress, letterProgress));
}
