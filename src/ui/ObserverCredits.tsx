import { useState } from 'react';
import { AccessibleDialog } from './AccessibleDialog';

/** Audio attribution for third-party recordings used by the observer broadcast. */
export function ObserverCredits() {
  const [open, setOpen] = useState(false);
  return <span className="observer-credits">
    <button type="button" className="btn ghost" aria-expanded={open} aria-label="Audio credits" title="Audio credits" onClick={() => setOpen(value => !value)}>ⓘ</button>
    {open && <AccessibleDialog className="observer-credits-panel" ariaLabel="Audio credits" onClose={() => setOpen(false)} lockScroll={false}>
      <button type="button" className="btn ghost observer-credits-close" aria-label="Close credits" onClick={() => setOpen(false)}>×</button>
      <h3>Audio credits</h3>
      <p>Mini news jingle by code_box, CC0, <a href="https://freesound.org/people/code_box/sounds/670625/" target="_blank" rel="noreferrer">Freesound 670625</a> (HQ preview encode).</p>
      <p>News End Signature by mansardian, CC BY 4.0, <a href="https://freesound.org/people/mansardian/sounds/61322/" target="_blank" rel="noreferrer">Freesound 61322</a> (HQ preview encode).</p>
      <p>Race call A by Thejack288, CC0, <a href="https://freesound.org/people/Thejack288/sounds/156060/" target="_blank" rel="noreferrer">Freesound 156060</a> (HQ preview encode).</p>
      <p>Pres 270 orchestral news jingle by Jay_You, CC BY 4.0, <a href="https://freesound.org/people/Jay_You/sounds/460424/" target="_blank" rel="noreferrer">Freesound 460424</a> (HQ preview encode).</p>
      <p>Cheesy morning news tune by Tuben, CC0, <a href="https://freesound.org/people/Tuben/sounds/272044/" target="_blank" rel="noreferrer">Freesound 272044</a> (HQ preview encode).</p>
      <p>Breaking News Intro by LulSayer, CC BY 4.0, <a href="https://freesound.org/people/LulSayer/sounds/725056/" target="_blank" rel="noreferrer">Freesound 725056</a> (HQ preview encode).</p>
      <p>Beyond the Clouds by Matthew Pablo, CC BY 3.0, <a href="https://opengameart.org/content/epic-news-theme-beyond-the-clouds-v2" target="_blank" rel="noreferrer">OpenGameArt</a>.</p>
      <p>Miami Viceroy and Tech Live by Kevin MacLeod, CC BY 4.0, <a href="https://incompetech.com" target="_blank" rel="noreferrer">incompetech.com</a>.</p>
      <p>Food and Drug, Float and Fly, and Smooth Science Groove by outerandeventhorizon (CC0); menu loop by its-slava (CC BY 4.0); news beat by HoBoTrails (CC0); sport news by Luis Humanoide (CC BY 4.0); Unpretentious Reveal by Sondre Drakensson (CC0). Freesound files are HQ preview encodes. Sources and links are in <code>public/audio/music/CREDITS.md</code>.</p>
      <p>Orchestral samples: FluidR3 GM SoundFont by Frank Wen via <a href="https://github.com/gleitz/midi-js-soundfonts" target="_blank" rel="noreferrer">MIDI.js Soundfonts</a>, CC BY 3.0 US.</p>
    </AccessibleDialog>}
  </span>;
}
