import type { Contest } from '../sim/types';
import type { DeskStatus } from './desk-marks';

type RaceListStatus = Pick<DeskStatus, 'label' | 'detail' | 'tone'> & {
  key?: DeskStatus['key'];
  action?: { label: string; run: () => void };
};

export type RaceStatusFor = (contest: Contest) => RaceListStatus;

export function RaceStatusBadge({ status }: { status: RaceListStatus }) {
  return <span className="badge race-list-status" title={status.detail} style={{ color: status.tone }}>{status.label}</span>;
}

export function RaceStatusAction({ action }: { action: NonNullable<RaceListStatus['action']> }) {
  return <button type="button" className="btn race-list-ready" onClick={event => { event.stopPropagation(); action.run(); }}>{action.label}</button>;
}
