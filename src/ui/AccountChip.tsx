import { useEffect, useRef, useState } from 'react';
import { currentMe, refreshMe, signOut, useMe } from './cloud';
import { LegalLink, SignInButtons } from './SignInButtons';

const label = (p: string) => (p === 'google' ? 'Google' : 'GitHub');

/**
 * Small, always-visible account control. Hidden when the server has no sign-in configured, so guests and
 * unconfigured deployments see nothing. Sync itself lives in the save dialog (`onOpenSaves`).
 */
export function AccountChip({ onOpenSaves, className = '' }: { onOpenSaves?: () => void; className?: string }) {
  const { me } = useMe();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { if (!currentMe()) void refreshMe(); }, []);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', esc); };
  }, [open]);
  if (!me?.available && !me?.signedIn) return null;
  const signedIn = !!me.signedIn;
  return (
    <div className={`account-chip ${className}`.trim()} ref={box}>
      <button type="button" className="btn" aria-expanded={open} aria-haspopup="true" onClick={() => setOpen(v => !v)}>
        {signedIn ? <>{me.avatar ? <img src={me.avatar} alt="" width={20} height={20} style={{ borderRadius: '50%', verticalAlign: 'middle', marginRight: 6 }} /> : '☁ '}{me.name}</> : 'Sign in'}
      </button>
      {open && (
        <div className="menu" role="menu" style={{ right: 0, left: 'auto', width: 250, gap: 8 }}>
          {signedIn ? (
            <>
              <b>Signed in via {label(me.provider ?? '')}</b>
              <span className="muted small">Your saves and portraits sync across your devices.</span>
              {onOpenSaves && <button type="button" className="btn primary" onClick={() => { setOpen(false); onOpenSaves(); }}>☁ Cloud saves & sync</button>}
              <button type="button" className="btn ghost" onClick={() => { setOpen(false); void signOut(); }}>Sign out</button>
            </>
          ) : (
            <>
              <b>Sign in to sync across devices</b>
              <SignInButtons providers={me.providers ?? ['github']} />
              <span className="muted small">Optional. No password. See the <LegalLink path="/terms">Terms</LegalLink> and <LegalLink path="/privacy">Privacy Policy</LegalLink>.</span>
            </>
          )}
        </div>
      )}
    </div>
  );
}
