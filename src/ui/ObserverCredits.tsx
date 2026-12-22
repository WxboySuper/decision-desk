import { useState } from 'react';
import { AccessibleDialog } from './AccessibleDialog';

/** Attribution for the observer broadcast's audio (required by the licenses; also in README.md and public/audio). */
export function ObserverCredits() {
  const [open, setOpen] = useState(false);
  return <span className="observer-credits">
    <button type="button" className="btn ghost" aria-expanded={open} aria-label="Audio credits" title="Audio credits" onClick={() => setOpen(value => !value)}>ⓘ</button>
    {open && <AccessibleDialog className="observer-credits-panel" ariaLabel="Audio credits" onClose={() => setOpen(false)} lockScroll={false}>
      <button type="button" className="btn ghost observer-credits-close" aria-label="Close credits" onClick={() => setOpen(false)}>×</button>
      <h3>Audio credits</h3>
      <p><b>News Theme</b> and <b>Dangerous</b> by Kevin MacLeod (<a href="https://incompetech.com" target="_blank" rel="noreferrer">incompetech.com</a>)<br />
        Licensed under Creative Commons: By Attribution 4.0 License<br />
        <a href="http://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">http://creativecommons.org/licenses/by/4.0/</a></p>
      <p>Brass, string, flute, tuba and timpani cues use samples of the FluidR3 GM SoundFont by Frank Wen, via the
        <a href="https://github.com/gleitz/midi-js-soundfonts" target="_blank" rel="noreferrer"> MIDI.js Soundfonts</a> project, licensed under
        <a href="https://creativecommons.org/licenses/by/3.0/us/" target="_blank" rel="noreferrer"> Creative Commons: By Attribution 3.0</a>.</p>
    </AccessibleDialog>}
  </span>;
}
