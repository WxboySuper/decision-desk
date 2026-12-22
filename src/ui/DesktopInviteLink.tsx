import { useState } from 'react';
import { hasTauriShell } from './desktop';
import { deepLinkForInvite, type InviteTarget } from './desktop-invite';

/** Optional web-page link that tries the installed desktop app without navigating this page away.
 *  Opening in a new tab keeps the browser invite usable when the app is not installed. */
export function OpenInApp({ invite, corner = false }: { invite: InviteTarget; corner?: boolean }) {
  const [closed, setClosed] = useState(false);
  if (closed || hasTauriShell()) return null;
  const href = deepLinkForInvite(invite);
  return <p className={'open-in-app' + (corner ? ' open-in-app-corner' : '')}>
    <a className="btn" href={href} target="_blank" rel="noopener noreferrer">Open in app</a>
    {corner && <button type="button" className="btn" aria-label="Hide Open in app" onClick={() => setClosed(true)}>×</button>}
    {!corner && <span className="small">No app? Keep using this page.</span>}
  </p>;
}
