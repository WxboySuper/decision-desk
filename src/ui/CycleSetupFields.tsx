import type { CycleOptions } from '../sim/types';
import { Segmented } from './SetupControls';

const NEWS: { id: CycleOptions['newsLevel']; label: string; sub: string }[] = [
  { id: 'minimal', label: 'Minimal', sub: 'Only dropouts and the endorsements they make.' },
  { id: 'normal', label: 'Normal', sub: 'Plus momentum shifts and polling movement.' },
  { id: 'rich', label: 'Rich', sub: 'Everything, including debates and controversies. Flavor only: it never changes a result.' },
];
export const defaultCycleOptions = (): CycleOptions => ({ version: 1, parties: ['D', 'R'], newsLevel: 'normal' });

export function CycleSetupFields({ value, onChange }: { value: CycleOptions; onChange: (value: CycleOptions) => void }) {
  const both = value.parties.length === 2;
  const choice: 'both' | 'D' | 'R' = both ? 'both' : value.parties[0];
  const news = NEWS.find(n => n.id === value.newsLevel)!;
  return <section className="primary-setup-fields cycle-setup-fields" aria-label="Election cycle">
    <span className="ds-label">Nomination races</span>
    <Segmented label="Nomination races" value={choice} onChange={v => onChange({ ...value, parties: v === 'both' ? ['D', 'R'] : [v] })} options={[{ id: 'both' as const, label: 'Both parties' }, { id: 'D' as const, label: 'Democratic only' }, { id: 'R' as const, label: 'Republican only' }]}/>
    <p className="desk-field-note">A full cycle: a seeded primary and caucus calendar, delegates, dropouts and endorsements, the conventions, then election night with the nominees. The seed decides the whole cycle.{!both && ' The other party’s nominee is simulated in the background.'}</p>
    <span className="ds-label">Campaign news</span>
    <Segmented label="Campaign news" value={value.newsLevel} onChange={v => onChange({ ...value, newsLevel: v })} options={NEWS}/>
    <p className="desk-field-note">{news.sub}</p>
  </section>;
}
