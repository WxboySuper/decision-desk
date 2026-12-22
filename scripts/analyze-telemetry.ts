import { readFile, writeFile } from 'node:fs/promises';
import type { TelemetryReport } from '../src/sim/telemetry';

type Reading = TelemetryReport['snapshots'][number]['contests'][number] & {
  t: number;
  seed: unknown;
};
type Bucket = { label: string; min: number; max: number };

const SHARE_BUCKETS: Bucket[] = [
  { label: '0-5%', min: 0, max: 0.05 },
  { label: '5-10%', min: 0.05, max: 0.1 },
  { label: '10-25%', min: 0.1, max: 0.25 },
  { label: '25-50%', min: 0.25, max: 0.5 },
  { label: '50-75%', min: 0.5, max: 0.75 },
  { label: '75-100%', min: 0.75, max: 1.001 },
];

type CliOptions = { files: string[]; out?: string; json?: string; html?: string };

function parseArgs(args: string[]): CliOptions {
  const options: CliOptions = { files: [] };
  let index = 0;

  while (index < args.length && !args[index].startsWith('--')) {
    options.files.push(args[index++]);
  }
  while (index < args.length) {
    const flag = args[index++];
    const value = args[index++];
    if (!value) throw new Error(`Missing value for ${flag}`);
    if (flag === '--out') options.out = value;
    else if (flag === '--json') options.json = value;
    else if (flag === '--html') options.html = value;
    else throw new Error(`Unknown option ${flag}`);
  }
  if (!options.files.length) {
    throw new Error(
      'Usage: analyze-telemetry.ts <file.json ...> [--out report.md] [--json report.json] [--html out.html]',
    );
  }
  return options;
}

async function loadReports(files: string[]): Promise<TelemetryReport[]> {
  return Promise.all(files.map(async file => {
    const text = await readFile(file, 'utf8');
    return JSON.parse(text) as TelemetryReport;
  }));
}

function flattenReadings(reports: TelemetryReport[]): Reading[] {
  return reports.flatMap(report => report.snapshots.flatMap(snapshot =>
    snapshot.contests.map(contest => ({
      ...contest,
      t: snapshot.t,
      seed: report.setup.seed,
    }))));
}

function groupByRace(readings: Reading[]): Map<string, Reading[]> {
  const grouped = new Map<string, Reading[]>();
  for (const reading of readings) {
    const race = grouped.get(reading.id) ?? [];
    race.push(reading);
    grouped.set(reading.id, race);
  }
  return grouped;
}

function revealByRace(reports: TelemetryReport[]) {
  return new Map(reports.flatMap(report =>
    Object.entries(report.reveal?.contests ?? {})));
}

function confidence(reading: Reading): number {
  return reading.model?.callConfidence ?? reading.model?.p ?? 0;
}

type DecisionAnalysis = {
  races: Array<{
    id: string;
    timeline: Array<Record<string, unknown>>;
    noteCount: number;
    averageNoteConfidence: number | null;
  }>;
  almost: Array<Record<string, unknown>>;
  long: Array<Record<string, unknown>>;
  waiting: Array<Record<string, unknown>>;
  doubt: Array<Record<string, unknown>>;
  close: Array<Record<string, unknown>>;
  otherMarks: Array<Record<string, unknown>>;
  decisionVsModel: Array<Record<string, unknown>>;
};

type UiEvent = TelemetryReport['events'][number] & {
  name?: string;
  data?: Record<string, unknown>;
};
type RaceTruth = NonNullable<TelemetryReport['reveal']>['contests'][string];

function eventConfidence(event: UiEvent, reading?: Reading): number | null {
  const value = event.data?.confidence;
  return typeof value === 'number' ? value : reading ? confidence(reading) : null;
}

function eventReading(event: UiEvent, rows: Reading[]): Reading | undefined {
  const atOrBefore = rows.filter(row => row.t <= event.t).sort((a, b) => b.t - a.t)[0];
  return atOrBefore ?? rows.filter(row => row.t > event.t).sort((a, b) => a.t - b.t)[0];
}

function electionDate(year: number): Date {
  const date = new Date(Date.UTC(year, 10, 1));
  while (date.getUTCDay() !== 1) date.setUTCDate(date.getUTCDate() + 1);
  date.setUTCDate(date.getUTCDate() + 1);
  return date;
}

