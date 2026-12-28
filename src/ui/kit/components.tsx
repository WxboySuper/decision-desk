import type { ButtonHTMLAttributes, ReactNode } from 'react';
import './kit.css';

/** Top bar with three slots: start (brand), middle (tabs or status), end (actions). */
export function AppTopBar({ label, start, middle, end }: { label: string; start?: ReactNode; middle?: ReactNode; end?: ReactNode }) {
  return <header className="kit-topbar" aria-label={label}>
    {start && <div className="kit-topbar-start">{start}</div>}
    {middle && <div className="kit-topbar-middle">{middle}</div>}
    {end && <div className="kit-topbar-end">{end}</div>}
  </header>;
}

/** Card with an optional title and actions. */
export function Panel({ title, actions, children, className = '' }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  return <section className={`kit-panel ${className}`.trim()}>
    {(title || actions) && <div className="kit-panel-head">{title && <h2 className="kit-panel-title">{title}</h2>}{actions}</div>}
    {children}
  </section>;
}

export type PillTab<T extends string> = { id: T; label: string; count?: number };

/** Pill-shaped tabs. Arrow keys are left to the caller; each tab is a real button with aria-selected. */
export function PillTabs<T extends string>({ label, tabs, value, onChange }: { label: string; tabs: PillTab<T>[]; value: T; onChange: (id: T) => void }) {
  return <div className="kit-pill-tabs" role="tablist" aria-label={label}>
    {tabs.map(tab => <button key={tab.id} role="tab" type="button" className="kit-pill-tab" aria-selected={tab.id === value} onClick={() => onChange(tab.id)}>
      {tab.label}{tab.count !== undefined && <span className="kit-pill-tab-count">{tab.count}</span>}
    </button>)}
  </div>;
}

export type KitButtonVariant = 'default' | 'primary' | 'ghost' | 'danger' | 'call';

export function KitButton({ variant = 'default', className = '', ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: KitButtonVariant }) {
  const variantClass = variant === 'default' ? '' : ` kit-btn-${variant}`;
  return <button type="button" {...rest} className={`kit-btn${variantClass} ${className}`.trim()} />;
}

/** Bottom dock for the call buttons. The race's call controls go inside. */
export function CallDock({ label, children }: { label: string; children: ReactNode }) {
  return <footer className="kit-call-dock" aria-label={label}>
    <span className="kit-call-dock-label">{label}</span>
    {children}
  </footer>;
}
