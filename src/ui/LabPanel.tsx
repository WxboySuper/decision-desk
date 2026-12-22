import { useEffect, useRef, useState } from 'react';
import type { Game } from '../sim/engine';
import { TelemetryRecorder } from '../sim/telemetry';
import { LAB_GENERATION_VERSION, telemetryFileName } from './lab';
import { setActiveRecorder } from './lab-telemetry';

/** Hand the JSON to the browser as a file download. Local lab only; nothing is sent anywhere. */
function download(fileName: string, json: string) {
  const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

/**
 * Lab build only. Attaches a telemetry recorder to the running game and lets the tester export it.
 * Exporting before the game ends never finalizes the recorder, so the hidden truth is not included.
 */
export function LabPanel({ game }: { game: Game }) {
  const recorder = useRef<TelemetryRecorder | null>(null);
  const [finished, setFinished] = useState(() => game.isFinished());
  const [exported, setExported] = useState<string | null>(null);

  useEffect(() => {
    const next = new TelemetryRecorder(game, { buildLabel: `lab-v${LAB_GENERATION_VERSION}-${__BUILD_ID__}` });
    next.attach();
    recorder.current = next;
    setActiveRecorder(next);
    setFinished(game.isFinished());
    setExported(null);
    const unsubscribe = game.subscribe(() => setFinished(game.isFinished()));
    return () => {
      unsubscribe();
      next.detach();
      setActiveRecorder(null);
      recorder.current = null;
    };
  }, [game]);

  const exportTelemetry = () => {
    const active = recorder.current;
    if (!active) return;
    // A finished game gets the full export including the reveal; an unfinished one stays partial.
    const report = finished ? active.finalize() : active.toJSON();
    const fileName = telemetryFileName(game.scenario.seed, finished, new Date());
    download(fileName, JSON.stringify(report));
    setExported(fileName);
  };

  return (
    <aside className={`lab-panel${finished ? ' done' : ''}`} aria-label="Lab build telemetry">
      <b>LAB BUILD</b>
      <span>data model v{LAB_GENERATION_VERSION} · telemetry recording</span>
      {finished && <strong>Game complete. Export the telemetry and send it over.</strong>}
      <button type="button" onClick={exportTelemetry}>
        {finished ? 'Export telemetry (complete)' : 'Export partial (no reveal)'}
      </button>
      {exported && <small>Saved {exported}</small>}
    </aside>
  );
}