function clockLabel(t: number, year: number): string {
  const date = new Date(electionDate(year).getTime() + 18 * 60 * 60_000 + t * 60_000);
  const hour24 = date.getUTCHours();
  const hour = hour24 % 12 || 12;
  const meridiem = hour24 >= 12 ? 'PM' : 'AM';
  const day = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][date.getUTCDay()];
  return `${day} ${hour}:${String(date.getUTCMinutes()).padStart(2, '0')} ${meridiem}`;
}

function elapsed(t: number, year: number): string {
  const totalMinutes = Math.max(0, Math.floor(t));
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return `+${hours}h${String(minutes).padStart(2, '0')}m (${clockLabel(t, year)})`;
}

function wholeMinutes(value: number): number {
  return Math.max(0, Math.ceil(value));
}

function partyFromLabel(label: unknown): string | undefined {
  return typeof label === 'string' ? label.match(/\(([A-Z])\)\s*$/)?.[1] : undefined;
}

function lastName(name: string): string {
  const parts = name.trim().split(/\s+/);
  const suffix = /^(?:jr\.?|sr\.?|ii|iii|iv|v)$/i.test(parts.at(-1) ?? '');
  return parts.slice(suffix && parts.length > 1 ? -2 : -1).join(' ');
}

function namesByParty(report: TelemetryReport): Map<string, string> {
  const names = new Map<string, string>();
  const setupNames = report.setup.presidentialCandidates;
  if (setupNames && typeof setupNames === 'object') {
    for (const [party, name] of Object.entries(setupNames)) {
      if (typeof name === 'string' && name.trim()) names.set(party, name.trim());
    }
  }
  const visit = (value: unknown): void => {
    if (Array.isArray(value)) {
      value.forEach(visit);
    } else if (value && typeof value === 'object') {
      const candidate = value as Record<string, unknown>;
      if (typeof candidate.party === 'string' && typeof candidate.name === 'string') {
        const fullName = typeof candidate.last === 'string'
          ? `${candidate.name} ${candidate.last}`
          : candidate.name;
        if (!names.has(candidate.party)) names.set(candidate.party, fullName);
      }
      Object.values(candidate).forEach(visit);
    }
  };
  visit(report.reveal?.scenario);
  return names;
}

function candidateParties(rows: Reading[]): Map<number, string> {
  const parties = new Map<number, string>();
  for (const row of rows) {
    if (row.leader !== null && row.leaderParty) parties.set(row.leader, row.leaderParty);
  }
  return parties;
}

function formatCandidate(index: number | null | undefined, party: string | null | undefined,
  names: Map<string, string>): string {
  if (index === null || index === undefined) return 'n/a';
  const name = party ? names.get(party) : undefined;
  return party && name ? `${party} ${lastName(name)}` : `cand ${index}`;
}

function formatEventLeader(value: unknown, fallback: Reading | undefined,
  names: Map<string, string>, parties: Map<number, string>): string {
  if (typeof value === 'string') {
    const match = value.match(/^(.+?)\s+\(([A-Z])\)\s*$/);
    if (match) {
      const name = names.get(match[2]);
      if (name) return `${match[2]} ${lastName(name)}`;
      const index = [...parties.entries()].find(([, party]) => party === match[2])?.[0];
      if (index !== undefined) return formatCandidate(index, match[2], names);
    }
    if (/^cand\s+\d+$/i.test(value)) return value;
  }
  if (typeof value === 'number') return formatCandidate(value, parties.get(value), names);
  return fallback ? formatCandidate(fallback.leader, fallback.leaderParty, names) : 'n/a';
}

function compareToCrossing(callT: number, rows: Reading[], threshold: number): string {
  const crossing = [...rows].sort((a, b) => a.t - b.t)
    .find(row => confidence(row) >= threshold);
  if (!crossing) return 'never';
  if (crossing.t < callT) return `after ${wholeMinutes(callT - crossing.t)} min`;
  if (crossing.t > callT) return `before ${wholeMinutes(crossing.t - callT)} min`;
  return 'at same time';
}

function leaderMatchesWinner(event: UiEvent, reading: Reading | undefined, truth: RaceTruth | undefined): boolean | null {
  if (!truth) return null;
  if (reading?.leader !== null && reading?.leader !== undefined) return reading.leader === truth.winner;
  const leader = event.data?.leader;
  if (typeof leader !== 'string') return null;
  const party = leader.match(/\(([A-Z])\)\s*$/)?.[1];
  return party ? party === truth.winnerParty : null;
}

