import type { CameFrom, SentBy } from '@shared/clientSources';

/** The answers to "Where did they come from?" and "Who sent them?" while they are filled in. */
export interface CameFromValue {
  cameFrom: CameFrom;
  sentBy: SentBy;
  sentByClientName: string | null;
  /** "Add a new one…" is open, with this typed in it. Left out when it is closed. */
  typedSource?: string;
}

/** Nothing answered: a new client starts like this. */
export const NO_CAME_FROM: CameFromValue = {
  cameFrom: { channel: null, source_id: null },
  sentBy: { person_id: null, name: null },
  sentByClientName: null,
};
