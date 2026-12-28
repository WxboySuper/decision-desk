import { useEffect, useId, useRef, useState } from 'react';
import type { SyncSaveMeta } from '../shared/sync';
import type { Game } from '../sim/engine';
import { AccessibleDialog } from './AccessibleDialog';
import { IconButton } from './common';
import { cloudDelete, cloudList, cloudPull, cloudPush, deleteAccount, refreshMe, signOut, syncPortraits, syncSaves, useMe } from './cloud';
import { LegalLink, SignInButtons } from './SignInButtons';
import { renameSessionIn, sessionAsRecord, sessionRows, SESSION_PREFIX, type SessionRow } from './broadcast-saves';
import { browserSessionStore } from './broadcast-resume';
import { clearSession, loadSession } from './broadcaster-session';
import { restoreUrl } from './resume-after-update';
import { buildEntries, copyName, copyOf, exportFileName, exportText, newSaveId, parseSaveFile, queryEntries, type PlaceFilter, type SaveEntry, type SaveKind, type SaveSort, type SaveWhere } from './save-library';
import { deleteSave, downloadFile, getSave, listSaves, makeRecord, putSave, renameSave, type SaveMeta, type SaveRecord } from './saves';

const KINDS: [SaveKind | 'all', string][] = [['all', 'All'], ['night', 'Election nights'], ['primary', 'Primaries'], ['cycle', 'Full cycles'], ['broadcast', 'Broadcasts']];
const KIND_LABEL: Record<SaveKind, string> = { night: 'Election night', primary: 'Primaries', cycle: 'Full cycle', broadcast: 'Broadcast' };
const WHERE_LABEL: Record<SaveWhere, [string, string]> = {
  device: ['This device', 'Kept only on this device'],
  synced: ['Device + account', 'The same save is on this device and in your account'],
  account: ['Account only', 'In your account, not yet on this device'],
  differs: ['Copies differ', 'This device and your account hold different versions'],
};

/** The save manager: every saved game on this device and, when signed in, in the account. `game` is null on the start
 *  screen and in the control room. `only="broadcast"` lists just the broadcaster saves (the control room's own). */
