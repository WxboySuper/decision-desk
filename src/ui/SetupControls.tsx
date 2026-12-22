/** One-click choice among a few options, used on the start screen in place of a dropdown. */
export function Segmented<T extends string | number>({ label, value, options, onChange, small }: { label: string; value: T; options: { id: T; label: string; disabled?: boolean; title?: string }[]; onChange: (id: T) => void; small?: boolean }) {
  return <div className={'ds-seg' + (small ? ' ds-seg-small' : '')} role="radiogroup" aria-label={label}>
    {options.map(o => <button key={String(o.id)} type="button" role="radio" aria-checked={o.id === value} className={o.id === value ? 'on' : ''} disabled={o.disabled} title={o.title} onClick={() => onChange(o.id)}>{o.label}</button>)}
  </div>;
}
