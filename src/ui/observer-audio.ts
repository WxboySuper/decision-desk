/** The sound of an observer broadcast.
 *
 *  Background music: two recorded tracks by Kevin MacLeod (incompetech.com, CC BY 4.0, see
 *  public/audio/music/CREDITS.md): "News Theme" while the night is young and "Dangerous" once most races are
 *  called, crossfading as the night fills up. Cues: orchestral stingers for calls, a 270 projection, retractions and
 *  the polls-closing countdown. The cues are original arrangements; the pitched instruments are single-note
 *  recordings of the FluidR3 GM SoundFont (CC BY 3.0, see public/audio/orchestra/CREDITS.md), and the snare, bass
 *  drum and cymbals are synthesized. If a recording cannot be loaded, a synthesized stand-in plays instead so the
 *  broadcast is never silent. */

import { PIECES, type PieceId } from './observer-pieces';

type StingerKind = 'call' | 'president' | 'retraction' | 'closing' | 'notification' | 'projection';

const LEGACY_KEY = 'decision-desk:audio:observer-muted';
const MUSIC_KEY = 'decision-desk:audio:observer-music-muted';
const SFX_KEY = 'decision-desk:audio:observer-sfx-muted';
const SFX_VOLUME_KEY = 'decision-desk:audio:observer-sfx-volume';
const DEFAULT_SFX_VOLUME = 0.2;
const readFlag = (key: string, fallback: boolean) => { try { const v = localStorage.getItem(key); return v === null ? fallback : v === 'true'; } catch { return fallback; } };
const midi = (n: number) => 440 * Math.pow(2, (n - 69) / 12);

/** Tempo the cues are written to (a quarter note is 60 / SCORE_BPM seconds). */
export const SCORE_BPM = 104;

/** The two background tracks and when each plays. */
const BED_TRACKS = { news: '/audio/music/news-theme.mp3', dangerous: '/audio/music/dangerous.mp3' } as const;
type BedId = keyof typeof BED_TRACKS;
/** The broadcast's projection cue: a finished recording that slams about two seconds in. */
/** Named cue slots let later recordings replace individual cues without changing event playback. */
export const CUE_TRACKS = { projection: '/audio/projection.mp3', call: '', president: '', retraction: '', closing: '', notification: '' } as const;
const PROJECTION_TRACK = CUE_TRACKS.projection;
const PROJECTION_LEVEL = 1;
/** The tracks are mastered at different loudness. "News Theme" is the louder file, so it is turned down to sit under the
 *  early night, and "Dangerous" is lifted so the tense stretch is the loudest music of the night. */
const BED_LEVEL: Record<BedId, number> = { news: 0.38, dangerous: 1.1 };
/** The night turns tense once this much of the arrangement is wanted, and relaxes again below the lower mark. */
const TENSE_ABOVE = 0.72;
const RELAXED_BELOW = 0.62;

/** The recorded voices: where they live under /audio/orchestra and the MIDI range recorded for each. */
const VOICES = {
  trumpet: { folder: 'trumpet', range: [55, 84] },
  horn: { folder: 'french_horn', range: [45, 72] },
  strings: { folder: 'string_ensemble_1', range: [57, 72] },
  flute: { folder: 'flute', range: [72, 93] },
  tuba: { folder: 'tuba', range: [36, 46] },
  timpani: { folder: 'timpani', range: [36, 60] },
} as const satisfies Record<string, { folder: string; range: readonly [number, number] }>;
export type Voice = keyof typeof VOICES;
const NOTE_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
/** File name of a recorded note, in the flat notation the files use (Bb4, not A#4). */
export const sampleName = (n: number) => `${NOTE_NAMES[n % 12]}${Math.floor(n / 12) - 1}`;
/** The recorded note closest to `n`, and the playback rate that retunes it. Notes outside the range are shifted. */
export function nearestSample(voice: Voice, n: number): { note: number; rate: number } {
  const [lo, hi] = VOICES[voice].range;
  const note = Math.max(lo, Math.min(hi, Math.round(n)));
  return { note, rate: Math.pow(2, (n - note) / 12) };
}
type SampleSpec = readonly [Voice, number];
/** The 24 voice-note pairs actually played by live stingers (`fanfareChord` and `playStinger`). */
const LIVE_STINGER_SAMPLES: readonly SampleSpec[] = [
  ['trumpet', 60], ['trumpet', 64], ['trumpet', 67], ['trumpet', 72], ['trumpet', 76], ['trumpet', 79], ['trumpet', 84],
  ['horn', 48], ['horn', 55], ['horn', 60], ['horn', 64],
  ['strings', 60], ['strings', 64], ['strings', 67], ['strings', 72],
  ['flute', 72], ['flute', 76], ['flute', 79], ['flute', 84],
  ['tuba', 36],
  ['timpani', 36], ['timpani', 41], ['timpani', 48], ['timpani', 55],
];
const SAMPLE_LOAD_CONCURRENCY = 4;
const allSamples = (): SampleSpec[] => {
  const specs: SampleSpec[] = [];
  for (const voice of Object.keys(VOICES) as Voice[]) {
    const [lo, hi] = VOICES[voice].range;
    for (let note = lo; note <= hi; note++) specs.push([voice, note]);
  }
  return specs;
};
const BED_TRACKS_COUNT = Object.keys(BED_TRACKS).length;
const bedCache = new Map<string, Promise<AudioBuffer | null>>();
const sampleCache = new Map<string, AudioBuffer>();
const loadSample = async (ctx: BaseAudioContext, voice: Voice, note: number, isActive?: () => boolean): Promise<AudioBuffer | null> => {
  const url = `/audio/orchestra/${VOICES[voice].folder}/${sampleName(note)}.mp3`;
  const cached = sampleCache.get(url);
  if (cached) return cached;
  try {
    const response = await fetch(url);
    if (!response.ok || (isActive && !isActive())) return null;
    const bytes = await response.arrayBuffer();
    if (isActive && !isActive()) return null;
    const buffer = await ctx.decodeAudioData(bytes);
    sampleCache.set(url, buffer);
    return buffer;
  } catch {
    return null;
  }
};

