/** Original Studio Command Decision Desk mark (public/broadcast/decision-desk-mark.svg, #205).
 *  Purely decorative, so it is hidden from assistive tech. */
export function DeskMark({ className = '' }: { className?: string }) {
  return <img className={`desk-mark${className ? ` ${className}` : ''}`} src="/broadcast/decision-desk-mark.svg" alt="" aria-hidden="true" />;
}
