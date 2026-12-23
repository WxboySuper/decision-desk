import type { CalledChance, RandomOffice, RandomRaceOptions } from './broadcaster-types';

const CALLED_CHOICES: { id: CalledChance; label: string }[] = [
  { id: 'occasional', label: 'Called races: 1 in 5 picks' },
  { id: 'frequent', label: 'Called races: 1 in 3 picks' },
  { id: 'off', label: 'Called races: only if nothing else' },
];
const CLOSE_CHOICES: { id: RandomRaceOptions['closeWithin']; label: string }[] = [
  { id: 0, label: 'Any margin' }, { id: 2, label: 'Close: within 2 pts' }, { id: 5, label: 'Close: within 5 pts' }, { id: 10, label: 'Close: within 10 pts' },
];
const VOTE_CHOICES: { id: RandomRaceOptions['minVoteIn']; label: string }[] = [
  { id: 0, label: 'Any vote in' }, { id: 5, label: '5% in' }, { id: 10, label: '10% in' }, { id: 25, label: '25% in' }, { id: 50, label: '50% in' },
];

/** Filters for a random races playlist item: called-race check-ins, offices, close races and the vote in. Each one
 *  is a preference; the feed widens past it when nothing matches (see broadcaster-autofeed.ts). */
export function RandomRaceFilters({ options, offices, onChange }: {
  options: RandomRaceOptions;
  /** The offices this game has; only these are offered. */
  offices: readonly { id: RandomOffice; label: string }[];
  onChange: (patch: Partial<RandomRaceOptions>) => void;
}) {
  const toggleOffice = (id: RandomOffice) => {
    const on = options.offices.includes(id);
    // Keep at least one office on: an empty list would send every pick to the widened tiers.
    if (on && options.offices.length === 1) return;
    onChange({ offices: offices.map(office => office.id).filter(office => office === id ? !on : options.offices.includes(office)) });
  };
  return <div className="bcr-seg-filters" role="group" aria-label="Random races filters">
    <select aria-label="Called races" value={options.calledChance} onChange={e => onChange({ calledChance: e.target.value as CalledChance })}>
      {CALLED_CHOICES.map(choice => <option key={choice.id} value={choice.id}>{choice.label}</option>)}
    </select>
    <span className="bcr-seg-chips" role="group" aria-label="Offices">
      {offices.map(office => <button key={office.id} type="button" className="bcr-seg-chip" aria-pressed={options.offices.includes(office.id)} onClick={() => toggleOffice(office.id)}>{office.label}</button>)}
    </span>
    <select aria-label="Close races" value={options.closeWithin} onChange={e => onChange({ closeWithin: Number(e.target.value) as RandomRaceOptions['closeWithin'] })}>
      {CLOSE_CHOICES.map(choice => <option key={choice.id} value={choice.id}>{choice.label}</option>)}
    </select>
    <select aria-label="Minimum vote in" value={options.minVoteIn} onChange={e => onChange({ minVoteIn: Number(e.target.value) as RandomRaceOptions['minVoteIn'] })}>
      {VOTE_CHOICES.map(choice => <option key={choice.id} value={choice.id}>{choice.label}</option>)}
    </select>
  </div>;
}
