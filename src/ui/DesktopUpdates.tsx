import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { buildInfo } from './build-info';
import { hasTauriShell, getDesktopFullscreen, setDesktopFullscreen, subscribeDesktopFullscreen } from './desktop';
import {
  checkForUpdate,
  installUpdate,
  isBroadcastRoute,
  isOutputRoute,
  loadChannel,
  offlineMessage,
  saveChannel,
  type ChangeGroup,
  type UpdateChannel,
} from './desktop-updater';
import { browserResumeStore, cancelResumeAfterUpdate, stageResumeAfterUpdate } from './resume-after-update';

type UpdateStatus =
  | { kind: 'idle' }
  | { kind: 'checking' }
  | { kind: 'current'; currentVersion?: string }
  | {
      kind: 'available';
      endpoint: string;
      version: string;
      notes?: string;
      changes?: ChangeGroup[];
      changesLoaded?: boolean;
      currentVersion?: string;
    }
  | { kind: 'installing'; version: string }
  | { kind: 'failed'; message: string };

const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;

/** Desktop-only update panel and banner. Checks are silent when offline and installs only when asked. On a broadcast
 *  screen the update is a small notice in the corner (never a modal), and the native output window shows nothing at all.
 *  Before any install the current night is saved and a flag is set, so the restart brings the player back to it. */
