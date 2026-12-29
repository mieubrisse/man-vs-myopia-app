import React, { useEffect } from 'react';
import './AssessmentResultsScreen.css';
import TestCard from '../TestCard.tsx';
import type { LuxDevice, VisionTest } from '../../lib/EyeDataStorage.ts';
import { HomeLinkButton } from '../buttons/HomeLinkButton.tsx';
import Button from '../buttons/Button.tsx';
import Callout from '../helpers/Callout.tsx';
import Card from '../layout/Card.tsx';
import type { CalibrationData, SaveStatus, ViewingConfiguration } from './types.ts';
import PageLayout from '../layout/PageLayout.tsx';

interface AssessmentResultsScreenProps {
  visionTest: VisionTest;
  saveStatus: SaveStatus;
  onRetrySave: () => void;
  viewingConfiguration: ViewingConfiguration;
  calibrationData: CalibrationData;
  luxDevice: LuxDevice | null;
  luxMeasurement: number | null;
}

const AssessmentResultsScreen: React.FC<AssessmentResultsScreenProps> = ({
  visionTest,
  saveStatus,
  onRetrySave,
  viewingConfiguration,
  calibrationData,
  luxDevice,
  luxMeasurement,
}) => {
  // Until it is saved, this page holds the only copy of the test
  useEffect(() => {
    if (saveStatus === 'saved') return;
    const askBeforeLeaving = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', askBeforeLeaving);
    return () => window.removeEventListener('beforeunload', askBeforeLeaving);
  }, [saveStatus]);

  return (
    <PageLayout showNavbar={false}>
      <Card className="results-container">
        <div className="results-header">
          <h1>Assessment Complete</h1>
          <p className="results-description">
            Your LogMAR vision assessment results for both eyes are below.
          </p>
        </div>

        <div role="status">
          {saveStatus === 'saving' && <Callout>Saving this assessment…</Callout>}
          {saveStatus === 'saved' && (
            <Callout type="success">This assessment is saved in your results.</Callout>
          )}
        </div>
        {saveStatus === 'failed' && (
          <div role="alert">
            <Callout type="error">
              <p className="save-failed-message">
                <strong>This assessment was not saved.</strong> Check your internet connection and
                try again. If you leave this page first, the assessment is lost.
              </p>
              <Button variant="primary" onClick={onRetrySave}>
                Try saving again
              </Button>
            </Callout>
          </div>
        )}

        <div className="results-content">
          <TestCard
            leftEye={visionTest.leftEye}
            rightEye={visionTest.rightEye}
            viewingConfigurationName={viewingConfiguration?.name}
            distanceCentimeters={viewingConfiguration?.distanceCentimeters}
            pixelsPerCm={calibrationData?.pixelsPerCm}
            luxMeasurement={luxMeasurement}
            luxDevice={luxDevice?.deviceName}
            notes={visionTest.notes}
            className="single-result"
          />
        </div>

        {saveStatus !== 'saving' && <HomeLinkButton />}
      </Card>
    </PageLayout>
  );
};

export default AssessmentResultsScreen;
