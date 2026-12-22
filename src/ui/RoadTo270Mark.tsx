/** Original Studio Command route mark: a clean Road to 270 header label. */
export function RoadTo270Mark({ needed, year }: { needed: number; year: string }) {
  return <svg className="mr-road-brand" viewBox="0 0 240 100" role="img" aria-label={`Election ${year}. Road to ${needed}`}>
    <text x="4" y="36" className="mr-road-word">ROAD</text>
    <text x="4" y="64" className="mr-road-to">TO</text>
    <text x="74" y="88" className="mr-road-num">{needed}</text>
  </svg>;
}