function buildDecisionAnalysis(reports: TelemetryReport[]): DecisionAnalysis {
  const races: DecisionAnalysis['races'] = [];
  const almost: DecisionAnalysis['almost'] = [];
  const long: DecisionAnalysis['long'] = [];
  const waiting: DecisionAnalysis['waiting'] = [];
  const doubt: DecisionAnalysis['doubt'] = [];
  const close: DecisionAnalysis['close'] = [];
  const otherMarks: DecisionAnalysis['otherMarks'] = [];
  const decisionVsModel: DecisionAnalysis['decisionVsModel'] = [];

  for (const report of reports) {
    const allReadings = flattenReadings([report]);
    const readingsByRace = groupByRace(allReadings);
    const truths = revealByRace([report]);
    const calls = report.reveal?.playerCalls ?? [];
    const uiEvents = report.events.filter(event => event.kind === 'ui') as UiEvent[];
    const year = typeof report.reveal?.scenario.env.year === 'number'
      ? report.reveal.scenario.env.year : 2028;
    const raceNames = namesByParty(report);
    const contestIds = new Set(uiEvents
      .filter(event => event.name === 'mark' || event.name === 'note' || event.name === 'note-delete')
      .map(event => String(event.data?.contestId ?? 'unknown')));

    for (const id of contestIds) {
      const rows = [...(readingsByRace.get(id) ?? [])].sort((a, b) => a.t - b.t);
      const truth = truths.get(id);
      const raceEvents = uiEvents.filter(event => String(event.data?.contestId ?? 'unknown') === id)
        .filter(event => event.name === 'mark' || event.name === 'note' || event.name === 'note-delete')
        .sort((a, b) => a.t - b.t);
      const raceCalls = calls.filter(call => call.contestId === id).sort((a, b) => a.t - b.t);
      const timeline: Array<{ t: number; line: Record<string, unknown> }> = [];
      const noteStates = new Map<string, { confidence: number | null }>();
      const noteTexts = new Map<string, string>();
      const parties = candidateParties(rows);

      for (const event of raceEvents) {
        const data = event.data ?? {};
        const reading = eventReading(event, rows);
        let eventType = event.name === 'mark'
          ? `${String(data.mark ?? 'mark')} ${data.on === false ? 'off' : 'on'}`
          : event.name === 'note' ? `note: ${String(data.text ?? '')}`
          : 'note deleted (text unknown)';
        const noteId = String(data.noteId ?? `${id}:${event.t}`);
        if (event.name === 'note') noteTexts.set(noteId, String(data.text ?? ''));
        if (event.name === 'note-delete') {
          const deletedText = noteTexts.get(noteId);
          eventType = deletedText ? `note deleted: ${deletedText}` : 'note deleted (text unknown)';
          noteTexts.delete(noteId);
        }
        const line: Record<string, unknown> = {
          t: event.t,
          time: elapsed(event.t, year),
          pctIn: typeof data.pctIn === 'number' ? data.pctIn : reading?.pctIn ?? null,
          confidence: eventConfidence(event, reading),
          leader: formatEventLeader(data.leader, reading, raceNames, parties),
          event: eventType,
        };
        if (event.name === 'note') {
          const note = { confidence: eventConfidence(event, reading), noteId };
          noteStates.set(noteId, note);
        }
        if (event.name === 'note-delete') noteStates.delete(String(data.noteId ?? ''));
        timeline.push({ t: event.t, line });
      }

      for (const call of raceCalls) {
        const verdict = call.retracted ? 'retracted' : call.correct === undefined ? 'pending' : call.correct ? 'correct' : 'wrong';
        timeline.push({
          t: call.t,
          line: {
            t: call.t,
            time: elapsed(call.t, year),
            pctIn: call.pctIn,
            confidence: call.confidenceAtCall,
            leader: formatCandidate(call.candidate, parties.get(call.candidate), raceNames),
            event: `player call (${verdict}, confidence ${call.confidenceAtCall?.toFixed(2) ?? 'n/a'})`,
          },
        });
      }
      const finalReading = rows.find(row => row.pctIn === 1) ?? rows.at(-1);
      timeline.push({
        t: finalReading?.t ?? Number.POSITIVE_INFINITY,
        line: {
          t: finalReading?.t ?? null,
          time: finalReading ? elapsed(finalReading.t, year) : 'final',
          pctIn: finalReading?.pctIn ?? null,
          confidence: finalReading ? confidence(finalReading) : null,
          leader: formatCandidate(truth?.winner, truth?.winnerParty, raceNames),
          event: truth
            ? `final winner ${truth.winnerParty}, margin ${truth.finalMarginPts.toFixed(2)} pts` +
              (raceCalls.at(-1)?.verdict ? `, verdict ${raceCalls.at(-1)!.verdict}` : '')
            : 'final result pending',
        },
      });
      const sortedTimeline = timeline.sort((a, b) => a.t - b.t).map(item => item.line);
      const activeNotes = [...noteStates.values()];
      const noteConfidences = activeNotes.map(note => note.confidence).filter((v): v is number => v !== null);
      races.push({
        id,
        timeline: sortedTimeline,
        noteCount: activeNotes.length,
        averageNoteConfidence: noteConfidences.length
          ? noteConfidences.reduce((sum, value) => sum + value, 0) / noteConfidences.length
          : null,
      });

      for (const event of raceEvents) {
        const data = event.data ?? {};
        if (event.name !== 'mark' || data.on === false) continue;
        const reading = [...rows].reverse().find(row => row.t <= event.t);
        const call = raceCalls.find(item => item.t >= event.t);
        const markConfidence = eventConfidence(event, reading);
        const common = { race: id, t: event.t, confidence: markConfidence };
        if (data.mark === 'almost') {
          almost.push({
            ...common,
            minutesToCall: call ? call.t - event.t : null,
            callCorrect: call?.correct ?? null,
            model90: call ? compareToCrossing(call.t, rows, 0.9) : 'no call',
          });
        } else if (data.mark === 'long') {
          const countedDone = rows.find(row => row.pctIn === 1);
          long.push({
            ...common,
            finalMarginPts: truth?.finalMarginPts ?? null,
            finishTime: countedDone?.t ?? null,
            minutesAfterMarked: countedDone ? countedDone.t - event.t : null,
          });
        } else if (data.mark === 'waiting') {
          const baselineConfidence = typeof data.confidence === 'number'
            ? data.confidence : reading ? confidence(reading) : null;
          const eventLeaderParty = partyFromLabel(data.leader);
          const partyLeaderIndex = eventLeaderParty === undefined ? undefined
            : [...parties.entries()].find(([, party]) => party === eventLeaderParty)?.[0];
          const baselineLeader = partyLeaderIndex ?? reading?.leader;
          const changed = rows.find(row => row.t > event.t && (
            (baselineLeader !== undefined && row.leader !== baselineLeader) ||
            (baselineLeader === undefined && eventLeaderParty !== undefined && row.leaderParty !== eventLeaderParty) ||
            (baselineConfidence !== null && Math.abs(confidence(row) - baselineConfidence) >= 0.15)
          ));
          waiting.push({
            ...common,
            nextChangeMinutes: changed ? wholeMinutes(changed.t - event.t) : null,
            changeAt: changed ? elapsed(changed.t, year) : null,
          });
        } else if (data.mark === 'doubt') {
          const matches = leaderMatchesWinner(event, reading, truth);
          doubt.push({
            ...common,
            countedLeaderWasWinner: matches,
            classification: matches === false ? 'confirmed doubt'
              : matches === true && (markConfidence ?? 0) >= 0.9 ? 'unconfirmed doubt'
              : matches === true ? 'leader right, confidence below 0.9' : 'unknown',
          });
        } else if (data.mark === 'close') {
          const finish = rows.find(row => row.pctIn === 1) ?? rows.at(-1);
          const finalMarginPts = truth?.finalMarginPts ?? null;
          let previousLeader = reading?.leader;
          let leaderChanges = 0;
          for (const row of rows.filter(row => row.t > event.t &&
            (finish === undefined || row.t <= finish.t))) {
            if (previousLeader !== null && previousLeader !== undefined &&
              row.leader !== null && row.leader !== previousLeader) leaderChanges++;
            if (row.leader !== null) previousLeader = row.leader;
          }
          close.push({
            ...common,
            countedMarginPts: reading?.countedMarginPts ?? null,
            leaderChanges,
            finalMarginPts,
            finalStatus: finalMarginPts === null ? null
              : Math.abs(finalMarginPts) <= 2 ? 'stayed close' : 'pulled away',
            minutesToCall: call ? wholeMinutes(call.t - event.t) : null,
            callCorrect: call?.correct ?? null,
          });
        } else {
          otherMarks.push({ ...common, mark: String(data.mark ?? 'unknown') });
        }
      }

      for (const call of raceCalls) {
        decisionVsModel.push({
          race: id,
          t: call.t,
          confidenceAtCall: call.confidenceAtCall,
          vs50: compareToCrossing(call.t, rows, 0.5),
          vs90: compareToCrossing(call.t, rows, 0.9),
          outcome: call.retracted ? 'retracted' : call.correct === undefined ? 'pending' : call.correct ? 'correct' : 'wrong',
        });
      }
    }
  }
  return { races, almost, long, waiting, doubt, close, otherMarks, decisionVsModel };
}

