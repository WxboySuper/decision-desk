import source from './house-cities.json';
import { CITY_COORDINATES, CITY_LABELS, projectCity, type Bounds } from './mapGeometry';

export interface HouseCityPoint { name: string; dotX: number; dotY: number }
export interface LabelBox { x: number; y: number; width: number; height: number }
export interface HouseCityLabel extends HouseCityPoint { x: number; y: number; box: LabelBox; leader: { x: number; y: number } | null }
const cities = source as unknown as Record<string, [string, number, number][]>;

/** Census place internal points, in the same Mercator units as district polygons. */
export function houseCityPoints(state: string): HouseCityPoint[] {
  return (cities[state] ?? []).map(([name, lon, lat]) => {
    const existing = CITY_LABELS[state]?.some(([, city]) => city === name) ? CITY_COORDINATES[name] : undefined;
    const [longitude, latitude] = existing ?? [lon, lat];
    const [dotX, dotY] = projectCity([state === 'AK' && longitude > 0 ? longitude - 360 : longitude, latitude]);
    return { name, dotX, dotY };
  });
}

const intersects = (a: LabelBox, b: LabelBox) => a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;

/** Names may move around their fixed marker, but never cover district numbers or rails. */
export function placeHouseCityLabels(points: HouseCityPoint[], vb: Bounds, px: number, fontPixels: number, blocked: LabelBox[]): HouseCityLabel[] {
  const font = fontPixels * px, pad = 6 * px, gap = 3 * px;
  const occupied = blocked.slice();
  const markers = points.map(point => ({ x: point.dotX - px * 3.5, y: point.dotY - px * 3.5, width: px * 7, height: px * 7 }));
  const result: HouseCityLabel[] = [];
  for (const point of points) {
    const { name, dotX, dotY } = point;
    if (dotX < vb[0] || dotX > vb[0] + vb[2] || dotY < vb[1] || dotY > vb[1] + vb[3]) continue;
    // Conservative condensed-font measurement keeps names apart even before fonts settle.
    const width = name.length * font * .54;
    const offsets: [number, number][] = [
      [-width / 2, -8 * px], [8 * px, font * .3], [-width - 8 * px, font * .3], [-width / 2, font + 8 * px],
      [-width - 8 * px, -font * .8], [8 * px, -font * .8], [-width - 8 * px, font + 8 * px], [8 * px, font + 8 * px],
      [-width / 2, -font * 2], [-width / 2, font * 2.8],
    ];
    let chosen: HouseCityLabel | undefined;
    for (const [dx, dy] of offsets) {
      const x = Math.max(vb[0] + pad, Math.min(dotX + dx, vb[0] + vb[2] - pad - width));
      const y = Math.max(vb[1] + pad + font, Math.min(dotY + dy, vb[1] + vb[3] - pad - font * .3));
      const box = { x: x - gap, y: y - font * .9 - gap, width: width + 2 * gap, height: font * 1.15 + 2 * gap };
      if (occupied.some(other => intersects(box, other)) || markers.some(marker => intersects(box, marker))) continue;
      const edgeX = Math.max(x, Math.min(dotX, x + width)), edgeY = Math.max(y - font * .85, Math.min(dotY, y + font * .15));
      chosen = { ...point, x, y, box, leader: Math.hypot(edgeX - dotX, edgeY - dotY) > 10 * px ? { x: edgeX, y: edgeY } : null };
      break;
    }
    // In a crowded small viewport, omit a lower-priority city instead of overlapping text.
    if (chosen) { result.push(chosen); occupied.push(chosen.box); }
  }
  return result;
}

/** Even-odd test of a point against every subpath of an SVG path made of M and L moves (as the district shapes are). */
export function pointInPath(x: number, y: number, d: string): boolean {
  let inside = false;
  let start: [number, number] | null = null, prev: [number, number] | null = null;
  const crossEdge = (a: [number, number], b: [number, number]) => {
    if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) inside = !inside;
  };
  for (const command of d.match(/[MLZmlz][^MLZmlz]*/g) ?? []) {
    const type = command[0].toUpperCase();
    const numbers = command.slice(1).trim().split(/[\s,]+/).filter(Boolean).map(Number);
    if (type === 'Z') {
      if (prev && start) crossEdge(prev, start);
      prev = start;
      continue;
    }
    for (let i = 0; i + 1 < numbers.length; i += 2) {
      const point: [number, number] = [numbers[i], numbers[i + 1]];
      if (type === 'M' || !prev) { start = point; prev = point; continue; }
      crossEdge(prev, point);
      prev = point;
    }
  }
  return inside;
}

/** The cities of a state that sit inside the drawn shape of a district (or any of its counties), never outside it. */
export function districtCityPoints(state: string, shapes: string[]): HouseCityPoint[] {
  return houseCityPoints(state).filter(city => shapes.some(d => pointInPath(city.dotX, city.dotY, d)));
}