export function DesktopUpdates() {
  const supported = useMemo(() => hasTauriShell(), []);
  const search = typeof location !== 'undefined' ? location.search : '';
  const broadcast = isBroadcastRoute(search);
  const output = isOutputRoute(search);
  const [channel, setChannel] = useState<UpdateChannel>(() => loadChannel());
  const [fullscreen, setFullscreen] = useState(false);
  const [open, setOpen] = useState(false);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const [status, setStatus] = useState<UpdateStatus>({ kind: 'idle' });
  const channelRef = useRef(channel);
  channelRef.current = channel;
  const checkSeq = useRef(0);

  const runCheck = useCallback(async (target: UpdateChannel, manual: boolean) => {
    const seq = ++checkSeq.current;
    if (manual) setStatus({ kind: 'checking' });
    const result = await checkForUpdate(target);
    if (seq !== checkSeq.current || channelRef.current !== target) return;
    if (result.status === 'offline') {
      // Automatic checks stay quiet; a check the user asked for says why it failed.
      const message = offlineMessage(result, manual);
      if (message) setStatus({ kind: 'failed', message });
      return;
    }
    if (result.status === 'available' && result.endpoint && result.version) {
      setStatus({
        kind: 'available',
        endpoint: result.endpoint,
        version: result.version,
        notes: result.notes,
        changes: result.changes,
        changesLoaded: result.changesLoaded,
        currentVersion: result.currentVersion,
      });
    } else {
      setStatus({ kind: 'current', currentVersion: result.currentVersion });
    }
  }, []);

  useEffect(() => {
    if (!supported || output) return;
    void runCheck(channel, false);
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') void runCheck(channel, false);
    }, CHECK_INTERVAL_MS);
    return () => {
      clearInterval(timer);
      checkSeq.current++;
    };
  }, [supported, output, channel, runCheck]);

  useEffect(() => {
    if (!supported) return;
    let active = true;
    void getDesktopFullscreen().then((value) => {
      if (active && value !== null) setFullscreen(value);
    });
    const unsubscribe = subscribeDesktopFullscreen((value) => { if (active) setFullscreen(value); });
    return () => { active = false; unsubscribe(); };
  }, [supported]);

  const chooseFullscreen = async (next: boolean) => {
    const value = await setDesktopFullscreen(next);
    if (value !== null) setFullscreen(value);
  };

  const chooseChannel = (next: UpdateChannel) => {
    if (next === channel) return;
    setChannel(next);
    saveChannel(next);
    setDismissed(null);
    setStatus({ kind: 'idle' });
  };

  const install = async () => {
    if (status.kind !== 'available') return;
    const { endpoint, version } = status;
    setStatus({ kind: 'installing', version });
    // Save the night first. If that fails, nothing is installed and the player keeps playing.
    const store = browserResumeStore();
    const staged = await stageResumeAfterUpdate(store);
    if (!staged.ok) {
      setStatus({ kind: 'failed', message: staged.reason });
      return;
    }
    const installed = await installUpdate(endpoint);
    if (!installed) {
      cancelResumeAfterUpdate(store);
      setStatus({ kind: 'failed', message: 'Could not install the update. Your current build is still running.' });
    }
  };

  // Outside a broadcast the banner is a strip of its own: publish its height so the page can make room for it.
  const bannerRef = useRef<HTMLDivElement>(null);
  const strip = supported && !output && !broadcast && status.kind === 'available' && dismissed !== status.version && !open;
  useLayoutEffect(() => {
    const banner = bannerRef.current;
    if (!strip || !banner) return;
    const root = document.documentElement;
    const apply = () => root.style.setProperty('--du-strip', `${banner.offsetHeight}px`);
    apply();
    root.classList.add('du-strip-open');
    const observer = new ResizeObserver(apply);
    observer.observe(banner);
    return () => {
      observer.disconnect();
      root.classList.remove('du-strip-open');
      root.style.removeProperty('--du-strip');
    };
  }, [strip]);

  const later = (version: string) => {
    setDismissed(version);
    setOpen(false);
  };

  if (!supported || output) return null;

  const info = buildInfo();
  const channelLabel = channel === 'dev' ? 'Dev' : 'Stable';
  const showBanner = status.kind === 'available' && dismissed !== status.version && !open;

  return (
    <div className={'du-root' + (broadcast ? ' du-on-air' : ' kit-theme')}>
      {showBanner && (
        <div ref={bannerRef} className={'du-banner' + (broadcast ? ' du-banner-on-air' : '')} role="status">
          <span>
            <b>Desktop update available.</b> Version {status.version} is on the {channelLabel} channel.
          </span>
          <button type="button" className="btn primary" onClick={() => void install()}>Download &amp; install</button>
          <button type="button" className="btn ghost" onClick={() => later(status.version)}>Later</button>
        </div>
      )}
      {open && (
        <section className="du-panel" role="dialog" aria-label="Desktop updates">
          <header>
            <h3>Desktop updates</h3>
            <button type="button" className="btn ghost du-close" aria-label="Close desktop updates" onClick={() => setOpen(false)}>×</button>
          </header>
          <p className="small muted">This build: <span className="du-build">{info.label}</span></p>
          <fieldset className="du-channels">
            <legend>Display</legend>
            <label>
              <input type="checkbox" checked={fullscreen} onChange={(event) => { void chooseFullscreen(event.target.checked); }} />
              Fullscreen <small>F11 toggles this too.</small>
            </label>
          </fieldset>
          <fieldset className="du-channels">
            <legend>Update channel</legend>
            <label>
              <input type="radio" name="du-channel" value="stable" checked={channel === 'stable'} onChange={() => chooseChannel('stable')} />
              Stable <small>Full releases.</small>
            </label>
            <label>
              <input type="radio" name="du-channel" value="dev" checked={channel === 'dev'} onChange={() => chooseChannel('dev')} />
              Dev <small>Pre-release builds from main.</small>
            </label>
          </fieldset>
          {status.kind === 'checking' && <p className="small muted" role="status">Checking for updates…</p>}
          {status.kind === 'current' && (
            <p className="small muted" role="status">
              You’re up to date{status.currentVersion ? ` (v${status.currentVersion})` : ''}.
            </p>
          )}
          {status.kind === 'available' && (
            <div className="du-available">
              <b>Version {status.version} is available.</b>
              {status.changes && status.changes.length > 0 ? (
                <div className="small du-changes" role="region" aria-label={`Changes in version ${status.version}`} tabIndex={0}>
                  {status.changes.map((group) => (
                    <section key={group.section}>
                      <h4>{group.section}</h4>
                      <ul>
                        {group.items.map((item, index) => <li key={index}>{item}</li>)}
                      </ul>
                    </section>
                  ))}
                </div>
              ) : (
                status.notes && <p className="small muted" style={{ whiteSpace: 'pre-line', maxHeight: '12rem', overflowY: 'auto' }} tabIndex={0}>{status.notes}</p>
              )}
              {status.changesLoaded === false && (
                <p className="small muted" role="note">Couldn’t load the full list of changes. Showing the newest release’s notes only.</p>
              )}
              <div className="du-actions">
                <button type="button" className="btn primary" onClick={() => void install()}>Download &amp; install</button>
                <button type="button" className="btn ghost" onClick={() => later(status.version)}>Later</button>
              </div>
              <p className="small muted">The app saves your game first, then restarts and brings you back to it. Nothing installs until you choose.</p>
            </div>
          )}
          {status.kind === 'installing' && (
            <p className="small muted" role="status">Downloading and installing v{status.version}. The app will restart.</p>
          )}
          {status.kind === 'failed' && <p className="small bad" role="alert">{status.message}</p>}
          {status.kind === 'idle' && (
            <p className="small muted">Check for a newer desktop build.</p>
          )}
          <div className="du-actions">
            <button
              type="button"
              className="btn"
              disabled={status.kind === 'checking' || status.kind === 'installing'}
              onClick={() => void runCheck(channel, true)}
            >Check for updates</button>
          </div>
        </section>
      )}
      <button
        type="button"
        className={'btn du-toggle' + (status.kind === 'available' && dismissed !== status.version ? ' du-has-update' : '')}
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        Desktop updates{status.kind === 'available' && dismissed !== status.version ? ' •' : ''}
      </button>
    </div>
  );
}