export class ObserverScore {
  /** 'loading' until the recordings arrive; the march waits for them. 'failed' means synthesized stand-ins. */
  private samplesState: 'idle' | 'loading' | 'ready' | 'failed' = 'idle';
  private banks = new Map<Voice, Map<number, AudioBuffer>>();
  private ctx: BaseAudioContext | null = null;
  private master: GainNode | null = null;
  private bed: GainNode | null = null;
  private effects: GainNode | null = null;
  private activeCue: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private brassWave: PeriodicWave | null = null;
  private reedWave: PeriodicWave | null = null;
  private running = false;
  private bedBuffers = new Map<BedId, AudioBuffer>();
  private bedVoices = new Map<BedId, { source: AudioBufferSourceNode; gain: GainNode }>();
  private bedWanted: BedId = 'news';
  private bedLoading = false;
  private projection: AudioBuffer | null = null;
  private projectionVoice: AudioBufferSourceNode | null = null;
  private musicMuted: boolean;
  private sfxMuted: boolean;
  private sfxVolume: number;
  private ducks = 0;
  private externalMusic = false;
  private intensity = 0.6;
  private listeners = new Set<() => void>();

  constructor() {
    // The old single mute switch muted everything; honor it until the two new switches have been used.
    const legacy = readFlag(LEGACY_KEY, false);
    this.musicMuted = readFlag(MUSIC_KEY, legacy);
    this.sfxMuted = readFlag(SFX_KEY, legacy);
    try {
      const stored = Number(localStorage.getItem(SFX_VOLUME_KEY));
      this.sfxVolume = localStorage.getItem(SFX_VOLUME_KEY) === null ? DEFAULT_SFX_VOLUME : Math.max(0, Math.min(1, stored));
    } catch { this.sfxVolume = DEFAULT_SFX_VOLUME; }
  }

  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  /** The background march. */
  isMusicMuted = () => this.musicMuted;
  isDucked = () => this.ducks > 0;
  /** Silence only the built-in bed while a local playlist owns background music. */
  setExternalMusic(active: boolean) { this.externalMusic = active; if (!active && this.ctx && !this.musicMuted) void this.loadBed(); this.syncBed(); this.applyGain(); }
  /** Stingers and cues for calls, 270, retractions and poll closings. */
  isSfxMuted = () => this.sfxMuted;
  getSfxVolume = () => this.sfxVolume;
  private emit() { this.listeners.forEach(fn => fn()); }

  setMusicMuted(muted: boolean) {
    this.musicMuted = muted;
    try { localStorage.setItem(MUSIC_KEY, String(muted)); } catch { /* the session still works */ }
    this.applyGain();
    this.syncBed();
    if (!muted) void this.start();
    this.emit();
  }

  setSfxMuted(muted: boolean) {
    this.sfxMuted = muted;
    if (muted) this.stopProjection(); // it plays past the master gain, so muting has to stop it
    try { localStorage.setItem(SFX_KEY, String(muted)); } catch { /* the session still works */ }
    this.applyGain();
    if (!muted) void this.start();
    this.emit();
  }

  setSfxVolume(value: number) {
    this.sfxVolume = Math.max(0, Math.min(1, Number.isFinite(value) ? value : DEFAULT_SFX_VOLUME));
    try { localStorage.setItem(SFX_VOLUME_KEY, String(this.sfxVolume)); } catch { /* the session still works */ }
    this.applyGain();
    this.emit();
  }

