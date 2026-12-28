import './ui/election-bulletins.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './ui/styles.css';
import App from './ui/App';
import { LegalGate } from './ui/LegalGate';
import { LazyBoundary } from './ui/lazy-screens';
import './ui/desk-theme.css';
import './ui/dark-mode.css';
import './ui/maps.css';
import './ui/lab.css';
import './ui/contingent.css';
import './ui/tutorial.css';
import './ui/broadcast.css';
import './ui/chamber.css';
import './ui/house-graphic.css';
import './ui/presidential-totals.css';
import './ui/call-graphic.css';
import './ui/state-call-projection.css';
import './ui/presidential-projection.css';
import { initTheme } from './ui/ThemeToggle';
import { installDesktopDeepLinks } from './ui/desktop-deep-link';
import { installDesktopFullscreenShortcut } from './ui/desktop';
import { LocalMusicPanel } from './ui/LocalMusicPanel';
import { DesktopUpdates } from './ui/DesktopUpdates';
import './ui/local-music.css';
import './ui/desktop-updates.css';
import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-500.css';
import '@fontsource/inter/latin-600.css';
import '@fontsource/inter/latin-700.css';
import '@fontsource/ibm-plex-mono/latin-400.css';
import '@fontsource/ibm-plex-mono/latin-500.css';
import '@fontsource/ibm-plex-mono/latin-600.css';
import '@fontsource/ibm-plex-mono/latin-700.css';
import './ui/studio-command.css';
import './ui/bcr-studio-chrome.css';
import './ui/bcr-studio-maps.css';
import './ui/bcr-studio-chyrons.css';
import './ui/bcr-studio-projections.css';
import './ui/bcr-studio-delegates.css';
import './ui/studio-boards-base.css';
import './ui/studio-boards-primary.css';
import './ui/studio-boards-calls.css';
import './ui/studio-boards-projections.css';
import './ui/onair-race.css';
import './ui/onair-primary.css';
import './ui/onair-cards.css';
import './ui/onair-polish.css';
import './ui/sc-menus-common.css';
import './ui/sc-setup.css';
import './ui/sc-lobby.css';
import './ui/sc-rooms.css';
import './ui/sc-settings.css';
import './ui/sc-tutorial.css';
import './ui/sc-dialogs.css';
import './ui/bcr-shortcuts.css';
// Last on purpose: the light token set for .kit-theme screens must win over the dark defaults of the sheets above.
import './ui/kit/light.css';

initTheme();
installDesktopDeepLinks();
installDesktopFullscreenShortcut();

// The two developer pages (the observer timeline and the score renderer) show no game and store nothing, so they
// skip the first-launch agreement. Everything a player can reach still goes through it.
const params = new URLSearchParams(location.search);
const devPage = params.has('observer-harness') || params.has('observer-audio');

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <LazyBoundary label="Loading…">{devPage ? <App /> : <LegalGate><App /><DesktopUpdates /></LegalGate>}</LazyBoundary>
    <LocalMusicPanel />
  </StrictMode>,
);
