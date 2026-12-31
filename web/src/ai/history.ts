import type { Suggestion } from './layout';

/** What AI made for a design so far; stays on this device. */
export interface AiHistory {
  designId: string;
  /** Newest first. */
  rounds: Suggestion[][];
  pictures: { id: string; kind: 'background' | 'illustration' }[];
}
