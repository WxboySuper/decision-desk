import { Fragment, type ReactNode } from 'react';

/**
 * One block of the race panel. `applies` decides whether it shows for a given race (a section hides only when it
 * cannot apply). Sections render in list order. Text fields may depend on the context, e.g. the title of a race kind.
 */
export type RacePanelSection<Ctx> = {
  id: string;
  title: string | ((ctx: Ctx) => string);
  hint?: string | ((ctx: Ctx) => string);
  applies: (ctx: Ctx) => boolean;
  /** Default true: a `<details>` block with a title and hint. False renders the body directly (candidates, calls, ...). */
  collapsible?: boolean;
  render: (ctx: Ctx) => ReactNode;
};

export function sectionText<Ctx>(value: string | ((ctx: Ctx) => string) | undefined, ctx: Ctx): string | undefined {
  return typeof value === 'function' ? value(ctx) : value;
}

/** The sections that show for this context, in order. Used by RacePanel and by the registry tests. */
export function visibleRacePanelSections<Ctx>(sections: readonly RacePanelSection<Ctx>[], ctx: Ctx): RacePanelSection<Ctx>[] {
  return sections.filter(section => section.applies(ctx));
}

/** The collapsible block used by every race panel section (same markup the race analysis always had). */
export function CollapsibleSection({ label, hint, children }: { label: string; hint: string; children: ReactNode }) {
  return <details className="race-section">
    <summary onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') event.stopPropagation(); }}>
      <span>{label}</span><small>{hint}</small>
    </summary>
    <div className="race-section-body">{children}</div>
  </details>;
}

/**
 * The race panel body: a header slot, then every visible section in order. `resetKey` (the race id) remounts the
 * sections when the race changes, so each race starts with its own open or closed state.
 */
export function RacePanel<Ctx>({ ctx, resetKey, sections, header }: { ctx: Ctx; resetKey: string; sections: readonly RacePanelSection<Ctx>[]; header?: ReactNode }) {
  return <div className="detail race-detail">
    {header}
    {visibleRacePanelSections(sections, ctx).map(section => {
      const key = `${section.id}-${resetKey}`;
      if (section.collapsible === false) return <Fragment key={key}>{section.render(ctx)}</Fragment>;
      return <CollapsibleSection key={key} label={sectionText(section.title, ctx) ?? ''} hint={sectionText(section.hint, ctx) ?? ''}>{section.render(ctx)}</CollapsibleSection>;
    })}
  </div>;
}
