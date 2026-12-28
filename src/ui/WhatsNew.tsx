import { useId, useState } from 'react';
import { createPortal } from 'react-dom';
import { AccessibleDialog } from './AccessibleDialog';
import { WHATS_NEW } from './whats-new';

export function WhatsNewDialog({ onClose }: { onClose: () => void }) {
  const titleId = useId();
  // Portalled: the opening link sits in the setup footer, whose tiny spaced-out text would be inherited.
  const dialog = (
    <AccessibleDialog className="modal kit-theme" ariaLabelledBy={titleId} onClose={onClose} onClick={onClose}>
      <div className="modalcard" onClick={(e) => e.stopPropagation()}>
        <div className="mhead"><h2 id={titleId}>What&apos;s new</h2></div>
        {WHATS_NEW.map((group) => (
          <section key={group.title}>
            <h3>{group.title}</h3>
            <ul>{group.items.map((item) => <li key={item}>{item}</li>)}</ul>
          </section>
        ))}
        <div className="mfoot"><span /><button type="button" className="btn" onClick={onClose}>Close</button></div>
      </div>
    </AccessibleDialog>
  );
  // Server rendering (tests) has no body to portal into.
  return typeof document === 'undefined' ? dialog : createPortal(dialog, document.body);
}

/** Footer entry on the start screen. */
export function WhatsNewLink() {
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" className="ds-footer-link" onClick={() => setOpen(true)}>What&apos;s new</button>
    {open && <WhatsNewDialog onClose={() => setOpen(false)} />}
  </>;
}
