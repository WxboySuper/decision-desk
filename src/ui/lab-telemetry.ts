import type { TelemetryRecorder } from '../sim/telemetry';

/** Lab build: lets UI features record decision events (marks, notes) into the running telemetry recorder. */
let active: TelemetryRecorder | null = null;

export function setActiveRecorder(recorder: TelemetryRecorder | null) { active = recorder; }
export function noteLabEvent(name: string, data: Record<string, unknown> = {}) { active?.noteUiEvent(name, data); }
