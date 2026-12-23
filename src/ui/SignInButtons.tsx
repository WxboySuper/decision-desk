import { useState } from 'react';
import { signInUrl } from './cloud';
import { hasTauriShell, publicOrigin } from './desktop';
import { openExternal, startDesktopSignIn } from './desktop-auth';

/** Provider buttons: plain links on the website; in the desktop app they open the system browser. */
export function SignInButtons({ providers }: { providers: ('github' | 'google')[] }) {
  const desktop = hasTauriShell();
  const [note, setNote] = useState('');
  const start = (p: 'github' | 'google') => startDesktopSignIn(p).then(
    () => setNote('Finish signing in in your browser, then come back here.'),
    () => setNote('Could not open your browser. Try again.'),
  );
  return (
    <>
      {providers.map(p => {
        const text = `Sign in with ${p === 'google' ? 'Google' : 'GitHub'}`;
        return desktop
          ? <button key={p} type="button" className="btn primary" onClick={() => void start(p)}>{text}</button>
          : <a key={p} className="btn primary" href={signInUrl(p)}>{text}</a>;
      })}
      {note && <span className="small" role="status">{note}</span>}
    </>
  );
}

/** Terms and privacy links. The desktop app has no tabs, so they open in the system browser. */
export function LegalLink({ path, children }: { path: '/terms' | '/privacy'; children: string }) {
  return (
    <a href={path} target="_blank" rel="noreferrer" onClick={e => {
      if (!hasTauriShell()) return;
      e.preventDefault();
      void openExternal(`${publicOrigin()}${path}`);
    }}>{children}</a>
  );
}
