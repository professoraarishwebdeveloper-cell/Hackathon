export interface AdapterEvent {
  officialUrl: string;
  canonicalUrl: string;
  name: string;
  organiser: string;
  startDate: string | null;
  submissionDeadline: string | null;
  format: 'online' | 'in-person';
  location: string;
  prizeText: string;
  prizeAmount: number | null;
  participantCount: number | null;
  categories: string[];
  summary: string;
  source: string;
}

export interface SyncSourceDiagnostic {
  source: string;
  url: string;
  status: 'ok' | 'skipped_robots' | 'skipped_optional' | 'empty' | 'error';
  count: number;
  message: string;
  checkedAt: string;
}

export interface SourceFetchResult {
  events: AdapterEvent[];
  diag: SyncSourceDiagnostic;
}

export interface HackathonSourceAdapter {
  readonly name: string;
  readonly required: boolean;
  fetch(): Promise<SourceFetchResult>;
}
