/** Display contracts for this synthetic reference, not the production sensor schema. */
export type Locale = 'ko' | 'en';

export interface Text {
  ko: string;
  en: string;
}

export type SignalQuality =
  | 'valid'
  | 'usable_with_caution'
  | 'artifact_dominant'
  | 'missing'
  | 'disconnected';

/** Epoch milliseconds. Values describe one derived display target, not raw EEG. */
export interface ChartPoint {
  at: number;
  reference: number | null;
  estimate: number | null;
  low: number | null;
  high: number | null;
  quality: SignalQuality;
}

export interface Series {
  id: string;
  label: Text;
  unit: Text;
  dataOrigin: 'synthetic';
  points: ChartPoint[];
  start?: number;
  end?: number;
}

export interface WindowInterval {
  id: string;
  start: number;
  end: number;
  kind: 'difference' | 'unassessed' | 'observation';
  label: Text;
  reason: Text;
}

export interface LearningResponse {
  id: string;
  at: number;
  text: Text;
  modality: 'task' | 'speech' | 'aac' | 'gesture' | 'none';
  reviewed: boolean;
}

export interface LearningMoment {
  id: string;
  title: Text;
  instruction: {
    original: string;
    language: 'ko';
    translationEn: string;
  };
  tags: Text[];
  start: number;
  end: number;
  responses: LearningResponse[];
  reviewed: boolean;
  revision: number;
}

export interface ContextNote {
  id: string;
  at: number;
  context: 'quiet_play' | 'active_play' | 'task' | 'transition' | 'unknown_context';
  note: string;
}

/** The literal origin prevents a real record being silently passed off as this demo. */
export interface ReferenceDataset {
  dataOrigin: 'synthetic';
  subjectAlias: Text;
  date: string;
  daySeries: Series;
  learningSeries: Series;
  comparisonSeries: Series;
  intervals: WindowInterval[];
  moment: LearningMoment;
  notes: ContextNote[];
}

export type Dataset = ReferenceDataset;

/** A host may replace this source after implementing its own approved API mapping. */
export interface ReferenceRepository {
  load(): Promise<ReferenceDataset>;
  addContext(input: Omit<ContextNote, 'id'>): Promise<ReferenceDataset>;
  updateResponse(
    id: string,
    text: string,
    modality: LearningResponse['modality'],
  ): Promise<ReferenceDataset>;
  confirmObservation(): Promise<ReferenceDataset>;
  reset(): Promise<ReferenceDataset>;
}
