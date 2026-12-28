import { useId, useState } from 'react';
import { AccessibleDialog } from './AccessibleDialog';
import { WHATS_NEW } from './whats-new';

export function WhatsNewDialog({ onClose }: { onClose: () => void }) {
  const titleId = useId();
  return (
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
}

/** Footer entry on the start screen. */
export function WhatsNewLink() {
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" className="ds-footer-link" onClick={() => setOpen(true)}>What&apos;s new</button>
    {open && <WhatsNewDialog onClose={() => setOpen(false)} />}
  </>;
}