function average(values: Array<number | null>, places = 2): string {
  const numbers = values.filter((value): value is number => value !== null);
  return numbers.length
    ? (numbers.reduce((sum, value) => sum + value, 0) / numbers.length).toFixed(places)
    : 'n/a';
}

function valueOrNa(value: number | null, places = 2): string {
  return value === null ? 'n/a' : value.toFixed(places);
}

function percent(numerator: number, denominator: number): string {
  return denominator ? `${(100 * numerator / denominator).toFixed(1)}%` : '0.0%';
}

function buildSetupSection(reports: TelemetryReport[]): string[] {
  const lines = [
    '## 1. Setup summary and storylines / hidden truth reveal',
    '',
  ];
  for (const report of reports) {
    const reveal = report.reveal?.scenario.env;
    const truth = reveal
      ? `Truth: ${reveal.archetype}, nat ${reveal.nat}, poll bias ${reveal.pollBias}, early shift ${reveal.earlyShift}.`
      : 'Reveal pending.';
    lines.push(
      `- Seed ${report.setup.seed}, ${report.setup.playMode}, generation ` +
      `v${report.setup.generationVersion}; ${report.snapshots.length} snapshots. ${truth}`,
    );
  }
  return lines;
}

function buildShareSection(readings: Reading[]): string[] {
  const lines = [
    '## 2. Confidence vs counted share',
    '',
    '| Counted share | under 20% | under 50% | 90%+ | n |',
    '|---|---:|---:|---:|---:|',
  ];
  for (const bucket of SHARE_BUCKETS) {
    const values = readings
      .filter(reading => reading.pctIn >= bucket.min && reading.pctIn < bucket.max)
      .map(confidence);
    lines.push([
      `| ${bucket.label}`,
      percent(values.filter(value => value < 0.2).length, values.length),
      percent(values.filter(value => value < 0.5).length, values.length),
      percent(values.filter(value => value >= 0.9).length, values.length),
      `${values.length} |`,
    ].join(' | '));
  }
  return lines;
}

