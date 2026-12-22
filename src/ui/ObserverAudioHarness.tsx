import { useState } from 'react';
import { encodeWav, ObserverScore } from './observer-audio';

type Clip = { name: string; seconds: number; opts: Parameters<typeof ObserverScore.render>[1] };

/** The cues, spaced so each one rings out before the next. */
const CLIPS: Clip[] = [
  { name: 'march.wav', seconds: 40, opts: { intensity: 0.9 } },
  { name: 'march-quiet.wav', seconds: 24, opts: { intensity: 0.4 } },
  { name: 'cues.wav', seconds: 56, opts: { music: false, cues: [{ kind: 'call', at: 1 }, { kind: 'president', at: 11 }, { kind: 'retraction', at: 27 }, { kind: 'closing', at: 38 }] } },
  { name: 'night.wav', seconds: 40, opts: { intensity: 0.9, cues: [{ kind: 'call', at: 12 }, { kind: 'president', at: 24 }] } },
];

/** Original pieces in the style of the two reference tracks. */
const PIECES: Clip[] = [
  { name: 'bulletin.wav', seconds: 31, opts: { piece: 'bulletin', intensity: 0.95 } },
  { name: 'bulletin-light.wav', seconds: 16, opts: { piece: 'bulletin', intensity: 0.4 } },
  { name: 'tension.wav', seconds: 26, opts: { piece: 'tension', intensity: 0.95 } },
  { name: 'tension-light.wav', seconds: 13, opts: { piece: 'tension', intensity: 0.4 } },
];

/** Dev page: open `/?observer-audio` to render the observer score to audio files without speakers.
 *  Each clip is offered to play and download; with `&post=PORT` the page also sends the bytes to a local receiver. */
export function ObserverAudioHarness({ post, prefix = '' }: { post: string | null; prefix?: string }) {
  const [log, setLog] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [links, setLinks] = useState<{ name: string; url: string }[]>([]);
  const say = (line: string) => setLog(lines => [...lines, line]);

  const render = async (clip: Clip) => {
    say(`rendering ${clip.name} (${clip.seconds}s)…`);
    const buffer = await ObserverScore.render(clip.seconds, clip.opts);
    const bytes = encodeWav(buffer);
    const blob = new Blob([bytes.buffer as ArrayBuffer], { type: 'audio/wav' });
    say(`${clip.name}: ${(bytes.length / 1_048_576).toFixed(1)} MB`);
    if (post) {
      const response = await fetch(`http://localhost:${post}/save?name=${encodeURIComponent(prefix + clip.name)}`, { method: 'POST', body: blob });
      say(`${clip.name}: ${response.ok ? 'saved' : `save failed (${response.status})`}`);
    }
    return { name: clip.name, url: URL.createObjectURL(blob) };
  };
  const renderAll = async () => {
    setBusy(true);
    try {
      const done = [];
      for (const clip of new URLSearchParams(location.search).has('pieces') ? PIECES : CLIPS) done.push(await render(clip));
      setLinks(done);
      say('done');
    } catch (error) { say(`error: ${(error as Error).message}`); }
    setBusy(false);
  };
  return <main style={{ padding: '1rem', fontFamily: 'system-ui', maxWidth: '50rem', margin: '0 auto' }} data-audio-harness>
    <h1>Observer score</h1>
    <p>Renders the march and the cues to WAV files offline (no speakers needed).</p>
    <button type="button" onClick={renderAll} disabled={busy}>{busy ? 'Rendering…' : 'Render all clips'}</button>
    <ul>{links.map(link => <li key={link.name}><a href={link.url} download={link.name}>{link.name}</a> <audio controls src={link.url} /></li>)}</ul>
    <pre data-log>{log.join('\n')}</pre>
  </main>;
}