export function SavesDialog({ game, onLoad, onClose, only }: { game: Game | null; onLoad: (rec: SaveRecord) => void; onClose: () => void; only?: 'broadcast' }) {
  const [local, setLocal] = useState<{ metas: SaveMeta[]; sessions: SessionRow[] } | null>(null);
  const [account, setAccount] = useState<SyncSaveMeta[]>([]);
  const [name, setName] = useState('');
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const [search, setSearch] = useState('');
  const [kind, setKind] = useState<SaveKind | 'all'>('all');
  const [place, setPlace] = useState<PlaceFilter>('all');
  const [sort, setSort] = useState<SaveSort>('newest');
  const [renaming, setRenaming] = useState<{ key: string; value: string } | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [undo, setUndo] = useState<{ text: string; restore: () => Promise<void> } | null>(null);
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const titleId = useId();
  const saveNameId = useId();
  const { me } = useMe();
  const signedIn = !!me?.signedIn;

  const say = (text: string) => setMsg({ text });
  const fail = (what: string, e: unknown) => setMsg({ text: `${what}: ${(e as Error).message}`, bad: true });

  const refreshLocal = () => {
    const store = browserSessionStore();
    return listSaves()
      .then((metas) => setLocal({ metas, sessions: store ? sessionRows(store) : [] }))
      .catch((e) => fail('Could not read your saves', e));
  };
  const refreshAccount = () => cloudList().then(setAccount).catch((e) => fail('Could not read your account saves', e));
  const refresh = () => Promise.all([refreshLocal(), signedIn ? refreshAccount() : Promise.resolve()]);
  useEffect(() => {
    void refreshLocal();
    void refreshMe();
  }, []);
  useEffect(() => {
    if (signedIn) void refreshAccount();
    else { setAccount([]); setPlace('all'); }
  }, [signedIn]);

  const every = buildEntries(local?.metas ?? [], local?.sessions ?? [], signedIn ? account : []);
  const all = every.filter((e) => only !== 'broadcast' || e.kind === 'broadcast');
  const shown = queryEntries(all, { search, kind: only ? 'all' : kind, place, sort });

  /** Runs one action at a time and reports what went wrong. */
  const run = async (what: string, action: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setMsg(null);
    try { await action(); } catch (e) { fail(what, e); }
    setBusy(false);
  };

  const sync = () => run('Sync failed', async () => {
    const r = await syncSaves();
    const pr = r.error ? { pushed: 0 } : await syncPortraits();
    const err = r.error ?? ('error' in pr ? pr.error : undefined);
    setMsg(err ? { text: `${err} (${r.pushed} saves uploaded, ${r.pulled} downloaded before it stopped)`, bad: true } : { text: `Synced ✓ ${r.pushed} saves uploaded · ${r.pulled} downloaded · ${pr.pushed} portraits uploaded` });
    await refresh();
  });

  const defaultName = game ? `${game.scenario.playMode === 'turn' ? `Turn ${game.turn} · ` : ''}${makeRecord(game, '').clock}` : '';

  const save = () => run('Could not save', async () => {
    if (!game) return;
    await putSave(makeRecord(game, name.trim() || defaultName));
    setName('');
    say(signedIn ? 'Saved ✓ (press Sync to copy it to your account)' : 'Saved ✓');
    await refreshLocal();
  });

  /** The full save behind a row: from this device, from the account, or made from a broadcaster session. */
  const recordOf = async (e: SaveEntry): Promise<SaveRecord> => {
    if (e.session) {
      const session = loadSession(e.seed);
      if (!session) throw new Error('that broadcast is missing');
      return sessionAsRecord(session, newSaveId(), e.name, true);
    }
    const rec = e.where === 'account' ? await cloudPull(e.id!) : await getSave(e.id!);
    if (!rec) throw new Error('that save is missing');
    return rec;
  };

  /** Brings an account-only save onto this device. A copy that arrived here since the list was read is kept as it is. */
  const adopt = async (e: SaveEntry): Promise<SaveRecord> => {
    const mine = await getSave(e.id!);
    if (mine) return mine;
    const rec = await recordOf(e);
    await putSave(rec);
    return rec;
  };

  const open = (e: SaveEntry) => run('Could not open', async () => {
    if (e.session) {
      // A session resumes by opening its control room, which reads the session on load.
      location.assign(restoreUrl(e.session.url ?? `${location.pathname}?broadcaster=${e.seed}`));
      return;
    }
    onLoad(e.where === 'account' ? await adopt(e) : await recordOf(e));
  });

  const duplicate = (e: SaveEntry) => run('Could not duplicate', async () => {
    const copy = copyOf(await recordOf(e), copyName(e.name, every.map((x) => x.name)));
    await putSave(copy);
    say(`Made “${copy.name}” on this device.`);
    await refreshLocal();
  });

  /** For copies that differ: the account's version comes in as its own save, so neither one is replaced. */
  const takeAccountCopy = (e: SaveEntry) => run('Could not get the account copy', async () => {
    const rec = await cloudPull(e.id!);
    const copy = { ...rec, id: newSaveId(), name: copyName(rec.name, every.map((x) => x.name)), auto: false };
    await putSave(copy);
    say(`Added the account version as “${copy.name}”.`);
    await refreshLocal();
  });

  const keepHere = (e: SaveEntry) => run('Could not download', async () => {
    await adopt(e);
    say(`“${e.name}” is now on this device too.`);
    await refreshLocal();
  });

  const exportEntries = (list: SaveEntry[]) => run('Could not export', async () => {
    const records: SaveRecord[] = [];
    for (const e of list) records.push(await recordOf(e));
    const fileName = exportFileName(records);
    downloadFile(fileName, exportText(records));
    say(`Exported ${records.length === 1 ? 'the save' : `${records.length} saves`} to ${fileName} in your Downloads folder.`);
  });

  const importFiles = (files: File[]) => run('Could not import', async () => {
    let added = 0;
    const problems: string[] = [];
    for (const f of files) {
      try {
        const { records, skipped } = parseSaveFile(await f.text());
        for (const rec of records) { await putSave(rec); added++; }
        if (skipped) problems.push(`${f.name}: ${skipped} damaged ${skipped === 1 ? 'save' : 'saves'} skipped`);
      } catch (e) {
        problems.push(`${f.name}: ${(e as Error).message}`);
      }
    }
    const done = `Imported ${added} ${added === 1 ? 'save' : 'saves'} as new ${added === 1 ? 'entry' : 'entries'}.`;
    setMsg({ text: [added ? done : '', ...problems].filter(Boolean).join(' '), bad: !!problems.length });
    await refreshLocal();
  });

  const commitRename = () => run('Could not rename', async () => {
    if (!renaming) return;
    const entry = all.find((e) => e.key === renaming.key);
    const next = renaming.value.trim();
    setRenaming(null);
    if (!entry || !next || next === entry.name) return;
    if (entry.session) {
      if (!renameSessionIn(browserSessionStore(), entry.seed, next)) throw new Error('that broadcast is missing');
    } else {
      await renameSave(entry.id!, next);
    }
    await refreshLocal();
  });

  /** Deletes after the row's own confirmation, keeping what it takes to put the save back while this window is open. */
  const remove = (e: SaveEntry, everywhere: boolean) => run('Could not delete', async () => {
    setConfirming(null);
    if (e.session) {
      const store = browserSessionStore();
      const raw = store?.getItem(SESSION_PREFIX + e.seed);
      if (!store || !raw) throw new Error('that broadcast is missing');
      clearSession(e.seed);
      setUndo({ text: `Deleted “${e.name}”.`, restore: async () => {
        // A newer session of the same night is left as it is.
        if (!store.getItem(SESSION_PREFIX + e.seed)) store.setItem(SESSION_PREFIX + e.seed, raw);
      } });
    } else {
      const id = e.id!;
      const here = e.where === 'account' ? null : await getSave(id);
      const inAccount = e.where === 'account' || (everywhere && e.where !== 'device');
      const there = inAccount ? await cloudPull(id) : null;
      // The account goes first: if it refuses, nothing has been deleted.
      if (inAccount) await cloudDelete(id);
      if (here) await deleteSave(id);
      setUndo({ text: `Deleted “${e.name}”${there && here ? ' from this device and your account' : there ? ' from your account' : ''}.`, restore: async () => {
        if (here && !(await getSave(id))) await putSave(here);
        if (there) await cloudPush(there);
      } });
    }
    await refresh();
  });

  const restore = () => run('Could not undo', async () => {
    if (!undo) return;
    await undo.restore();
    setUndo(null);
    say('Restored ✓');
    await refresh();
  });

  return (
    <AccessibleDialog className="modal kit-theme" ariaLabelledBy={titleId} onClose={onClose} onClick={onClose}>
      <div className="modalcard wide savemgr" onClick={(e) => e.stopPropagation()}>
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
            <button className="btn primary" disabled={busy} onClick={save}>
              💾 Save now
            </button>
          </div>
        )}
        {me?.available && (
          <div className="saverow cloudrow">
            {signedIn ? (
              <>
                {me.avatar ? <img src={me.avatar} alt="" width={24} height={24} style={{ borderRadius: '50%' }} /> : null}
                <span>Signed in as <b>{me.name}</b> via {me.provider}</span>
                <button className="btn primary" disabled={busy} title="Copies saves both ways. Where the two differ, the newer one wins." onClick={sync}>{busy ? 'Working…' : '☁ Sync now'}</button>
                <button className="btn ghost" onClick={() => void signOut()}>Sign out</button>
                <button className="btn ghost" title="Delete all your cloud saves and portraits and sign out" onClick={async () => { if (window.confirm('Delete everything stored in your cloud account? Local saves stay on this device.')) { try { await deleteAccount(); say('Cloud data deleted.'); } catch (e) { fail('Could not delete cloud data', e); } } }}>Delete cloud data</button>
              </>
            ) : (
              <>
                <span>Play on more than one device?</span>
                <SignInButtons providers={me.providers ?? ['github']} />
                <span className="muted small">Optional. No password; we store only your saves and portraits. By signing in you agree to the <LegalLink path="/terms">Terms</LegalLink> and <LegalLink path="/privacy">Privacy Policy</LegalLink>.</span>
              </>
            )}
          </div>
        )}

        <div className="savetools">
          <input type="search" aria-label="Search saves" placeholder="Search name, seed or race…" value={search} onChange={(e) => setSearch(e.target.value)} />
          <label className="savesort">
            <span>Sort</span>
            <select className="kit-select" value={sort} onChange={(e) => setSort(e.target.value as SaveSort)}>
              <option value="newest">Newest first</option>
              <option value="oldest">Oldest first</option>
              <option value="name">Name</option>
              <option value="points">Most points</option>
            </select>
          </label>
          {signedIn && (
            <label className="savesort">
              <span>Where</span>
              <select className="kit-select" value={place} onChange={(e) => setPlace(e.target.value as PlaceFilter)}>
                <option value="all">Everywhere</option>
                <option value="device">On this device</option>
                <option value="account">In my account</option>
              </select>
            </label>
          )}
        </div>
        {!only && (
          <div className="savekinds" role="group" aria-label="Show">
            {KINDS.map(([value, label]) => (
              <button key={value} className="savekind" aria-pressed={kind === value} onClick={() => setKind(value)}>
                {label} <small>{value === 'all' ? all.length : all.filter((e) => e.kind === value).length}</small>
              </button>
            ))}
          </div>
        )}

        <div aria-live="polite">
          {undo && (
            <div className="saveundo">
              <span>{undo.text}</span>
              <button className="btn" disabled={busy} onClick={restore}>Undo</button>
              <IconButton className="btn ghost" label="Dismiss" icon="✕" onClick={() => setUndo(null)} />
            </div>
          )}
          {msg && <p className={`small ${msg.bad ? 'bad' : 'good'}`}>{msg.text}</p>}
        </div>

        <ul className="savelist">
          {shown.map((e) => {
            const [whereLabel, whereTitle] = WHERE_LABEL[e.where];
            return (
              <li key={e.key} className="saveitem">
                <div className="saveinfo">
                  {renaming?.key === e.key ? (
                    <form className="saverename" onSubmit={(ev) => { ev.preventDefault(); void commitRename(); }}>
                      <input aria-label={`New name for ${e.name}`} autoFocus value={renaming.value} maxLength={60} onChange={(ev) => setRenaming({ key: e.key, value: ev.target.value })} onKeyDown={(ev) => { if (ev.key === 'Escape') { ev.stopPropagation(); setRenaming(null); } }} />
                      <button className="btn primary" type="submit">Save name</button>
                      <button className="btn ghost" type="button" onClick={() => setRenaming(null)}>Cancel</button>
                    </form>
                  ) : (
                    <h3 title={e.name}>{e.name}</h3>
                  )}
                  <p className="savetags">
                    <span className={`savetag kind-${e.kind}`}>{KIND_LABEL[e.kind]}</span>
                    {e.auto && <span className="savetag">Autosave</span>}
                    {(signedIn || e.where !== 'device') && <span className={`savetag where-${e.where}`} title={whereTitle}>{whereLabel}</span>}
                  </p>
                  <p className="savecontents">{e.contents}</p>
                  <p className="savefacts">
                    {e.clock && <span>Election clock <b>{e.clock}</b></span>}
                    {e.points !== null && <span><b>{e.points}</b> pts</span>}
                    {e.calls !== null && <span><b>{e.calls}</b> {e.calls === 1 ? 'call' : 'calls'}</span>}
                    <span>Seed {e.seed}</span>
                    <span>Saved <b>{new Date(e.savedAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}</b></span>
                    {e.where === 'differs' && e.accountSavedAt !== undefined && <span>Account copy saved <b>{new Date(e.accountSavedAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}</b></span>}
                  </p>
                </div>
                {confirming === e.key ? (
                  <div className="saveactions saveconfirm" role="group" aria-label={`Delete ${e.name}?`}>
                    <span>Delete this save?</span>
                    {e.where === 'synced' || e.where === 'differs' ? (
                      <>
                        <button className="btn danger" autoFocus disabled={busy} title="Your account keeps it, so Sync brings it back" onClick={() => remove(e, false)}>This device only</button>
                        <button className="btn danger" disabled={busy} onClick={() => remove(e, true)}>Device and account</button>
                      </>
                    ) : (
                      <button className="btn danger" autoFocus disabled={busy} onClick={() => remove(e, false)}>Delete</button>
                    )}
                    <button className="btn ghost" onClick={() => setConfirming(null)}>Keep</button>
                  </div>
                ) : (
                  <div className="saveactions">
                    <button className="btn primary" disabled={busy} aria-label={`${e.kind === 'broadcast' ? 'Resume' : 'Open'} ${e.name}`} onClick={() => open(e)}>{e.kind === 'broadcast' ? 'Resume' : 'Open'}</button>
                    {e.where === 'account' && <button className="btn ghost" disabled={busy} onClick={() => keepHere(e)}>Copy to device</button>}
                    {e.where === 'differs' && <button className="btn ghost" disabled={busy} title="Adds the account version as a second save" onClick={() => takeAccountCopy(e)}>Get account copy</button>}
                    {e.where !== 'account' && <button className="btn ghost" aria-label={`Rename ${e.name}`} onClick={() => { setConfirming(null); setRenaming({ key: e.key, value: e.name }); }}>Rename</button>}
                    <button className="btn ghost" disabled={busy} aria-label={`Duplicate ${e.name}`} onClick={() => duplicate(e)}>Duplicate</button>
                    <button className="btn ghost" disabled={busy} aria-label={`Export ${e.name} to a file`} onClick={() => exportEntries([e])}>Export</button>
                    <button className="btn ghost" aria-label={`Delete ${e.name}`} onClick={() => { setRenaming(null); setConfirming(e.key); }}>Delete</button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        {local && shown.length === 0 && <p className="muted pad">{all.length ? 'No saves match. Clear the search or pick All.' : 'No saves yet.'}</p>}
        <p className="muted small">
          Saves on this device restore the exact moment: votes counted, calls, rival calls, polls and charts. Broadcasts and full cycles save as you play.{signedIn ? ' Sync copies saves both ways; where two copies differ, the newer one wins.' : ' Export a file to move a save to another device.'}
        </p>

        <div className="mfoot">
          <input ref={file} type="file" accept="application/json,.json" multiple hidden onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ''; if (files.length) void importFiles(files); }} />
          <button className="btn" disabled={busy} onClick={() => file.current?.click()}>
            Import from file…
          </button>
          <button className="btn" disabled={busy || !shown.length} onClick={() => exportEntries(shown)}>
            Export {shown.length === all.length ? 'all' : 'shown'} ({shown.length})
          </button>
          <button className="btn" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </AccessibleDialog>
  );
}