function buildCrossingsSection(
  races: Map<string, Reading[]>,
  truths: Map<string, NonNullable<TelemetryReport['reveal']>['contests'][string]>,
): string[] {
  const lines = [
    '## 3. Confidence crossings and spike and drop races',
    '',
  ];
  let wrongAtNinety = 0;
  let withNinety = 0;
  const raceLines: string[] = [];

  for (const [id, unsorted] of races) {
    const rows = [...unsorted].sort((a, b) => a.t - b.t);
    const crossed50 = rows.find(row => confidence(row) >= 0.5);
    const crossed90 = rows.find(row => confidence(row) >= 0.9);
    const truth = truths.get(id);
    const correct50 = crossed50 ? crossed50.leader === truth?.winner : undefined;
    const correct90 = crossed90 ? crossed90.leader === truth?.winner : undefined;
    if (crossed90) {
      withNinety++;
      if (!correct90) wrongAtNinety++;
    }
    const dropped = crossed90 && rows.some(row =>
      row.t > crossed90.t && confidence(crossed90) - confidence(row) >= 0.25);
    const trajectory = dropped
      ? rows.filter(row => row.t >= crossed90.t)
        .map(row => `${row.pctIn.toFixed(2)}/${confidence(row).toFixed(2)}`)
        .join(' → ')
      : 'no';
    raceLines.push(
      `| ${id} | ${crossed50?.pctIn.toFixed(3) ?? '—'} | ${correct50 ?? '—'} | ` +
      `${crossed90?.pctIn.toFixed(3) ?? '—'} | ${correct90 ?? '—'} | ` +
      `${dropped ? `SPIKE AND DROP: ${trajectory}` : 'no'} |`,
    );
  }

  lines.push(
    `At the first 90% reading, ${wrongAtNinety}/${withNinety} races were led by ` +
    `the wrong candidate (${percent(wrongAtNinety, withNinety)}).`,
    '',
    '| Race | 50% crossed | leader correct | 90% crossed | leader correct | spike and drop |',
    '|---|---:|---|---:|---|---|',
    ...raceLines,
  );
  return lines;
}

