import { useEffect, useMemo, useRef, useState } from 'react';
import type { CloseRaceSnapshot, ElectionBulletin, PollClosing } from './election-bulletins';
import { fmtCloseHour } from './format';
import { loadPortraitSource } from './portrait-store';
import { PollClosingGraphic, POLLS_CLOSING_DURATION_MS } from './PollClosingGraphic';
import { TooCloseGraphic, TOO_CLOSE_DURATION_MS } from './TooCloseGraphic';

const chunk = <T,>(values: T[], size: number) => Array.from({ length: Math.ceil(values.length / size) }, (_, index) => values.slice(index * size, (index + 1) * size));
import { CueMuteButton } from './CueMuteButton';
import { playCue, stopCue } from './audio-cues';
export type BulletinPage = { kind: 'closings'; states: PollClosing[] } | { kind: 'too-close'; race: CloseRaceSnapshot };

/** Each closing time gets its own countdown, and every close race gets the full
 * portrait board. These pages still describe only the completed interval. */
export function bulletinPages(bulletin: ElectionBulletin): BulletinPage[] {
  const times = new Map<number, PollClosing[]>();
  for (const state of bulletin.closings) {
    const states = times.get(state.closeT) ?? [];
    states.push(state);
    times.set(state.closeT, states);
  }
  return [
    ...[...times.entries()].sort(([a], [b]) => a - b).flatMap(([, states]) => chunk(states, 12).map(states => ({ kind: 'closings' as const, states }))),
    ...bulletin.tooClose.map(race => ({ kind: 'too-close' as const, race })),
  ];
}
export const bulletinPageDuration = (page: BulletinPage) => page.kind === 'closings' ? POLLS_CLOSING_DURATION_MS : TOO_CLOSE_DURATION_MS;


/** Broadcast interstitials have a locked camera and no audio side effects. They
 * display frozen completed-turn facts; viewing or skipping never makes a call. */
export function ElectionBulletinGraphic({ bulletin, year, network, onContinue, autoAdvance = true, continueLabel = 'Return to game →' }: {
  bulletin: ElectionBulletin; year: number; network: string; onContinue: () => void; autoAdvance?: boolean; continueLabel?: string;
}) {
  const pages = useMemo(() => bulletinPages(bulletin), [bulletin]);
  const [pageIndex, setPageIndex] = useState(0);
  const [ready, setReady] = useState(false);
  const [replay, setReplay] = useState(0);
  const dialog = useRef<HTMLDivElement>(null);
  const nextButton = useRef<HTMLButtonElement>(null);
  const latestContinue = useRef(onContinue);
  latestContinue.current = onContinue;
  const page = pages[pageIndex];
  const closing = page?.kind === 'closings';
  useEffect(() => {
    if (!closing) return;
    playCue('polls-close');
    return () => stopCue(1200);
  }, [closing, pageIndex, replay]);
  const advance = () => pageIndex + 1 < pages.length ? setPageIndex(value => value + 1) : onContinue();

  useEffect(() => {
    let cancelled = false;
    Promise.allSettled([
      document.fonts.load('400 96px ElectionReference', 'POLLS CLOSED TOO CLOSE TO CALL'),
      document.fonts.load('700 96px StateResultCondensed', 'PRESIDENT 49.5'),
      document.fonts.load('400 96px PresidentialCondensed', 'BIDEN 2,471,982'),
      document.fonts.load('600 96px PresidentialCondensed', '49.5%'),
      ...bulletin.tooClose.flatMap(race => race.candidates.map(({ candidate }) => loadPortraitSource(candidate).then(source => {
        if (!source) return;
        const image = new Image(); image.src = source;
        return image.decode().catch(() => {});
      }))),
    ]).then(() => { if (!cancelled) setReady(true); });
    return () => { cancelled = true; };
  }, [bulletin]);
  useEffect(() => {
    if (!autoAdvance || !ready || !page) return;
    const timer = window.setTimeout(() => {
      if (pageIndex + 1 < pages.length) setPageIndex(value => value + 1);
      else latestContinue.current();
    }, bulletinPageDuration(page));
    return () => window.clearTimeout(timer);
  }, [autoAdvance, ready, pageIndex, pages.length, page, replay]);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const siblings = Array.from(dialog.current?.parentElement?.children ?? []).filter(element => element !== dialog.current) as HTMLElement[];
    const priorInert = siblings.map(element => element.inert);
    siblings.forEach(element => { element.inert = true; });
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    nextButton.current?.focus({ preventScroll: true });
    return () => {
      siblings.forEach((element, index) => { element.inert = priorInert[index]; });
      document.body.style.overflow = overflow;
      if (previous?.isConnected) previous.focus({ preventScroll: true });
    };
  }, []);

  if (!page) return null;
  const attribution = page.kind === 'too-close' ? page.race.networks?.join(' + ') ?? network : network;
  const timing = page.kind === 'too-close' && page.race.projectedAt !== undefined
    ? `${fmtCloseHour(page.race.projectedAt)} ET · status projection recorded`
    : `${fmtCloseHour(bulletin.fromT)} – ${fmtCloseHour(bulletin.toT)} ET · completed-interval update`;
  return <div ref={dialog} className="election-bulletin-dialog" role="dialog" aria-modal="true" aria-labelledby="election-bulletin-title" onKeyDown={event => {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onContinue(); }
    if (event.key === 'Tab') {
      const buttons = Array.from(dialog.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? []);
      if (!buttons.length) return;
      const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
      event.preventDefault(); buttons[(index + (event.shiftKey ? -1 : 1) + buttons.length) % buttons.length]?.focus();
    }
  }}>
    <div className="election-bulletin-screen">
      <section key={`${pageIndex}:${replay}`} className={`election-bulletin-art ${closing ? 'is-closings' : 'is-too-close'}`} data-ready={ready}>
        {page.kind === 'closings'
          ? <PollClosingGraphic states={page.states} year={year} ready={ready}/>
          : <TooCloseGraphic race={page.race} year={year} ready={ready}/>}
      </section>
    </div>
    <footer className="election-bulletin-controls"><div><b>{closing ? 'POLLS-CLOSING REPORT' : 'TOO CLOSE TO CALL'}</b><span>{attribution} · {pageIndex + 1} / {pages.length} · {timing}</span></div><div><CueMuteButton/><button type="button" className="btn" onClick={() => { setPageIndex(0); setReplay(value => value + 1); }}>Replay update</button>{pageIndex + 1 < pages.length && <button type="button" className="btn" onClick={onContinue}>Skip update</button>}<button type="button" className="btn primary" ref={nextButton} onClick={advance}>{pageIndex + 1 < pages.length ? 'Next update →' : continueLabel}</button></div></footer>
  </div>;
}
