import { useEffect, useMemo, useRef, useState } from 'react';
import type { Scenario } from '../sim/types';
import { Fit } from './BroadcasterParts';
import { ProgramPicture } from './broadcaster-program';
import { loadDistricts } from './HouseDistrictMap';
import {
  BROADCAST_OUTPUT_CHANNEL,
  animationElapsedMs,
  decodeOutputMessage,
  encodeOutputMessage,
  restoreOutputPicture,
  seekAnimations,
  type BroadcastOutputFrame,
  type OutputPictureCache,
} from './broadcaster-output';

/** Pure view of one output frame: the on-air picture only, scaled to fill the window. */
export function BroadcastOutputView({ frame, scenario }: { frame: BroadcastOutputFrame | null; scenario: Scenario | null }) {
  const root = useRef<HTMLDivElement>(null);
  const pictureCache = useRef<OutputPictureCache | null>(null);
  const picture = useMemo(() => {
    if (!frame || !scenario) { pictureCache.current = null; return null; }
    const restored = restoreOutputPicture(frame, scenario, pictureCache.current);
    pictureCache.current = restored.cache;
    return restored;
  }, [frame, scenario]);
  const presentedId = frame?.presented?.id ?? null;
  const leadIn = frame?.leadIn ?? false;
  const animationStartedAt = frame?.animationStartedAt ?? null;
  useEffect(() => {
    const element = root.current;
    if (!element || presentedId === null || animationStartedAt === null) return;
    const sync = () => {
      const elapsed = animationElapsedMs(animationStartedAt);
      if (elapsed <= 0) return;
      for (const target of element.querySelectorAll('.call-graphic, .observer-leadin, .observer-batch, .observer-closing, .ec-card, .primary-night-open-layer')) {
        seekAnimations(target, elapsed);
      }
    };
    sync();
    const raf = requestAnimationFrame(sync);
    return () => cancelAnimationFrame(raf);
  }, [presentedId, leadIn, animationStartedAt]);
  const stagePhase = frame?.stage.phase ?? 'idle';
  const stageKind = frame?.stage.kind ?? 'cut';
  const stageStartedAt = frame?.stageStartedAt ?? null;
  useEffect(() => {
    const element = root.current;
    if (!element || stagePhase === 'idle' || stageStartedAt === null) return;
    const sync = () => {
      const elapsed = animationElapsedMs(stageStartedAt);
      if (elapsed <= 0) return;
      for (const target of element.querySelectorAll('.bcr-layer')) seekAnimations(target, elapsed, false);
      for (const target of element.querySelectorAll('.observer-wipe, .bcr-stinger')) seekAnimations(target, elapsed);
    };
    sync();
    const raf = requestAnimationFrame(sync);
    return () => cancelAnimationFrame(raf);
  }, [stagePhase, stageKind, stageStartedAt]);
  if (!frame || !scenario || !picture) return <div ref={root} className="bcr-app bcr-output is-standby" data-output-window="standby" aria-hidden="true" />;
  return <div ref={root} className="bcr-app bcr-output" data-output-window="picture">
    <Fit className="bcr-output-fit" fill={(frame.stage.kind === 'stinger' && frame.stage.phase !== 'idle') || (!!frame.presented && frame.presented.kind !== 'alert')}>
      <ProgramPicture
        game={picture.game}
        air={picture.air}
        station={frame.station}
        year={picture.game.scenario.env.year}
        primarySeason={frame.primarySeason}
        primaryParties={frame.primaryParties}
        nightOver={frame.nightOver}
        program={frame.program}
        programBoard={frame.programBoard}
        page={frame.page}
        stage={frame.stage}
        animationStartedAt={frame.animationStartedAt}
        presented={frame.presented}
        leadIn={frame.leadIn}
        overlayHeld={frame.overlayHeld}
        lt={frame.lt}
        banners={frame.banners}
        crawlAuto={frame.crawlAuto}
        crawlLines={frame.crawlLines}
        headline={frame.headline}
      />
    </Fit>
  </div>;
}

/** Native output window route (`?output=1`): listens for the control room's picture and never shows controls. */
export function BroadcastOutput() {
  const [frame, setFrame] = useState<BroadcastOutputFrame | null>(null);
  const [scenario, setScenario] = useState<Scenario | null>(null);
  const cache = useRef<{ sourceId: string; scenario: Scenario } | null>(null);

  useEffect(() => {
    document.documentElement.classList.add('dd-output-window');
    document.title = 'Decision Desk - Broadcast Output';
    // Fetch the House geography before the first race is shown.
    void loadDistricts().catch(() => { /* the map retries when it mounts */ });
    return () => document.documentElement.classList.remove('dd-output-window');
  }, []);

  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    const channel = new BroadcastChannel(BROADCAST_OUTPUT_CHANNEL);
    let timer: ReturnType<typeof setInterval> | null = null;
    const request = () => channel.postMessage(encodeOutputMessage({ type: 'ready' }));
    const stopAsking = () => { if (timer !== null) { clearInterval(timer); timer = null; } };
    channel.onmessage = (event) => {
      const message = decodeOutputMessage(event.data);
      if (!message || message.type === 'ready') return;
      if (message.type === 'stop') {
        if (cache.current?.sourceId === message.sourceId) {
          cache.current = null;
          setFrame(null);
          setScenario(null);
        }
        return;
      }
      const incoming = message.frame;
      if (incoming.scenario) cache.current = { sourceId: incoming.sourceId, scenario: incoming.scenario };
      const nextScenario = incoming.scenario ?? (cache.current?.sourceId === incoming.sourceId ? cache.current.scenario : undefined);
      if (!nextScenario) { request(); return; }
      stopAsking();
      setScenario(nextScenario);
      setFrame(incoming);
    };
    request();
    timer = setInterval(request, 500);
    return () => {
      stopAsking();
      channel.close();
    };
  }, []);

  return <BroadcastOutputView frame={frame} scenario={scenario} />;
}
