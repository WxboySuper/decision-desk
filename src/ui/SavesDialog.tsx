import { useEffect, useId, useRef, useState } from 'react';
import type { Game } from '../sim/engine';
import { AccessibleDialog } from './AccessibleDialog';
import { IconButton } from './common';
import { cloudList, deleteAccount, removeEverywhere, refreshMe, signInUrl, signOut, syncPortraits, syncSaves, useMe } from './cloud';
import { deleteSave, downloadSave, getSave, listSaves, makeRecord, putSave, readSaveFile, type SaveMeta, type SaveRecord } from './saves';

/** Save/load dialog. `game` is null on the start screen (load only). */
export function SavesDialog({ game, onLoad, onClose }: { game: Game | null; onLoad: (rec: SaveRecord) => void; onClose: () => void }) {
  const [saves, setSaves] = useState<SaveMeta[] | null>(null);
  const [name, setName] = useState('');
  const [msg, setMsg] = useState('');
  const file = useRef<HTMLInputElement>(null);
  const titleId = useId();
  const { me } = useMe();
  const [cloudIds, setCloudIds] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const signedIn = !!me?.signedIn;
  const saveNameId = useId();

  const refresh = () =>
    listSaves()
      .then(setSaves)
      .catch((e) => setMsg(String(e)));
  useEffect(() => {
    refresh();
    void refreshMe();
  }, []);
  useEffect(() => {
    if (signedIn) cloudList().then(list => setCloudIds(new Set(list.map(x => x.id)))).catch(e => setMsg((e as Error).message));
    else setCloudIds(new Set());
  }, [signedIn]);
  const sync = async () => {
    setBusy(true);
    const r = await syncSaves();
    const pr = r.error ? { pushed: 0 } : await syncPortraits();
    setBusy(false);
    const err = r.error ?? ('error' in pr ? pr.error : undefined);
    setMsg(err ? `${err} (${r.pushed} saves uploaded, ${r.pulled} downloaded before it stopped)` : `Synced ✓ ${r.pushed} saves uploaded · ${r.pulled} downloaded · ${pr.pushed} portraits uploaded`);
    refresh();
    cloudList().then(list => setCloudIds(new Set(list.map(x => x.id)))).catch(() => {});
  };

  const defaultName = game ? `${game.scenario.playMode === 'turn' ? `Turn ${game.turn} · ` : ''}${makeRecord(game, '').clock}` : '';

  const save = async () => {
    if (!game) return;
    try {
      const record = makeRecord(game, name.trim() || defaultName);
      await putSave(record);
      setName('');
      setMsg(signedIn ? 'Saved ✓ (press Sync to copy it to your cloud saves)' : 'Saved ✓');
      refresh();
    } catch (e) {
      setMsg('Could not save: ' + (e as Error).message);
    }
  };
  const load = async (id: string) => {
    const rec = await getSave(id);
    if (!rec) return setMsg('That save is missing.');
    onLoad(rec);
  };
  const exportOne = async (id: string) => {
    const rec = await getSave(id);
    if (rec) downloadSave(rec);
  };
  const importFile = async (f: File) => {
    try {
      await putSave(await readSaveFile(f));
      setMsg('Imported ✓');
      refresh();
    } catch (e) {
      setMsg((e as Error).message);
    }
  };

  return (
    <AccessibleDialog className="modal" ariaLabelledBy={titleId} onClose={onClose} onClick={onClose}>
      <div className="modalcard wide" onClick={(e) => e.stopPropagation()}>
        <div className="mhead">
          <h2 id={titleId}>{game ? 'Save points' : 'Load a saved game'}</h2>
          <IconButton className="btn ghost" label="Close" icon="✕" onClick={onClose} />
        </div>

        {game && (
          <div className="saverow">
            <label htmlFor={saveNameId} className="sr-only">
              Save name
            </label>
            <input id={saveNameId} value={name} onChange={(e) => setName(e.target.value)} placeholder={defaultName} maxLength={60} onKeyDown={(e) => e.key === 'Enter' && save()} />
            <button className="btn primary" onClick={save}>
              💾 Save now
            </button>
          </div>
        )}
        <p className="muted small">
          Saves live in this browser (IndexedDB) and restore the exact moment: votes counted, your calls, rival calls, polls and the margin charts. Export a file to move a save to another browser, or sign in to sync them across devices.
        </p>
        {me?.available && (
          <div className="saverow cloudrow">
            {signedIn ? (
              <>
                {me.avatar ? <img src={me.avatar} alt="" width={24} height={24} style={{ borderRadius: '50%' }} /> : null}
                <span>Signed in as <b>{me.name}</b> via {me.provider}</span>
                <button className="btn primary" disabled={busy} onClick={sync}>{busy ? 'Syncing…' : '☁ Sync now'}</button>
                <button className="btn ghost" onClick={() => void signOut()}>Sign out</button>
                <button className="btn ghost" title="Delete all your cloud saves and portraits and sign out" onClick={async () => { if (window.confirm('Delete everything stored in your cloud account? Local saves stay on this device.')) { try { await deleteAccount(); setMsg('Cloud data deleted.'); } catch (e) { setMsg((e as Error).message); } } }}>Delete cloud data</button>
              </>
            ) : (
              <>
                <span>Play on more than one device?</span>
                {(me.providers ?? ['github']).map(p => <a key={p} className="btn primary" href={signInUrl(p)}>Sign in with {p === 'google' ? 'Google' : 'GitHub'}</a>)}
                <span className="muted small">Optional. No password; we store only your saves and portraits. By signing in you agree to the <a href="/terms" target="_blank" rel="noreferrer">Terms</a> and <a href="/privacy" target="_blank" rel="noreferrer">Privacy Policy</a>.</span>
              </>
            )}
          </div>
        )}
        {msg && <p className="small good">{msg}</p>}

        <div className="tablewrap" style={{ maxHeight: '45vh' }}>
          <table className="tbl dense saves-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Election clock</th>
                <th>Mode</th>
                <th className="r">Pts</th>
                <th className="r">Calls</th>
                <th>Saved</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {(saves ?? []).map((s) => (
                <tr key={s.id} style={{ cursor: 'default' }}>
                  <td>
                    <b title={s.name}>{s.auto ? '⟳ ' : ''}{s.name}</b>{cloudIds.has(s.id) ? <span title="Also in your cloud saves"> ☁</span> : null} <span className="muted small">seed {s.seed}</span>
                  </td>
                  <td>{s.clock}</td>
                  <td>{s.mode === 'turn' ? `Turn-based${s.turn ? ` · turn ${s.turn}` : ''}` : 'Live clock'}</td>
                  <td className="r">{s.points}</td>
                  <td className="r">{s.calls}</td>
                  <td className="muted small">{new Date(s.savedAt).toLocaleString()}</td>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    <button className="btn primary" onClick={() => load(s.id)}>
                      Load
                    </button>{' '}
                    <IconButton
                      className="btn ghost"
                      label={`Download save ${s.name} as a file`}
                      title="Download as a file"
                      icon="⬇"
                      onClick={() => exportOne(s.id)}
                    />{' '}
                    <IconButton
                      className="btn ghost"
                      label={`Delete save ${s.name}`}
                      title="Delete"
                      icon="🗑"
                      onClick={async () => {
                        if (cloudIds.has(s.id) && !window.confirm('Delete this save from your cloud account too? OK = delete everywhere. Cancel = delete only on this device.')) await deleteSave(s.id);
                        else await removeEverywhere(s.id);
                        refresh();
                        if (signedIn) cloudList().then(list => setCloudIds(new Set(list.map(x => x.id)))).catch(() => {});
                      }}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {saves && saves.length === 0 && <p className="muted pad">No saves yet.</p>}
        </div>

        <div className="mfoot">
          <input ref={file} type="file" accept="application/json,.json" hidden onChange={(e) => e.target.files?.[0] && importFile(e.target.files[0])} />
          <button className="btn" onClick={() => file.current?.click()}>
            Import from file…
          </button>
          <button className="btn" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </AccessibleDialog>
  );
}
