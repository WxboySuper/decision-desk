import { useEffect, useRef, type ReactNode } from 'react';

/** The right-hand analysis drawer, shared by election night and primary night. */
/** `className` lets a desk restyle its own drawer (the election desk's race panel) without changing the others. */
export function AnalysisDrawer({ label, title, actions, onClose, children, className = '' }: { label: string; title: string; actions?: ReactNode; onClose: () => void; children: ReactNode; className?: string }) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    return () => { if (previous?.isConnected) previous.focus(); };
  }, []);
  return <div className="studio-analysis-shade" onClick={onClose}><aside className={`studio-analysis ${className}`.trim()} role="dialog" aria-modal="true" aria-label={label} ref={ref} tabIndex={-1} onClick={e => e.stopPropagation()} onKeyDown={e => {
    if (e.key === 'Escape') { onClose(); e.preventDefault(); e.stopPropagation(); }
    if (e.key === 'Tab') {
      const els = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex="0"]')).filter(el => el.getClientRects().length);
      const first = els[0], last = els[els.length - 1];
      if (e.shiftKey && (document.activeElement === first || document.activeElement === e.currentTarget)) { e.preventDefault(); last?.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
    }
  }}><div className="studio-analysis-head"><b>{title}</b><div>{actions}<button className="btn" onClick={onClose} aria-label="Close panel">×</button></div></div>{children}</aside></div>;
}