function buildCallsSection(reports: TelemetryReport[], races: Map<string, Reading[]>): string[] {
  const lines = [
    '## 4. Player calls',
    '',
    '| Race | confidence at call | counted share | outcome | call vs model 50% | call vs model 90% |',
    '|---|---:|---:|---|---|---|',
  ];
  for (const report of reports) {
    for (const call of report.reveal?.playerCalls ?? []) {
      const raceReadings = [...(races.get(call.contestId) ?? [])]
        .sort((a, b) => a.t - b.t);
      const verdict = call.retracted
        ? 'retracted'
        : call.correct ? 'correct' : '**WRONG**';
      const scoop = call.scoop ? ' **SCOOP**' : '';
      lines.push(
        `| ${call.contestId} | ${(call.confidenceAtCall ?? 0).toFixed(3)} | ` +
        `${call.pctIn.toFixed(3)} | ${verdict}${scoop} | ` +
        `${compareToCrossing(call.t, raceReadings, 0.5)} | ` +
        `${compareToCrossing(call.t, raceReadings, 0.9)} |`,
      );
    }
  }
  return lines;
}

function buildDecisionSection(analysis: DecisionAnalysis): string[] {
  if (!analysis.races.length) {
    return ['## 7. Your marks and notes vs the model', '', 'No marks or notes were recorded.'];
  }
  const lines = [
    '## 7. Your marks and notes vs the model',
    '',
    '| Mark summary | n | average model confidence | additional result |',
    '|---|---:|---:|---|',
  ];
  const correctAlmost = analysis.almost.filter(row => row.callCorrect === true).length;
  const modelBeforeCall = analysis.almost.filter(row => String(row.model90).startsWith('after ')).length;
  const modelAfterCall = analysis.almost.filter(row => String(row.model90).startsWith('before ')).length;
  const modelSameTime = analysis.almost.filter(row => row.model90 === 'at same time').length;
  const noCall = analysis.almost.filter(row => row.model90 === 'no call').length;
  lines.push(
    `| almost (on) | ${analysis.almost.length} | ${average(analysis.almost.map(row => row.confidence as number | null))} | ` +
      `minutes to call ${average(analysis.almost.map(row => row.minutesToCall as number | null), 0)} min; ` +
      `call correct ${analysis.almost.length ? `${correctAlmost}/${analysis.almost.length}` : 'n/a'}; ` +
      `model 90% before call ${modelBeforeCall}, after ${modelAfterCall}, same time ${modelSameTime}, no call ${noCall} |`,
    `| long (on) | ${analysis.long.length} | ${average(analysis.long.map(row => row.confidence as number | null))} | ` +
      `final margin ${average(analysis.long.map(row => row.finalMarginPts as number | null))} pts; ` +
      `count finished ${average(analysis.long.map(row => row.finishTime as number | null), 0)} min after polls opened ` +
      `(${average(analysis.long.map(row => row.minutesAfterMarked as number | null), 0)} min after you marked it) |`,
    `| waiting (on) | ${analysis.waiting.length} | ${average(analysis.waiting.map(row => row.confidence as number | null))} | ` +
      `minutes to next change ${average(analysis.waiting.map(row => row.nextChangeMinutes as number | null), 0)} min; ` +
      `when ${analysis.waiting.map(row => `${row.race} ${row.changeAt ?? 'no later change'}`).join(', ') || 'n/a'} |`,
    `| close (on) | ${analysis.close.length} | ${average(analysis.close.map(row => row.confidence as number | null))} | ` +
      `counted margin ${average(analysis.close.map(row => row.countedMarginPts as number | null))} pts; ` +
      `leader changes after mark: ${analysis.close.length
        ? `total ${analysis.close.reduce((total, row) => total + (row.leaderChanges as number), 0)} ` +
          `(avg ${average(analysis.close.map(row => row.leaderChanges as number), 1)} per race)`
        : 'n/a (avg n/a per race)'}; ` +
      `final margin ${average(analysis.close.map(row => row.finalMarginPts as number | null))} pts; ` +
      `stayed close ${analysis.close.filter(row => row.finalStatus === 'stayed close').length}, ` +
      `pulled away ${analysis.close.filter(row => row.finalStatus === 'pulled away').length}; ` +
      `called ${analysis.close.filter(row => row.minutesToCall !== null).length}/${analysis.close.length}, ` +
      `minutes after mark ${average(analysis.close.map(row => row.minutesToCall as number | null), 0)}, ` +
      `call correct ${analysis.close.length ? `${analysis.close.filter(row => row.callCorrect === true).length}/${analysis.close.filter(row => row.callCorrect !== null).length}` : 'n/a'} |`,
    `| other marks | ${analysis.otherMarks.length} | ${average(analysis.otherMarks.map(row => row.confidence as number | null))} | ` +
      `${[...new Set(analysis.otherMarks.map(row => String(row.mark)))].join(', ') || 'none'} |`,
  );
  lines.push(
    '',
    '| Close mark details | counted margin at mark | leader changes after mark | final margin | finish | call after mark | call correct |',
    '|---|---:|---:|---:|---|---:|---|',
    ...analysis.close.map(row =>
      `| ${row.race} | ${valueOrNa(row.countedMarginPts as number | null)} pts | ${row.leaderChanges} | ` +
      `${valueOrNa(row.finalMarginPts as number | null)} pts | ${row.finalStatus ?? 'n/a'} | ` +
      `${row.minutesToCall === null ? 'not called' : `${row.minutesToCall} min`} | ` +
      `${row.callCorrect === null ? 'n/a' : row.callCorrect ? 'yes' : 'no'} |`),
    '',
  );
  const confirmedDoubt = analysis.doubt.filter(row => row.classification === 'confirmed doubt').length;
  const unconfirmedDoubt = analysis.doubt.filter(row => row.classification === 'unconfirmed doubt').length;
  const otherDoubt = analysis.doubt.length - confirmedDoubt - unconfirmedDoubt;
  lines.push(
    `| doubt (on) | ${analysis.doubt.length} | ${average(analysis.doubt.map(row => row.confidence as number | null))} | ` +
      `confirmed ${confirmedDoubt}, unconfirmed ${unconfirmedDoubt}, other or unknown ${otherDoubt} |`,
    '',
    '| Race notes | active notes | average model confidence at note time |',
    '|---|---:|---:|',
    ...analysis.races.map(race =>
      `| ${race.id} | ${race.noteCount} | ${valueOrNa(race.averageNoteConfidence)} |`),
    '',
  );

  for (const race of analysis.races) {
    lines.push(
      `### ${race.id}`,
      '',
      '| Time | counted share | model confidence | leader | event |',
      '|---|---:|---:|---|---|',
    );
    for (const entry of race.timeline) {
      const pct = typeof entry.pctIn === 'number' ? `${(entry.pctIn * 100).toFixed(1)}%` : 'n/a';
      const conf = typeof entry.confidence === 'number' ? entry.confidence.toFixed(2) : 'n/a';
      const event = String(entry.event ?? '').replaceAll('|', '\\|').replaceAll('\n', ' ');
      lines.push(`| ${entry.time} | ${pct} | ${conf} | ${entry.leader ?? 'n/a'} | ${event} |`);
    }
    lines.push('');
  }
  return lines;
}

