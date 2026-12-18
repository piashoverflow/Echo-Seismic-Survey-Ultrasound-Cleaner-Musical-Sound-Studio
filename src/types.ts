export type Language = 'bn' | 'en';

export type ModuleId = 'echo' | 'applications' | 'musical';

export type EchoScenario = 'cliff' | 'twinWalls' | 'well' | 'car';
export type CarDirection = 'toward' | 'away';

export type AppViewMode = 'seismic' | 'ultrasound';
export type CleanerObject = 'gear' | 'scalpel';

export type SoundMode = 'musical' | 'noise';
export type InstrumentPreset = 'tuningFork' | 'flute' | 'violin';

export interface DecibelPreset {
  id: string;
  db: number;
  mode: SoundMode;
  labelBn: string;
  labelEn: string;
}
