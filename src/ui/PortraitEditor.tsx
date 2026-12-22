import { useEffect, useId, useRef, useState, type CSSProperties, type ChangeEvent } from 'react';
import { createPortal } from 'react-dom';
import type { Candidate } from '../sim/types';
import { loadPortraitAsset, savePortraitAsset, type PortraitAsset } from './portrait-store';
import { decodePortrait, removePortraitBackground } from './portrait-cutout';
import { useUi } from './store';

function useBlobUrl(blob?: Blob) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    if (!blob) { setUrl(''); return; }
    const next = URL.createObjectURL(blob); setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [blob]);
  return url;
}

export function PortraitEditor({ candidate, onClose, onSaved }: { candidate: Candidate; onClose: () => void; onSaved: (persistent: boolean) => void }) {
  const context = useUi();
  const dialog = useRef<HTMLDialogElement>(null), job = useRef<AbortController | null>(null), alive = useRef(true);
  const heading = useId(), [asset, setAsset] = useState<PortraitAsset | null>(null);
  const [busy, setBusy] = useState(false), [saving, setSaving] = useState(false), [loading, setLoading] = useState(true);
  const [status, setStatus] = useState(''), [error, setError] = useState('');
  const [background, setBackground] = useState('broadcast'), [zoom, setZoom] = useState(1);
  const originalUrl = useBlobUrl(asset?.original), cutoutUrl = useBlobUrl(asset?.cutout);
  const color = candidate.party === 'R' ? '#d9272c' : candidate.party === 'D' ? '#079ada' : '#8064b2';
  useEffect(() => {
    dialog.current?.querySelectorAll<HTMLElement>('.portrait-preview').forEach(preview => {
      preview.scrollLeft = (preview.scrollWidth - preview.clientWidth) / 2;
      preview.scrollTop = 0;
    });
  }, [zoom, originalUrl, cutoutUrl]);
  useEffect(() => {
    alive.current = true;
    if (context?.game && !context.mp) context.game.setPlaying(false);
    const previous = document.activeElement as HTMLElement | null;
    dialog.current?.showModal();
    loadPortraitAsset(candidate).then(value => { if (alive.current) { setAsset(value); setLoading(false); } });
    return () => { alive.current = false; job.current?.abort(); previous?.focus(); };
  }, [candidate.party, candidate.name]);
  const remove = async (original: Blob, force = false) => {
    job.current?.abort(); const controller = new AbortController(); job.current = controller;
    setBusy(true); setError('');
    try {
      const result = await removePortraitBackground(original, controller.signal, text => { if (!controller.signal.aborted) setStatus(text); }, force);
      if (controller.signal.aborted || !alive.current) return;
      setAsset({ original, cutout: result.blob, selection: 'cutout' });
      setStatus(result.alreadyTransparent ? 'Existing transparency preserved. Check the edges before applying.' : 'Cutout ready. Check the hair and shoulders, then apply it.');
    } catch (cause) {
      if (!controller.signal.aborted && alive.current) { setError(cause instanceof Error ? cause.message : 'Could not finish this cutout.'); setStatus('Your original is still available.'); }
    } finally { if (!controller.signal.aborted && alive.current) setBusy(false); }
  };
  const upload = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]; event.target.value = '';
    if (!file) return;
    job.current?.abort(); const controller = new AbortController(); job.current = controller;
    setBusy(true); setError(''); setStatus('Opening portrait…');
    try {
      await decodePortrait(file, controller.signal);
      if (controller.signal.aborted || !alive.current) return;
      setAsset({ original: file, selection: 'original' }); setZoom(1);
      await remove(file);
    } catch (cause) {
      if (!controller.signal.aborted && alive.current) { setError(cause instanceof Error ? cause.message : 'This portrait could not be opened.'); setBusy(false); setStatus(''); }
    }
  };
  const save = async (selection: 'original' | 'cutout') => {
    if (!asset || busy || saving) return;
    setSaving(true);
    try {
      const result = await savePortraitAsset(candidate, { ...asset, selection });
      if (alive.current) { onSaved(result.persistent); onClose(); }
    } catch {
      if (alive.current) setError('The portrait could not be saved. Please try again. Your original is still available.');
    } finally { if (alive.current) setSaving(false); }
  };
  return createPortal(<dialog ref={dialog} className="portrait-editor" aria-labelledby={heading} onKeyDown={event => event.stopPropagation()} onCancel={event => { event.preventDefault(); if (!saving) onClose(); }} onClick={event => { if (event.target === dialog.current && !saving) onClose(); }}>
    <div className="portrait-editor-shell" style={{ '--portrait-color': color } as CSSProperties}>
      <header><div><small>DECISION DESK / CANDIDATE PORTRAIT</small><h2 id={heading}>{candidate.name}</h2></div><button type="button" aria-label="Close portrait editor" disabled={saving} onClick={onClose}>×</button></header>
      <div className="portrait-editor-tools"><label className="portrait-choose">{asset ? 'Choose another photo' : 'Choose a photo'}<input type="file" accept="image/jpeg,image/png,image/webp,image/avif,image/gif" onChange={upload} disabled={saving || loading} aria-label={`Choose portrait for ${candidate.name}`}/></label><p>Automatic background removal. Your original stays safe on this device.</p></div>
      {asset ? <>
        <div className="portrait-editor-preview-tools"><div role="group" aria-label="Preview background">{[['broadcast','Broadcast'],['light','White'],['dark','Dark'],['checker','Transparency']].map(([value,label]) => <button type="button" key={value} aria-pressed={background === value} onClick={() => setBackground(value)}>{label}</button>)}</div><label>Inspect edges <input type="range" min="1" max="3" step=".25" value={zoom} onChange={event => setZoom(Number(event.target.value))} aria-label="Preview zoom"/><span>{zoom}×</span></label></div>
        <div className="portrait-comparison" style={{ '--portrait-zoom': zoom } as CSSProperties}>
          <figure><figcaption>ORIGINAL</figcaption><div className={`portrait-preview portrait-preview-${background}`}>{originalUrl && <img src={originalUrl} alt={`${candidate.name} original photo`}/>}</div></figure>
          <figure><figcaption>BACKGROUND REMOVED</figcaption><div className={`portrait-preview portrait-preview-${background}`} aria-busy={busy}>{cutoutUrl ? <img src={cutoutUrl} alt={`${candidate.name} background removed`}/> : <span>{busy ? 'Preparing your cutout…' : 'Ready to remove the background'}</span>}</div></figure>
        </div>
      </> : <div className="portrait-empty"><b>{loading ? 'Opening your portrait…' : 'A portrait that belongs in the broadcast.'}</b><p>Choose a clear photo of one person. JPG, PNG, WebP, AVIF or GIF · up to 20 MB.</p></div>}
      <div className="portrait-editor-status" role="status">{busy && <span className="portrait-progress"/>}{status || (asset ? 'Compare the original and cutout before applying. You can restore the original later.' : '')}</div>
      {error && <p className="portrait-editor-error" role="alert">{error}</p>}
      <footer><button type="button" disabled={saving} onClick={onClose}>Cancel</button>{asset && <button type="button" disabled={busy || saving} onClick={() => void remove(asset.original, true)}>{error ? 'Retry cutout' : asset.cutout ? 'Re-cut original' : 'Remove background'}</button>}<span/>{asset && <button type="button" disabled={busy || saving} onClick={() => void save('original')}>Keep original</button>}<button type="button" className="portrait-apply" disabled={!asset?.cutout || busy || saving} onClick={() => void save('cutout')}>{saving ? 'Saving…' : 'Use cutout'}</button></footer>
    </div>
  </dialog>, document.body);
}
