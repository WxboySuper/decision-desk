import { useEffect, useId, useRef, useState } from 'react';
import type { Game } from '../sim/engine';
import { AccessibleDialog } from './AccessibleDialog';
import { IconButton } from './common';
import { cloudList, deleteAccount, removeEverywhere, refreshMe, signInUrl, signOut, syncPortraits, syncSaves, useMe } from './cloud';
import { broadcastTypeLabel, sessionRows, renameSessionIn, type SessionRow } from './broadcast-saves';
import { browserSessionStore } from './broadcast-resume';
import { clearSession } from './broadcaster-session';
import { restoreUrl } from './resume-after-update';
import { deleteSave, downloadSave, getSave, listSaves, makeRecord, putSave, readSaveFile, renameSave, type SaveMeta, type SaveRecord } from './saves';

/** One row of the save manager: a save in the saves store, or a broadcaster session in this browser. */
type Row = {
  key: string;
  name: string;
  seed: string;
  clock: string;
  type: string;
  savedAt: number;
  meta?: SaveMeta;
  session?: SessionRow;
};

const fromMeta = (m: SaveMeta): Row => ({
  key: m.id, name: m.name, seed: m.seed, clock: m.clock, savedAt: m.savedAt,
  type: m.broadcast ? broadcastTypeLabel(m) : m.mode === 'turn' ? `Turn-based${m.turn ? ` · turn ${m.turn}` : ''}` : 'Live clock',
  meta: m,
});
const fromSession = (s: SessionRow): Row => ({
  key: `session:${s.seed}`, name: s.name, seed: s.seed, clock: s.clock, savedAt: s.savedAt,
  type: `Broadcast · ${s.primaries ? 'Primaries' : 'Election night'}`, session: s,
});

/** The save manager: every saved game in this install. `game` is null on the start screen and in the control room.
 *  `only="broadcast"` lists just the broadcaster saves and sessions (the control room's own saves). */
export function SavesDialog({ game, onLoad, onClose, only }: { game: Game | null; onLoad: (rec: SaveRecord) => void; onClose: () => void; only?: 'broadcast' }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [name, setName] = useState('');
  const [msg, setMsg] = useState('');
  const [renaming, setRenaming] = useState<{ key: string; value: string } | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const titleId = useId();
  const { me } = useMe();
  const [cloudIds, setCloudIds] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const signedIn = !!me?.signedIn;
  const saveNameId = useId();

  const refresh = () =>
    Promise.all([listSaves(), Promise.resolve(browserSessionStore() ? sessionRows(browserSessionStore()!) : [])])
      .then(([metas, sessions]) => setRows([...metas.map(fromMeta), ...sessions.map(fromSession)].sort((a, b) => b.savedAt - a.savedAt)))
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
  const load = async (row: Row) => {
    if (row.session) {
      // A session resumes by opening its control room, which reads the session on load.
      location.assign(restoreUrl(row.session.url ?? `${location.pathname}?broadcaster=${row.seed}`));
      return;
    }
    const rec = await getSave(row.key);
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
  const commitRename = async () => {
    if (!renaming) return;
    const row = (rows ?? []).find((r) => r.key === renaming.key);
    const next = renaming.value.trim();
    setRenaming(null);
    if (!row || !next) return;
    try {
      if (row.session) {
        if (!renameSessionIn(browserSessionStore(), row.seed, next)) setMsg('That session is missing.');
      } else {
        await renameSave(row.key, next);
      }
      refresh();
    } catch (e) {
      setMsg('Could not rename: ' + (e as Error).message);
    }
  };
  const remove = async (row: Row) => {
    if (row.session) {
      if (!window.confirm(`Delete the saved broadcast of seed ${row.seed}? It cannot be resumed afterwards.`)) return;
      clearSession(row.seed);
    } else if (cloudIds.has(row.key)) {
      if (window.confirm('Delete this save from your cloud account too? OK = delete everywhere. Cancel = delete only on this device.')) await removeEverywhere(row.key);
      else await deleteSave(row.key);
    } else {
      if (!window.confirm(`Delete the save “${row.name}”?`)) return;
      await removeEverywhere(row.key);
    }
    refresh();
    if (signedIn) cloudList().then(list => setCloudIds(new Set(list.map(x => x.id)))).catch(() => {});
  };

  const shown = (rows ?? []).filter((r) => only !== 'broadcast' || r.meta?.broadcast || r.session);

  return (
    <AccessibleDialog className="modal" ariaLabelledBy={titleId} onClose={onClose} onClick={onClose}>
      <div className="modalcard wide" onClick={(e) => e.stopPropagation()}>
        <div className="mhead">
          <h2 id={titleId}>{only === 'broadcast' ? 'Saved broadcasts' : game ? 'Save points' : 'Saves'}</h2>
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
          Saves live in this browser (IndexedDB) and restore the exact moment: votes counted, your calls, rival calls, polls and the margin charts. Broadcasts and full cycles are saved as you play, and stay here until you delete them. Export a file to move a save to another browser, or sign in to sync them across devices.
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
                <th>Type</th>
                <th className="r">Pts</th>
                <th className="r">Calls</th>
                <th>Saved</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => {
                const isBroadcast = !!(r.meta?.broadcast || r.session);
                return (
                  <tr key={r.key} style={{ cursor: 'default' }}>
                    <td>
                      {renaming?.key === r.key ? (
                        <form onSubmit={(e) => { e.preventDefault(); void commitRename(); }} style={{ display: 'flex', gap: 6 }}>
                          <label className="sr-only" htmlFor={`rename-${r.key}`}>New name for {r.name}</label>
                          <input id={`rename-${r.key}`} autoFocus value={renaming.value} maxLength={60} onChange={(e) => setRenaming({ key: r.key, value: e.target.value })} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setRenaming(null); } }} />
                          <button className="btn primary" type="submit">Save name</button>
                        </form>
                      ) : (
                        <>
                          <b title={r.name}>{r.meta?.auto || r.session ? '⟳ ' : ''}{r.name}</b>{cloudIds.has(r.key) ? <span title="Also in your cloud saves"> ☁</span> : null} <span className="muted small">seed {r.seed}</span>
                        </>
                      )}
                    </td>
                    <td>{r.clock}</td>
                    <td>{r.type}</td>
                    <td className="r">{isBroadcast ? '—' : r.meta?.points}</td>
                    <td className="r">{isBroadcast ? '—' : r.meta?.calls}</td>
                    <td className="muted small">{new Date(r.savedAt).toLocaleString()}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      <button className="btn primary" onClick={() => load(r)}>
                        {isBroadcast ? 'Resume' : 'Load'}
                      </button>{' '}
                      <button className="btn ghost" onClick={() => setRenaming({ key: r.key, value: r.name })} title="Give this save another name">
                        Rename
                      </button>{' '}
                      {!r.session && (
                        <IconButton
                          className="btn ghost"
                          label={`Download save ${r.name} as a file`}
                          title="Download as a file"
                          icon="⬇"
                          onClick={() => exportOne(r.key)}
                        />
                      )}{' '}
                      <IconButton
                        className="btn ghost"
                        label={`Delete save ${r.name}`}
                        title="Delete"
                        icon="🗑"
                        onClick={() => remove(r)}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {rows && shown.length === 0 && <p className="muted pad">No saves yet.</p>}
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
