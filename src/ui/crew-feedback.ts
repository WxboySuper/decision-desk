/** Player-facing confirmation for a crew member who pitched graphics to the director. */
export const PITCH_SENT_TEXT = 'Pitch sent to Director';

export function pitchSentConfirmation(pitchedCount: number): string | null {
  return pitchedCount > 0 ? PITCH_SENT_TEXT : null;
}
