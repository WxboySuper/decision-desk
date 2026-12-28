import { useState, type ReactNode } from 'react';

/** Bump with the effective date of docs/legal/*.md whenever the Terms or Privacy Policy change materially. */
export const LEGAL_VERSION = '2026-12-21';
export const LEGAL_KEY = 'decision-desk:legal-accepted';

type Store = Pick<Storage, 'getItem' | 'setItem'>;
export function hasAccepted(store: Store | null, version = LEGAL_VERSION): boolean {
  try {
    const raw = store?.getItem(LEGAL_KEY);
    return !!raw && (JSON.parse(raw) as { version?: string }).version === version;
  } catch { return false; }
}
export function recordAcceptance(store: Store | null, version = LEGAL_VERSION, now = new Date()): void {
  try { store?.setItem(LEGAL_KEY, JSON.stringify({ version, at: now.toISOString() })); } catch { /* accepted for this visit only */ }
}
const browserStore = (): Store | null => { try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; } };

/**
 * Shows the Terms/Privacy agreement before the app loads, once per version. The app is not rendered until the
 * player agrees, so nothing runs before consent. If storage is unavailable the screen appears on every visit.
 */
export function LegalGate({ children }: { children: ReactNode }) {
  const [accepted, setAccepted] = useState(() => hasAccepted(browserStore()));
  const [checked, setChecked] = useState(false);
  if (accepted) return <>{children}</>;
  return (
    <div className="modal legal-gate kit-theme" role="dialog" aria-modal="true" aria-labelledby="legal-gate-title" style={{ zIndex: 1000 }}>
      <div className="modalcard" style={{ maxWidth: 520 }}>
        <h2 id="legal-gate-title">Welcome to Decision Desk</h2>
        <p>Decision Desk is a free election-night game with fictional candidates. Before you play, please review how it works and what it stores.</p>
        <p className="small">
          <a href="/terms" target="_blank" rel="noreferrer">Terms of Service</a> · <a href="/privacy" target="_blank" rel="noreferrer">Privacy Policy</a>
        </p>
        <label style={{ display: 'flex', gap: 10, alignItems: 'flex-start', margin: '14px 0' }}>
          <input type="checkbox" checked={checked} onChange={e => setChecked(e.target.checked)} style={{ marginTop: 4 }} />
          <span>I am at least 13 years old, and I agree to the Terms of Service and the Privacy Policy.</span>
        </label>
        <div className="mfoot">
          <button className="btn primary" disabled={!checked} onClick={() => { recordAcceptance(browserStore()); setAccepted(true); }}>
            Agree and continue
          </button>
        </div>
      </div>
    </div>
  );
}
