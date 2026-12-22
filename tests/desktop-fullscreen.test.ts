import {
  DESKTOP_FULLSCREEN_EVENT,
  getDesktopFullscreen,
  installDesktopFullscreenShortcut,
  setDesktopFullscreen,
  subscribeDesktopFullscreen,
  toggleDesktopFullscreen,
} from '../src/ui/desktop';

let checks = 0;
const ok = (value: unknown, message: string) => { checks++; if (!value) throw new Error(message); };
const eq = (actual: unknown, expected: unknown, message: string) => { checks++; if (actual !== expected) throw new Error(`${message}: expected ${String(expected)}, got ${String(actual)}`); };

type Invocation = { command: string; args?: Record<string, unknown> };
const fakeScope = (result: boolean | ((command: string, args?: Record<string, unknown>) => unknown)) => {
  const calls: Invocation[] = [];
  const listeners = new Map<string, ((event: Event) => void)[]>();
  const scope = {
    __TAURI__: {
      core: {
        invoke: async (command: string, args?: Record<string, unknown>) => {
          calls.push({ command, args });
          return typeof result === 'function' ? result(command, args) : result;
        },
      },
    },
    dispatchEvent: (event: Event) => {
      for (const listener of listeners.get(event.type) ?? []) listener(event);
      return true;
    },
    addEventListener: (type: string, listener: (event: Event) => void) => {
      listeners.set(type, [...(listeners.get(type) ?? []), listener]);
    },
    removeEventListener: (type: string, listener: (event: Event) => void) => {
      listeners.set(type, (listeners.get(type) ?? []).filter((item) => item !== listener));
    },
  };
  return { scope, calls, listeners };
};

// No desktop shell: every call is a no-op and the browser's own F11 behavior stays untouched.
const browser = fakeScope(true);
delete (browser.scope as { __TAURI__?: unknown }).__TAURI__;
eq(await getDesktopFullscreen(browser.scope), null, 'browser does not read native fullscreen');
eq(await toggleDesktopFullscreen(browser.scope), null, 'browser does not toggle native fullscreen');
eq(await setDesktopFullscreen(true, browser.scope), null, 'browser does not set native fullscreen');
eq(browser.calls.length, 0, 'browser invokes no desktop commands');
const browserShortcut = installDesktopFullscreenShortcut(browser.scope);
ok(browser.listeners.get('keydown') === undefined, 'browser does not install the F11 shortcut');
browserShortcut();

// Native bridge commands and announcements.
const shell = fakeScope((command, args) => command === 'desktop_set_fullscreen' ? args?.fullscreen : true);
eq(await getDesktopFullscreen(shell.scope), true, 'reads the current fullscreen state');
eq(shell.calls[0]?.command, 'desktop_is_fullscreen', 'get calls desktop_is_fullscreen');
eq(await toggleDesktopFullscreen(shell.scope), true, 'toggle returns the new state');
eq(shell.calls[1]?.command, 'desktop_toggle_fullscreen', 'toggle calls desktop_toggle_fullscreen');
eq(await setDesktopFullscreen(false, shell.scope), false, 'set returns the requested state');
eq(shell.calls[2]?.command, 'desktop_set_fullscreen', 'set calls desktop_set_fullscreen');
eq(shell.calls[2]?.args?.fullscreen, false, 'set passes the requested fullscreen value');

const seen: boolean[] = [];
const unsubscribe = subscribeDesktopFullscreen((value) => seen.push(value), shell.scope);
await toggleDesktopFullscreen(shell.scope);
const changed = new Event(DESKTOP_FULLSCREEN_EVENT) as Event & { detail?: boolean };
changed.detail = false;
shell.scope.dispatchEvent(changed);
eq(seen.join(','), 'true,false', 'subscribers see toggles and background fullscreen changes');
unsubscribe();
await toggleDesktopFullscreen(shell.scope);
eq(seen.length, 2, 'unsubscribing stops notifications');

// F11 is intercepted only in the desktop shell and ignores key-repeat.
const hotkey = fakeScope(true);
const stopHotkey = installDesktopFullscreenShortcut(hotkey.scope);
const keydown = () => hotkey.listeners.get('keydown') ?? [];
eq(keydown().length, 1, 'desktop installs one F11 listener');
let prevented = false;
const event = {
  type: 'keydown', code: 'F11', key: 'F11', repeat: false,
  preventDefault: () => { prevented = true; },
} as unknown as Event;
for (const listener of keydown()) listener(event);
await new Promise((resolve) => setTimeout(resolve, 0));
ok(prevented, 'F11 prevents the webview default action');
eq(hotkey.calls.filter((call) => call.command === 'desktop_toggle_fullscreen').length, 1, 'F11 toggles fullscreen');
let repeatPrevented = false;
for (const listener of keydown()) listener({ code: 'F11', key: 'F11', repeat: true, preventDefault: () => { repeatPrevented = true; } } as unknown as Event);
await new Promise((resolve) => setTimeout(resolve, 0));
ok(repeatPrevented, 'held F11 still prevents the default action');
eq(hotkey.calls.filter((call) => call.command === 'desktop_toggle_fullscreen').length, 1, 'held F11 does not toggle repeatedly');
for (const listener of keydown()) listener({ code: 'KeyA', key: 'a', repeat: false, preventDefault: () => { throw new Error('other keys are untouched'); } } as unknown as Event);
stopHotkey();
eq(keydown().length, 0, 'uninstall removes the F11 listener');

console.log(`desktop fullscreen: ${checks} checks passed`);
