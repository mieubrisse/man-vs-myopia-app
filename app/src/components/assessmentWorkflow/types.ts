export type CalibrationData = {
  pixelsPerCm: number;
};

export type { ViewingConfiguration } from '../../lib/ViewingConfigurationStorage.ts';

/** Whether the finished test has reached the user's stored results */
export type SaveStatus = 'saving' | 'saved' | 'failed';