function buildRaceSection(
  races: Map<string, Reading[]>,
  truths: Map<string, NonNullable<TelemetryReport['reveal']>['contests'][string]>,
): string[] {
  const lines = [
    '## 5. Leader changes and closest finishes',
    '',
  ];
  const finishes: string[] = [];
  for (const [id, unsorted] of races) {
    const rows = [...unsorted].sort((a, b) => a.t - b.t);
    const changes = rows.filter((row, index) =>
      index > 0 && row.leader !== rows[index - 1].leader).length;
    const truth = truths.get(id);
    const trajectory = rows.map(row =>
      `${row.pctIn.toFixed(2)}=${confidence(row).toFixed(2)}`).join(', ');
    const line = `- ${id}: ${changes} counted-leader changes; final margin ` +
      `${truth?.finalMarginPts.toFixed(2) ?? 'unknown'} pts. Confidence: ${trajectory}`;
    if (truth && truth.finalMarginPts <= 1) finishes.push(line);
    lines.push(line);
  }
  lines.push('', `Closest finishes (final margin within 1 pt): ${finishes.length}.`);
  lines.push(...finishes);
  return lines;
}

function buildCalibrationSection(
  readings: Reading[],
  truths: Map<string, NonNullable<TelemetryReport['reveal']>['contests'][string]>,
): string[] {
  const lines = [
    '## 6. Calibration by stated pLeader',
    '',
    '| Confidence bin | leaders won / readings |',
    '|---|---:|',
  ];
  for (let bin = 0; bin < 10; bin++) {
    const minimum = bin / 10;
    const maximum = (bin + 1) / 10;
    const selected = readings.filter(reading => {
      const probability = reading.model?.pLeader ?? reading.model?.p ?? 0;
      return reading.leader !== null && probability >= minimum && probability < maximum;
    });
    const wins = selected.filter(reading =>
      reading.leader === truths.get(reading.id)?.winner).length;
    lines.push(
      `| ${minimum.toFixed(1)}-${maximum.toFixed(1)} | ${wins}/${selected.length} |`,
    );
  }
  return lines;
}