  /** 0..1: how much of the orchestra plays. The desk raises it as the night fills up with calls. */
  setIntensity(value: number) {
    this.intensity = Math.max(0, Math.min(1, value));
    const wanted: BedId = this.bedWanted === 'news' ? (this.intensity >= TENSE_ABOVE ? 'dangerous' : 'news') : (this.intensity < RELAXED_BELOW ? 'news' : 'dangerous');
    if (wanted !== this.bedWanted) { this.bedWanted = wanted; this.syncBed(); }
  }

  /** Fetch and decode both background tracks once. */
  private async loadBed(): Promise<void> {
    const ctx = this.ctx;
    if (!ctx || this.bedLoading || this.bedBuffers.size === BED_TRACKS_COUNT) return;
    this.bedLoading = true;
    await Promise.all((Object.keys(BED_TRACKS) as BedId[]).map(async id => {
      if (this.bedBuffers.has(id)) return;
      let loading = bedCache.get(BED_TRACKS[id]);
      if (!loading) {
        loading = fetch(BED_TRACKS[id]).then(r => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status))))).then(bytes => ctx.decodeAudioData(bytes)).catch(() => null);
        bedCache.set(BED_TRACKS[id], loading);
      }
      const buffer = await loading;
      if (buffer) this.bedBuffers.set(id, buffer);
    }));
    this.bedLoading = false;
    this.syncBed();
  }

  private async loadProjection(): Promise<void> {
    const ctx = this.ctx;
    if (!ctx || this.projection) return;
    try {
      const response = await fetch(PROJECTION_TRACK);
      if (!response.ok) return;
      const buffer = await ctx.decodeAudioData(await response.arrayBuffer());
      if (this.ctx === ctx) this.projection = buffer;
    } catch { /* the call fanfare stands in */ }
  }

  /** The recording is already mastered, so it skips the hall and compressor. Returns false until it has loaded. */
  private playProjection(t: number): boolean {
    const ctx = this.ctx;
    if (!ctx || !this.projection) return false;
    this.stopProjection();
    const source = ctx.createBufferSource();
    source.buffer = this.projection;
    const gain = ctx.createGain();
    gain.gain.value = PROJECTION_LEVEL;
    source.connect(gain); gain.connect(this.effects ?? ctx.destination);
    source.start(t);
    this.projectionVoice = source;
    return true;
  }

  private stopProjection() {
    try { this.projectionVoice?.stop(); } catch { /* already stopped */ }
    this.projectionVoice = null;
  }

  /** Stop the current event cue when its graphic leaves the screen. */
  stopStinger() {
    const cue = this.activeCue;
    if (!cue || !this.ctx) return;
    const now = this.ctx.currentTime;
    cue.gain.cancelScheduledValues(now);
    cue.gain.setTargetAtTime(0.0001, now, 0.025);
    window.setTimeout(() => { try { cue.disconnect(); } catch { /* already disconnected */ } }, 160);
    this.activeCue = null;
    this.stopProjection();
  }

  /** Make the right track play (looping) and the other fade away; silence it all while the music is off. */
  private syncBed() {
    const ctx = this.ctx;
    if (!ctx || !this.bed) return;
    const now = ctx.currentTime;
    for (const [id, voice] of [...this.bedVoices]) {
      if (this.musicMuted || id !== this.bedWanted) {
        voice.gain.gain.setTargetAtTime(0.0001, now, 0.7);
        const { source } = voice;
        window.setTimeout(() => { try { source.stop(); } catch { /* already stopped */ } }, 3500);
        this.bedVoices.delete(id);
      }
    }
    if (this.musicMuted || this.bedVoices.has(this.bedWanted)) return;
    const buffer = this.bedBuffers.get(this.bedWanted);
    if (!buffer) return;
    const source = ctx.createBufferSource();
    source.buffer = buffer; source.loop = true;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.setTargetAtTime(BED_LEVEL[this.bedWanted], now, 0.9);
    source.connect(gain); gain.connect(this.bed);
    source.start(now);
    this.bedVoices.set(this.bedWanted, { source, gain });
  }

  /** Wire the signal path: everything meets at `master`, which feeds a dry path and a hall reverb. */
  private build(ctx: BaseAudioContext) {
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.bed = ctx.createGain();
    this.effects = ctx.createGain();
    const compressor = ctx.createDynamicsCompressor();
    const tone = ctx.createBiquadFilter();
    tone.type = 'lowpass'; tone.frequency.value = 9500;
    const dry = ctx.createGain(); dry.gain.value = 0.8;
    const wet = ctx.createGain(); wet.gain.value = 0.55;
    const hall = ctx.createConvolver();
    const seconds = 2.4, length = Math.floor(ctx.sampleRate * seconds);
    const impulse = ctx.createBuffer(2, length, ctx.sampleRate);
    for (let channel = 0; channel < 2; channel++) {
      const data = impulse.getChannelData(channel);
      for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / length, 2.6);
    }
    hall.buffer = impulse;
    this.bed.connect(this.master);
    this.effects.connect(this.master);
    this.master.connect(dry); dry.connect(tone);
    this.master.connect(hall); hall.connect(wet); wet.connect(tone);
    // A gentle compressor (the default squashes a full orchestra flat) with make-up gain, so soft and full arrangements differ.
    compressor.threshold.value = -14; compressor.knee.value = 14; compressor.ratio.value = 3; compressor.attack.value = 0.01; compressor.release.value = 0.25;
    const makeup = ctx.createGain(); makeup.gain.value = 1.7;
    tone.connect(compressor); compressor.connect(makeup); makeup.connect(ctx.destination);
    const noiseLength = ctx.sampleRate * 2;
    this.noiseBuffer = ctx.createBuffer(1, noiseLength, ctx.sampleRate);
    const noise = this.noiseBuffer.getChannelData(0);
    for (let i = 0; i < noiseLength; i++) noise[i] = Math.random() * 2 - 1;
    // Brass: every harmonic, strongest in the low-middle. Reed: odd harmonics only, the hollow clarinet sound.
    const harmonics = 24;
    const imag = new Float32Array(harmonics + 1), reedImag = new Float32Array(harmonics + 1);
    for (let n = 1; n <= harmonics; n++) { imag[n] = (1 / Math.pow(n, 1.05)) * (n >= 2 && n <= 4 ? 1.35 : 1); reedImag[n] = n % 2 === 1 ? 1 / (n * n * 0.4 + 0.6) : 0; }
    this.brassWave = ctx.createPeriodicWave(new Float32Array(harmonics + 1), imag);
    this.reedWave = ctx.createPeriodicWave(new Float32Array(harmonics + 1), reedImag);
    this.applyGain();
  }

  /** Fetch and decode the requested recorded notes with bounded concurrency. Resolves when ready (or failed). */
  private async loadSamples(samples: readonly SampleSpec[] = LIVE_STINGER_SAMPLES): Promise<void> {
    const ctx = this.ctx;
    if (!ctx || this.samplesState === 'loading' || this.samplesState === 'ready') return;
    this.samplesState = 'loading';
    let next = 0;
    const isActive = () => this.ctx === ctx;
    const worker = async () => {
      while (next < samples.length) {
        if (!isActive()) return;
        const [voice, note] = samples[next++];
        const buffer = await loadSample(ctx, voice, note, isActive);
        if (!isActive()) return;
        if (buffer) {
          let bank = this.banks.get(voice);
          if (!bank) {
            bank = new Map<number, AudioBuffer>();
            this.banks.set(voice, bank);
          }
          bank.set(note, buffer);
        }
      }
    };
    const workers = Math.min(SAMPLE_LOAD_CONCURRENCY, samples.length);
    await Promise.all(Array.from({ length: workers }, () => worker()));
    if (!isActive()) return;
    const loaded = [...this.banks.values()].reduce((sum, bank) => sum + bank.size, 0);
    this.samplesState = loaded > 0 ? 'ready' : 'failed';
  }

  /** Browsers require a gesture before audio can play; call this from any click or key press. */
  async start() {
    if (this.musicMuted && this.sfxMuted) return;
    try {
      if (!this.ctx) {
        const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!Ctor) return;
        this.build(new Ctor());
      }
      if (!this.sfxMuted) { void this.loadSamples(LIVE_STINGER_SAMPLES); void this.loadProjection(); }
      if (!this.musicMuted && !this.externalMusic) void this.loadBed();
      const live = this.ctx as AudioContext;
      if (live.state === 'suspended') await live.resume();
      this.running = true;
      this.syncBed();
    } catch { /* audio is optional */ }
  }

  stop() {
    this.running = false;
    for (const voice of this.bedVoices.values()) { try { voice.source.stop(); } catch { /* already stopped */ } }
    this.bedVoices.clear(); this.bedBuffers.clear(); this.bedLoading = false;
    void (this.ctx as AudioContext | null)?.close?.();
    this.ctx = null; this.master = null; this.bed = null; this.effects = null; this.activeCue = null; this.noiseBuffer = null; this.brassWave = null; this.reedWave = null;
    this.samplesState = 'idle'; this.banks.clear();
    this.projectionVoice = null; this.projection = null;
  }

  /** Lower the bed while a graphic is on air. Calls nest, so overlapping graphics stay ducked. */
  duck(on: boolean) {
    this.ducks = Math.max(0, this.ducks + (on ? 1 : -1));
    this.applyGain();
  }

  private applyGain() {
    if (!this.ctx || !this.master || !this.bed) return;
    const now = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(this.musicMuted ? 0 : 0.9, now, 0.05);
    this.effects!.gain.setTargetAtTime(this.sfxMuted ? 0 : this.sfxVolume, now, 0.05);
    this.bed.gain.setTargetAtTime(this.musicMuted || this.externalMusic ? 0 : this.ducks > 0 ? 0.14 : 0.5, now, 0.3);
  }

  // ---- instruments -------------------------------------------------------------------------------------------

  private vibrato(osc: OscillatorNode, start: number, length: number, depthCents: number) {
    if (length < 0.4) return;
    const lfo = this.ctx!.createOscillator();
    const depth = this.ctx!.createGain();
    lfo.frequency.value = 5.2 + Math.random() * 0.8;
    depth.gain.setValueAtTime(0, start);
    depth.gain.linearRampToValueAtTime(depthCents, start + Math.min(0.45, length * 0.6));
    lfo.connect(depth); depth.connect(osc.detune);
    lfo.start(start); lfo.stop(start + length + 0.05);
  }

  /** A pitched voice: custom wave, a low-pass whose cutoff opens on the attack, and an amplitude envelope. */
  private note(freq: number, start: number, length: number, gain: number, dest: AudioNode, o: {
    wave?: PeriodicWave | null; type?: OscillatorType; attack?: number; release?: number; from?: number; to?: number; vib?: number; detune?: number; q?: number;
  }) {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    if (o.wave) osc.setPeriodicWave(o.wave); else osc.type = o.type ?? 'sawtooth';
    osc.frequency.value = freq; osc.detune.value = o.detune ?? 0;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass'; filter.Q.value = o.q ?? 0.7;
    filter.frequency.setValueAtTime(o.from ?? 500, start);
    filter.frequency.exponentialRampToValueAtTime(o.to ?? 2200, start + (o.attack ?? 0.05) * 1.6);
    const g = ctx.createGain();
    const attack = o.attack ?? 0.05;
    const release = Math.min(o.release ?? 0.15, length * 0.5);
    g.gain.setValueAtTime(0.0001, start);
    g.gain.exponentialRampToValueAtTime(gain, start + attack);
    g.gain.setValueAtTime(gain, Math.max(start + attack, start + length - release));
    g.gain.exponentialRampToValueAtTime(0.0001, start + length);
    osc.connect(filter); filter.connect(g); g.connect(dest);
    if (o.vib) this.vibrato(osc, start, length, o.vib);
    osc.start(start); osc.stop(start + length + 0.06);
  }

  /** Play a recorded note retuned to `n`, with a short fade at both ends. False if that voice is not loaded. */
  private sample(voice: Voice, n: number, start: number, length: number, gain: number, dest: AudioNode, o: { attack?: number; release?: number } = {}): boolean {
    const ctx = this.ctx!;
    const bank = this.banks.get(voice);
    if (!bank || bank.size === 0) return false;
    const pick = nearestSample(voice, n);
    let buffer = bank.get(pick.note);
    let rate = pick.rate;
    if (!buffer) {
      const fallback = [...bank.entries()].sort((x, y) => Math.abs(x[0] - n) - Math.abs(y[0] - n))[0];
      if (!fallback) return false;
      buffer = fallback[1];
      rate = Math.pow(2, (n - fallback[0]) / 12);
    }
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = rate;
    const g = ctx.createGain();
    const attack = o.attack ?? 0.02;
    const release = Math.min(o.release ?? 0.2, length * 0.6);
    g.gain.setValueAtTime(0.0001, start);
    g.gain.exponentialRampToValueAtTime(gain, start + attack);
    g.gain.setValueAtTime(gain, Math.max(start + attack, start + length - release));
    g.gain.exponentialRampToValueAtTime(0.0001, start + length + 0.02);
    source.connect(g); g.connect(dest);
    source.start(start); source.stop(start + length + 0.05);
    return true;
  }

  private trumpet(n: number, start: number, length: number, gain: number, dest: AudioNode) {
    if (this.sample('trumpet', n, start, length, gain * 3.2, dest, { attack: 0.025, release: 0.18 })) return;
    for (const detune of [-9, 8]) this.note(midi(n), start, length, gain * 0.6, dest, { wave: this.brassWave, attack: 0.05, from: 600, to: 2600, vib: 6, detune, release: 0.14, q: 1.4 });
  }
  private horn(n: number, start: number, length: number, gain: number, dest: AudioNode) {
    if (this.sample('horn', n, start, length, gain * 3.2, dest, { attack: 0.05, release: 0.3 })) return;
    for (const detune of [-6, 6]) this.note(midi(n), start, length, gain * 0.6, dest, { wave: this.brassWave, attack: 0.12, from: 260, to: 900, vib: 4, detune, release: 0.25 });
  }
  private strings(n: number, start: number, length: number, gain: number, dest: AudioNode) {
    if (this.sample('strings', n, start, length, gain * 3.2, dest, { attack: 0.18, release: 0.5 })) return;
    for (const detune of [-11, -4, 5, 12]) this.note(midi(n), start, length, gain * 0.5, dest, { type: 'sawtooth', attack: 0.3, from: 450, to: 1500, vib: 5, detune, release: 0.45 });
  }
  private flute(n: number, start: number, length: number, gain: number, dest: AudioNode) {
    if (this.sample('flute', n, start, length, gain * 3.4, dest, { attack: 0.04, release: 0.12 })) return;
    this.note(midi(n), start, length, gain, dest, { type: 'sine', attack: 0.07, from: 2200, to: 3000, vib: 7, release: 0.12 });
    this.note(midi(n) * 2, start, length, gain * 0.16, dest, { type: 'sine', attack: 0.07, from: 3000, to: 3400, release: 0.12 });
    this.noise(start, length, gain * 0.1, dest, { type: 'bandpass', freq: midi(n) * 2 });
  }
  /** Short, detached strings for ostinatos. */
  private pluck(n: number, start: number, length: number, gain: number, dest: AudioNode) {
    if (this.sample('strings', n, start, length, gain * 3.2, dest, { attack: 0.008, release: 0.05 })) return;
    this.note(midi(n), start, length, gain, dest, { type: 'sawtooth', attack: 0.01, from: 600, to: 1800, release: 0.04 });
  }
  private tuba(n: number, start: number, length: number, gain: number, dest: AudioNode) {
    if (this.sample('tuba', n, start, length, gain * 2.4, dest, { attack: 0.03, release: 0.1 })) return;
    this.note(midi(n), start, length, gain, dest, { type: 'triangle', attack: 0.03, from: 200, to: 480, release: 0.08 });
    this.note(midi(n), start, length, gain * 0.5, dest, { wave: this.brassWave, attack: 0.04, from: 180, to: 380, release: 0.08 });
  }

  /** Filtered noise: snare, cymbal, breath. */
  private noise(start: number, length: number, gain: number, dest: AudioNode, opts: { type?: BiquadFilterType; freq?: number; freqTo?: number; swell?: boolean } = {}) {
    const ctx = this.ctx!;
    if (!this.noiseBuffer) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer; src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = opts.type ?? 'highpass';
    f.frequency.setValueAtTime(opts.freq ?? 6000, start);
    if (opts.freqTo) f.frequency.exponentialRampToValueAtTime(opts.freqTo, start + length);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, start);
    if (opts.swell) { g.gain.exponentialRampToValueAtTime(gain, start + length * 0.95); g.gain.exponentialRampToValueAtTime(0.0001, start + length); }
    else { g.gain.exponentialRampToValueAtTime(gain, start + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, start + length); }
    src.connect(f); f.connect(g); g.connect(dest);
    src.start(start, Math.random()); src.stop(start + length + 0.05);
  }

  private snare(time: number, dest: AudioNode, gain = 0.4) {
    this.noise(time, 0.13, gain, dest, { type: 'highpass', freq: 1800 });
    this.note(200, time, 0.1, gain * 0.5, dest, { type: 'triangle', attack: 0.002, from: 900, to: 900, release: 0.06 });
  }
  private bassDrum(time: number, dest: AudioNode, gain = 0.7) {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(100, time);
    osc.frequency.exponentialRampToValueAtTime(46, time + 0.14);
    g.gain.setValueAtTime(gain, time);
    g.gain.exponentialRampToValueAtTime(0.0001, time + 0.34);
    osc.connect(g); g.connect(dest);
    osc.start(time); osc.stop(time + 0.36);
  }
  private timpani(time: number, midiNote: number, dest: AudioNode, gain = 0.6) {
    if (this.sample('timpani', midiNote, time, 1.6, gain * 1.6, dest, { attack: 0.004, release: 0.6 })) return;
    const ctx = this.ctx!;
    const f = midi(midiNote);
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(f * 1.22, time);
    osc.frequency.exponentialRampToValueAtTime(f, time + 0.12);
    g.gain.setValueAtTime(gain, time);
    g.gain.exponentialRampToValueAtTime(0.0001, time + 1.3);
    osc.connect(g); g.connect(dest);
    osc.start(time); osc.stop(time + 1.35);
    this.noise(time, 0.07, gain * 0.35, dest, { type: 'lowpass', freq: 800 });
  }
  private cymbal(time: number, length: number, dest: AudioNode, gain = 0.3) {
    this.noise(time, length, gain, dest, { type: 'highpass', freq: 5000 });
    this.noise(time, length * 0.6, gain * 0.5, dest, { type: 'bandpass', freq: 7500 });
  }

  /** Lay one bar of an original piece onto `out`, starting `t0` seconds on the context clock. `layers` (0..1) is how
   *  much of the orchestra plays: drums and bass first, then the ostinato, then brass and timpani, then the tune. */
  private pieceBar(id: PieceId, bar: number, t0: number, out: AudioNode, layers: number) {
    const piece = PIECES[id];
    const step = 60 / piece.bpm / 4;
    const chord = piece.chords[piece.bars[bar % piece.bars.length]];
    const p = piece.pattern;
    const at = (s: number) => t0 + s * step;
    for (const s of p.kick) this.bassDrum(at(s), out, 0.4);
    for (const s of p.snare) this.snare(at(s), out, 0.2);
    for (const s of p.bass) this.tuba(chord.root, at(s), step * 1.6, s === 0 ? 0.36 : 0.26, out);
    if (layers > 0.25) {
      for (const s of p.hats) this.noise(at(s), 0.04, 0.05, out, { freq: 7500 });
      for (const s of p.ghost) this.snare(at(s), out, 0.12);
    }
    if (layers > 0.3) p.ostinato.forEach((s, i) => this.pluck(chord.ostinato[i % chord.ostinato.length], at(s), step * 1.3, s % 4 === 0 ? 0.12 : 0.08, out));
    if (layers > 0.5) {
      for (const s of p.stabs) for (const n of chord.stab) { this.trumpet(n, at(s), step * 1.6, 0.2, out); this.horn(n - 12, at(s), step * 1.6, 0.16, out); }
      for (const s of p.timpani) this.timpani(at(s), chord.root + 12, out, 0.5);
    }
    if (layers > 0.7 && bar >= piece.melodyFromBar) for (const [s, note, len] of chord.melody) { this.trumpet(note, at(s), step * len * 0.95, 0.34, out); this.horn(note - 12, at(s), step * len * 0.95, 0.22, out); }
    if (layers > 0.7 && bar % 8 === 0) this.cymbal(t0, 1.8, out, 0.2);
    if (layers > 0.5 && bar % 8 === 7) {
      this.noise(t0, step * 16, 0.25, out, { type: 'bandpass', freq: 400, freqTo: 6500, swell: true });
      for (let s = 12; s < 16; s++) this.snare(at(s), out, 0.15 + (s - 12) * 0.06);
    }
  }

  private roll(time: number, length: number, dest: AudioNode, gain: number) {
    const hits = Math.round(length / 0.05);
    for (let i = 0; i < hits; i++) this.snare(time + (i * length) / hits, dest, gain * (0.25 + 0.75 * (i / hits)));
  }

  /** A brass chord, as a section: trumpets on top, horns below. */
  private fanfareChord(time: number, length: number, dest: AudioNode, gain = 1) {
    for (const n of [72, 76, 79, 84]) this.trumpet(n, time, length, 0.15 * gain, dest);
    for (const n of [48, 55, 60, 64]) this.horn(n, time, length, 0.1 * gain, dest);
    this.tuba(36, time, length, 0.3 * gain, dest);
  }

  /** A cue over the top of the bed. `at` places it on the context clock (the default is now). */
  stinger(kind: StingerKind, at?: number) {
    const ctx = this.ctx;
    if (!ctx || !this.master || this.sfxMuted) return;
    this.stopStinger();
    const cue = ctx.createGain();
    cue.gain.value = 1;
    cue.connect(this.effects ?? this.master);
    this.activeCue = cue;
    this.playStinger(kind, (at ?? ctx.currentTime) + 0.03, cue);
  }

  private playStinger(kind: StingerKind, t: number, out: AudioNode) {
    const q = 60 / SCORE_BPM; // a quarter note
    if (kind === 'projection') { if (this.playProjection(t)) return; kind = 'call'; }
    if (kind === 'notification') {
      this.pluck(76, t, .22, .16, out);
      this.pluck(81, t + .10, .28, .14, out);
    } else if (kind === 'call') {
      // trumpet triplet fanfare into a full-section chord with a cymbal
      this.roll(t, q * 1.5, out, 0.4);
      [67, 72, 76].forEach((n, i) => this.trumpet(n, t + q * 1.5 + i * (q / 3), q / 3, 0.18, out));
      const hit = t + q * 2.5;
      this.fanfareChord(hit, q * 2.5, out);
      this.timpani(hit, 48, out, 0.7);
      this.bassDrum(hit, out, 0.8);
      this.cymbal(hit, 2.2, out, 0.35);
    } else if (kind === 'president') {
      // the big one: timpani roll, rising brass, a full chord, a long cymbal
      for (let i = 0; i < 18; i++) this.timpani(t + i * 0.07, 48, out, 0.15 + i * 0.025);
      [60, 64, 67, 72, 76, 79].forEach((n, i) => this.trumpet(n, t + 0.7 + i * (q / 2), q / 2, 0.2, out));
      const hit = t + 0.7 + 6 * (q / 2) + 0.1;
      this.fanfareChord(hit, q * 5, out, 1.3);
      for (const n of [60, 64, 67]) this.strings(n, hit, q * 5, 0.07, out);
      this.timpani(hit, 48, out, 0.85);
      this.bassDrum(hit, out, 0.9);
      this.cymbal(hit, 3.4, out, 0.4);
      [84, 88, 91, 96].forEach((n, i) => this.flute(n - 12, hit + 0.4 + i * 0.18, 0.9, 0.12, out));
    } else if (kind === 'retraction') {
      // muted, falling trumpets over a low drum
      [76, 72, 69].forEach((n, i) => this.note(midi(n), t + i * q * 0.8, q * 0.9, 0.16, out, { wave: this.brassWave, attack: 0.06, from: 350, to: 1000, vib: 6 }));
      this.timpani(t, 41, out, 0.6);
      this.timpani(t + q * 2.4, 36, out, 0.7);
      this.snare(t + q * 2.4, out, 0.3);
    } else {
      // five timpani ticks to match the 5-second countdown, a snare crescendo, then the section hits as the polls close
      for (let i = 0; i < 5; i++) this.timpani(t + i, i === 4 ? 55 : 48, out, i === 4 ? 0.55 : 0.4);
      this.roll(t + 3.5, 1.5, out, 0.4);
      const hit = t + 5;
      this.fanfareChord(hit, q * 3, out);
      this.timpani(hit, 48, out, 0.8);
      this.bassDrum(hit, out, 0.85);
      this.cymbal(hit, 2.5, out, 0.35);
    }
  }

  /** Render the march and any cues to an audio buffer without a sound card (for clips and tests). */
  static async render(seconds: number, opts: { intensity?: number; cues?: { kind: StingerKind; at: number }[]; music?: boolean; piece?: PieceId; sampleRate?: number } = {}): Promise<AudioBuffer> {
    const rate = opts.sampleRate ?? 44100;
    const ctx = new OfflineAudioContext(2, Math.ceil(rate * seconds), rate);
    const score = new ObserverScore();
    score.musicMuted = false; score.sfxMuted = false;
    score.intensity = opts.intensity ?? 0.9;
    score.build(ctx);
    await score.loadSamples(opts.piece ? allSamples() : LIVE_STINGER_SAMPLES);
    if (opts.piece) {
      const bar = (60 / PIECES[opts.piece].bpm) * 4;
      for (let i = 0; i * bar < seconds; i++) score.pieceBar(opts.piece, i, i * bar, score.bed!, score.intensity);
    }
    if (opts.music !== false && !opts.piece) {
      await score.loadBed();
      score.setIntensity(score.intensity);
      score.syncBed();
    }
    for (const cue of opts.cues ?? []) score.playStinger(cue.kind, cue.at);
    return ctx.startRendering();
  }
}

/** 16-bit stereo WAV bytes for an audio buffer. */
export function encodeWav(buffer: AudioBuffer): Uint8Array {
  const channels = Math.min(2, buffer.numberOfChannels);
  const frames = buffer.length;
  const bytes = new Uint8Array(44 + frames * channels * 2);
  const view = new DataView(bytes.buffer);
  const text = (offset: number, value: string) => { for (let i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i)); };
  text(0, 'RIFF'); view.setUint32(4, 36 + frames * channels * 2, true); text(8, 'WAVE'); text(12, 'fmt ');
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, channels, true);
  view.setUint32(24, buffer.sampleRate, true); view.setUint32(28, buffer.sampleRate * channels * 2, true);
  view.setUint16(32, channels * 2, true); view.setUint16(34, 16, true); text(36, 'data'); view.setUint32(40, frames * channels * 2, true);
  const data = Array.from({ length: channels }, (_, c) => buffer.getChannelData(c));
  let offset = 44;
  for (let i = 0; i < frames; i++) for (let c = 0; c < channels; c++) {
    const sample = Math.max(-1, Math.min(1, data[c][i]));
    view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
    offset += 2;
  }
  return bytes;
}

export const observerScore = new ObserverScore();
