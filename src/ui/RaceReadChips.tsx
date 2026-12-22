import type { ReadChip } from './race-read';

/** The plain-fact chips for one race row. Each chip's reason is on hover (title) and in its accessible name. */
export function RaceReadChips({ chips }: { chips: readonly ReadChip[] }) {
  if (chips.length === 0) return null;
  return <span className="race-read-chips">
    {chips.map(chip => <span key={chip.key} className={`race-read-chip tone-${chip.tone}`} title={chip.reason} data-read={chip.key}>{chip.label}</span>)}
  </span>;
}
