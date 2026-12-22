import { createContext, useContext } from 'react';
import type { Contest } from '../sim/types';
import { partyOf, type PrimaryParty } from '../shared/primary-schedule';

export { partyOf, inParty, type PrimaryParty } from '../shared/primary-schedule';
export const PrimaryPartyContext = createContext<PrimaryParty | undefined>(undefined);
export const usePrimaryParty = () => useContext(PrimaryPartyContext);
export const partyLabel = (party?: PrimaryParty) => party === 'D' ? 'Democratic' : party === 'R' ? 'Republican' : '';
/** Which party a primary belongs to, including legacy single-party seasons whose contest has no cycle metadata. */
export function contestParty(contest?: Contest): PrimaryParty | undefined {
  if (!contest?.primary) return undefined;
  const direct = partyOf(contest);
  if (direct) return direct;
  const candidateParty = contest.cands.find(candidate => candidate.party === 'D' || candidate.party === 'R')?.party;
  return candidateParty === 'D' || candidateParty === 'R' ? candidateParty : undefined;
}