function buildMarkdown(reports: TelemetryReport[]): string {
  const readings = flattenReadings(reports);
  const races = groupByRace(readings);
  const truths = revealByRace(reports);
  const decisions = buildDecisionAnalysis(reports);
  const sections = [
    '# Telemetry analysis',
    '',
    ...buildSetupSection(reports),
    '',
    ...buildShareSection(readings),
    '',
    ...buildCrossingsSection(races, truths),
    '',
    ...buildCallsSection(reports, races),
    '',
    ...buildRaceSection(races, truths),
    '',
    ...buildCalibrationSection(readings, truths),
    '',
    ...buildDecisionSection(decisions),
  ];
  return `${sections.join('\n')}\n`;
}

function escapeHtml(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}

function buildHtml(reports: TelemetryReport[], markdown: string): string {
  const races = groupByRace(flattenReadings(reports));
  const truths = revealByRace(reports);
  const charts: string[] = [];
  for (const [id, rows] of races) {
    const points = rows.map(row => {
      const partySign = row.leaderParty === 'D' ? 1 : row.leaderParty === 'R' ? -1 : 0;
      const x = 40 + row.pctIn * 500;
      const y = 120 - partySign * confidence(row) * 100;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    }).join(' ');
    const winner = truths.get(id)?.winnerParty;
    const color = winner === 'D' ? '#3687d8' : winner === 'R' ? '#df5555' : '#888';
    charts.push(
      `<h3>${escapeHtml(id)}</h3><svg viewBox="0 0 560 240">` +
      `<polyline fill="none" stroke="${color}" stroke-width="2" points="${points}"/>` +
      '<text x="10" y="20">D leader up, R leader down</text>' +
      '<line x1="40" y1="120" x2="540" y2="120" stroke="#aaa"/></svg>',
    );
  }
  return [
    '<!doctype html><meta charset="utf-8"><title>Telemetry analysis</title>',
    '<style>body{font:14px system-ui;max-width:960px;margin:2rem auto}',
    'svg{width:100%;background:#fafafa;border:1px solid #ddd}',
    'polyline{vector-effect:non-scaling-stroke}pre{white-space:pre-wrap}</style>',
    '<h1>Telemetry analysis</h1>',
    charts.join('\n'),
    `<pre>${escapeHtml(markdown)}</pre>`,
  ].join('\n');
}

async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2));
  const reports = await loadReports(options.files);
  const markdown = buildMarkdown(reports);
  console.log(markdown);
  if (options.out) await writeFile(options.out, markdown);
  if (options.json) await writeFile(options.json, JSON.stringify(reports.map(report => ({
    ...report,
    analysis: { decisionSection: buildDecisionAnalysis([report]) },
  })), null, 2));
  if (options.html) await writeFile(options.html, buildHtml(reports, markdown));
}

await main();
