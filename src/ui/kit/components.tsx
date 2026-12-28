import type { ButtonHTMLAttributes, KeyboardEvent, MouseEvent, ReactNode, Ref } from 'react';

/** Top bar with three slots: start (brand), middle (tabs or status), end (actions). */
export function AppTopBar({ label, start, middle, end, className = '', headerRef, hidden = false }: {
  label: string; start?: ReactNode; middle?: ReactNode; end?: ReactNode; className?: string; headerRef?: Ref<HTMLElement>; hidden?: boolean;
}) {
  return <header ref={headerRef} className={`kit-topbar ${className}`.trim()} aria-label={label} hidden={hidden}>
    {start && <div className="kit-topbar-start">{start}</div>}
    {middle && <div className="kit-topbar-middle">{middle}</div>}
    {end && <div className="kit-topbar-end">{end}</div>}
  </header>;
}

/** A row under the top bar that holds the pill tabs on the left and secondary tools on the right. */
export function TabBar({ label, start, end }: { label: string; start?: ReactNode; end?: ReactNode }) {
  return <nav className="kit-tabbar" aria-label={label}>
    {start && <div className="kit-tabbar-start">{start}</div>}
    {end && <div className="kit-tabbar-end">{end}</div>}
  </nav>;
}

/** Card with an optional title and actions. */
export function Panel({ title, actions, children, className = '' }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  return <section className={`kit-panel ${className}`.trim()}>
    {(title || actions) && <div className="kit-panel-head">{title && <h2 className="kit-panel-title">{title}</h2>}{actions}</div>}
    {children}
  </section>;
}

export type PillTab<T extends string> = { id: T; label: string; count?: number; title?: string };

/**
 * The tab that Arrow keys, Home and End move to, or null when the key does nothing here. Left and right wrap around.
 * Pure so the keyboard rule can be tested without a DOM.
 */
export function nextPillTabId<T extends string>(tabs: readonly PillTab<T>[], value: T, key: string): T | null {
  const index = tabs.findIndex(tab => tab.id === value);
  if (index < 0 || tabs.length === 0) return null;
  if (key === 'ArrowRight') return tabs[(index + 1) % tabs.length].id;
  if (key === 'ArrowLeft') return tabs[(index - 1 + tabs.length) % tabs.length].id;
  if (key === 'Home') return tabs[0].id;
  if (key === 'End') return tabs[tabs.length - 1].id;
  return null;
}

/** Pill-shaped tabs. Each tab is a button with role "tab"; arrow keys select the next or previous tab, as the ARIA tab pattern asks. */
export function PillTabs<T extends string>({ label, tabs, value, onChange }: { label: string; tabs: PillTab<T>[]; value: T; onChange: (id: T) => void }) {
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const next = nextPillTabId(tabs, value, event.key);
    if (next === null) return;
    event.preventDefault();
    onChange(next);
    event.currentTarget.querySelector<HTMLElement>(`[data-tab-id="${next}"]`)?.focus();
  };
  // Roving tabindex: only the selected tab is in the Tab order (the first one when nothing matches the value).
  const focusable = tabs.some(tab => tab.id === value) ? value : tabs[0]?.id;
  return <div className="kit-pill-tabs" role="tablist" aria-label={label} onKeyDown={onKeyDown}>
    {tabs.map(tab => <button key={tab.id} role="tab" type="button" data-tab-id={tab.id} title={tab.title} className="kit-pill-tab" aria-selected={tab.id === value} tabIndex={tab.id === focusable ? 0 : -1} onClick={() => onChange(tab.id)}>
      {tab.label}{tab.count !== undefined && <span className="kit-pill-tab-count">{tab.count}</span>}
    </button>)}
  </div>;
}

export type KitButtonVariant = 'default' | 'primary' | 'ghost' | 'danger' | 'call';

export function KitButton({ variant = 'default', className = '', ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: KitButtonVariant }) {
  const variantClass = variant === 'default' ? '' : ` kit-btn-${variant}`;
  return <button type="button" {...rest} className={`kit-btn${variantClass} ${className}`.trim()} />;
}

/**
 * The one container for turn recaps, the night report and the shared reports. The header carries a kicker, the title,
 * an optional subtitle and a close control; the body scrolls with the card; the footer holds the status line and the
 * actions and stays pinned to the bottom. The content inside stays with each report.
 */
export function ReportCard({ kicker, title, titleId, subtitle, close, footer, className = '', onClick, children }: {
  kicker?: ReactNode; title: ReactNode; titleId: string; subtitle?: ReactNode; close?: ReactNode; footer?: ReactNode;
  className?: string; onClick?: (event: MouseEvent<HTMLElement>) => void; children: ReactNode;
}) {
  return <section className={`modalcard kit-report ${className}`.trim()} onClick={onClick}>
    <header className="kit-report-head">
      <div className="kit-report-titles">
        {kicker && <span className="kit-report-kicker">{kicker}</span>}
        <h2 id={titleId}>{title}</h2>
        {subtitle && <p className="kit-report-sub">{subtitle}</p>}
      </div>
      {close}
    </header>
    <div className="kit-report-body">{children}</div>
    {footer && <footer className="kit-report-foot">{footer}</footer>}
  </section>;
}

/** Bottom dock for the call buttons. The race's call controls go inside; the body takes the remaining width. */
export function CallDock({ label, children }: { label: string; children: ReactNode }) {
  return <footer className="kit-call-dock" aria-label={label}>
    <span className="kit-call-dock-label">{label}</span>
    <div className="kit-call-dock-body">{children}</div>
  </footer>;
}
