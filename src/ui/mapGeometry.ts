export type Bounds = [number, number, number, number];
export interface MapShape { id: string; name: string; d: string; bbox: Bounds }
export interface CountyGeometry { states: Record<string, MapShape>; counties: Record<string, MapShape[]> }
interface TopologyShape { id: string; type: 'Polygon' | 'MultiPolygon'; arcs: number[][] | number[][][]; properties: { name: string } }
interface CountyTopology {
  transform: { scale: [number, number]; translate: [number, number] };
  arcs: [number, number][][];
  objects: Record<'states' | 'counties', { geometries: TopologyShape[] }>;
}
const CODES = '01 AL|02 AK|04 AZ|05 AR|06 CA|08 CO|09 CT|10 DE|11 DC|12 FL|13 GA|15 HI|16 ID|17 IL|18 IN|19 IA|20 KS|21 KY|22 LA|23 ME|24 MD|25 MA|26 MI|27 MN|28 MS|29 MO|30 MT|31 NE|32 NV|33 NH|34 NJ|35 NM|36 NY|37 NC|38 ND|39 OH|40 OK|41 OR|42 PA|44 RI|45 SC|46 SD|47 TN|48 TX|49 UT|50 VT|51 VA|53 WA|54 WV|55 WI|56 WY';
export const CODE_BY_FIPS = new Map(CODES.split('|').map((entry) => entry.split(' ') as [string, string]));

/** Upright geometry in ordinary SVG-sized units. Strokes do not depend on vector-effect. */
export function decodeCountyGeometry(topo: CountyTopology): CountyGeometry {
  const arcs = topo.arcs.map((arc) => {
    let x = 0, y = 0;
    return arc.map(([dx, dy]): [number, number] => {
      x += dx; y += dy;
      const lon = x * topo.transform.scale[0] + topo.transform.translate[0];
      const lat = y * topo.transform.scale[1] + topo.transform.translate[1];
      return [lon * 100, -Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360)) * 180 / Math.PI * 100];
    });
  });
  const records = (object: 'states' | 'counties') => topo.objects[object].geometries.map((shape): MapShape => {
    const id = String(shape.id).padStart(object === 'states' ? 2 : 5, '0');
    const polygons = shape.type === 'Polygon' ? [shape.arcs as number[][]] : shape.arcs as number[][][];
    const bbox: Bounds = [Infinity, Infinity, -Infinity, -Infinity];
    const d = polygons.flatMap((polygon) => polygon.map((ring) => {
      const points = ring.flatMap((arcId, index) => {
        const decoded = arcId < 0 ? arcs[~arcId].slice().reverse() : arcs[arcId];
        return index ? decoded.slice(1) : decoded;
      });
      return points.map(([rawX, y], index) => {
        const x = id.startsWith('02') && rawX > 0 ? rawX - 36000 : rawX;
        bbox[0] = Math.min(bbox[0], x); bbox[1] = Math.min(bbox[1], y);
        bbox[2] = Math.max(bbox[2], x); bbox[3] = Math.max(bbox[3], y);
        return `${index ? 'L' : 'M'}${x.toFixed(2)},${y.toFixed(2)}`;
      }).join('') + 'Z';
    })).join('');
    return { id, name: shape.properties.name, d, bbox };
  });
  const states: CountyGeometry['states'] = {}, counties: CountyGeometry['counties'] = {};
  for (const state of records('states')) {
    const code = CODE_BY_FIPS.get(state.id);
    if (code) { states[code] = state; counties[code] = []; }
  }
  for (const county of records('counties')) {
    const code = CODE_BY_FIPS.get(county.id.slice(0, 2));
    if (code) counties[code]?.push(county);
  }
  return { states, counties };
}
let geometryPromise: Promise<CountyGeometry> | null = null;
export function loadCountyGeometry(): Promise<CountyGeometry> {
  if (!geometryPromise) geometryPromise = fetch(`${import.meta.env.BASE_URL}broadcast/counties-geographic.json`)
    .then((r) => { if (!r.ok) throw new Error('County boundaries could not be loaded.'); return r.json(); })
    .then(decodeCountyGeometry).catch((error) => { geometryPromise = null; throw error; });
  return geometryPromise;
}
export function fitBounds([x0, y0, x1, y1]: Bounds, aspect: number): Bounds {
  const pad = Math.max(x1 - x0, y1 - y0) * .075;
  const width = Math.max(x1 - x0 + 2 * pad, (y1 - y0 + 2 * pad) * aspect), height = width / aspect;
  return [(x0 + x1 - width) / 2, (y0 + y1 - height) / 2, width, height];
}
/** Label offsets are rendered pixels at 22px type, not fractions of the map. */
export type CityLabel = [fips: string, name: string, dx?: number, dy?: number, anchor?: 'start' | 'middle' | 'end'];
export const CITY_LABELS: Record<string, CityLabel[]> = {
  OH: [['39095', 'Toledo', 0, -12], ['39035', 'Cleveland', 0, -14], ['39153', 'Akron', 12, 27, 'start'], ['39099', 'Youngstown', 12, -10, 'start'], ['39049', 'Columbus', 0, -12], ['39113', 'Dayton', -12, -10, 'end'], ['39061', 'Cincinnati', 0, 27]],
  TX: [['48303', 'Lubbock', 0, -12], ['48113', 'Dallas', 0, -12], ['48141', 'El Paso', 10, -12, 'start'], ['48453', 'Austin', 12, -12, 'start'], ['48029', 'San Antonio', -12, -10, 'end'], ['48201', 'Houston', 12, -10, 'start'], ['48355', 'Corpus Christi', 12, 27, 'start'], ['48479', 'Laredo', -12, -10, 'end']],
  VA: [['51013', 'Arlington', 12, -18, 'start'], ['51059', 'Fairfax', -12, 17, 'end'], ['51540', 'Charlottesville', -12, -12, 'end'], ['51760', 'Richmond', 12, -12, 'start'], ['51770', 'Roanoke', 0, -12], ['51710', 'Norfolk', -14, -14, 'end'], ['51810', 'Virginia Beach', 12, 28, 'start']],
  KS: [['20161', 'Manhattan', -12, -17, 'end'], ['20177', 'Topeka', 0, -16], ['20209', 'Kansas City', 12, -14, 'start'], ['20045', 'Lawrence', 12, 28, 'start'], ['20057', 'Dodge City', 0, -12]],
};
// Official Census 2024 Gazetteer place internal points, in [longitude, latitude].
// https://www2.census.gov/geo/docs/maps-data/data/gazetteer/2024_Gazetteer/2024_gaz_place_{20,39,48,51}.txt
// These locate each named place itself, never its surrounding county centroid.
export const CITY_COORDINATES: Record<string, [number, number]> = {
  "Toledo": [
    -83.581861,
    41.664071
  ],
  "Cleveland": [
    -81.679435,
    41.478462
  ],
  "Akron": [
    -81.521429,
    41.080456
  ],
  "Youngstown": [
    -80.645902,
    41.099095
  ],
  "Columbus": [
    -82.984882,
    39.983938
  ],
  "Dayton": [
    -84.199632,
    39.784743
  ],
  "Cincinnati": [
    -84.505829,
    39.140183
  ],
  "Lubbock": [
    -101.888883,
    33.561901
  ],
  "Dallas": [
    -96.766513,
    32.793333
  ],
  "El Paso": [
    -106.431106,
    31.84778
  ],
  "Austin": [
    -97.754134,
    30.298622
  ],
  "San Antonio": [
    -98.524635,
    29.462809
  ],
  "Houston": [
    -95.388806,
    29.785743
  ],
  "Corpus Christi": [
    -97.173385,
    27.754252
  ],
  "Laredo": [
    -99.489181,
    27.560379
  ],
  "Arlington": [
    -77.100703,
    38.878337
  ],
  "Fairfax": [
    -77.299025,
    38.853183
  ],
  "Charlottesville": [
    -78.485381,
    38.037658
  ],
  "Richmond": [
    -77.476009,
    37.531399
  ],
  "Roanoke": [
    -79.958174,
    37.278458
  ],
  "Norfolk": [
    -76.244641,
    36.923015
  ],
  "Virginia Beach": [
    -76.029142,
    36.779525
  ],
  "Manhattan": [
    -96.605864,
    39.188307
  ],
  "Topeka": [
    -95.696191,
    39.034673
  ],
  "Kansas City": [
    -94.741781,
    39.122539
  ],
  "Lawrence": [
    -95.265468,
    38.959551
  ],
  "Dodge City": [
    -100.017863,
    37.76067
  ]
};
export function projectCity([longitude, latitude]: [number, number]): [number, number] {
  return [longitude * 100, -Math.log(Math.tan(Math.PI / 4 + latitude * Math.PI / 360)) * 180 / Math.PI * 100];
}
export interface CityPlacement {
  name: string; dotX: number; dotY: number; x: number; y: number;
  box: { x: number; y: number; width: number; height: number };
  leader: { x: number; y: number } | null;
}

/** Place text in screen-sized boxes while preserving the source county marker. */
export function placeCityLabels(labels: CityLabel[], counties: MapShape[], vb: Bounds, px: number, fontPixels: number, measure: (text: string) => number): CityPlacement[] {
  const font = fontPixels * px, offsetScale = fontPixels / 22;
  const padding = 12 * px, gap = 5 * px;
  const sources = labels.flatMap(([id, name, dx = 0, dy = -12, anchor = 'middle']) => {
    const county = counties.find(c => c.id === id);
    if (!county) return [];
    const location = CITY_COORDINATES[name];
    if (!location) return [];
    const [dotX, dotY] = projectCity(location);
    return [{ name, dotX, dotY, dx: dx*px*offsetScale, dy: dy*px*offsetScale, anchor }];
  });
  type Box = CityPlacement['box'];
  const overlap = (a: Box, b: Box) => Math.max(0, Math.min(a.x+a.width,b.x+b.width)-Math.max(a.x,b.x)) * Math.max(0, Math.min(a.y+a.height,b.y+b.height)-Math.max(a.y,b.y));
  const occupied: Box[] = [{ x: vb[0]+8*px, y: vb[1]+8*px, width: 160*px, height: 42*px }];
  return sources.map(source => {
    const { name, dotX, dotY, dx, dy, anchor } = source;
    const width = measure(name)*px, height = font*1.12;
    const preferredX = dotX+dx-(anchor==='middle'?width/2:anchor==='end'?width:0);
    const preferredY = dotY+dy;
    const candidates: [number,number][] = [
      [preferredX,preferredY], [dotX-width/2,dotY-12*px], [dotX-width/2,dotY+font+11*px],
      [dotX+13*px,dotY-font*.3], [dotX-width-13*px,dotY-font*.3],
      [dotX-width-12*px,dotY-font-14*px], [dotX+12*px,dotY-font-14*px],
      [dotX-width-12*px,dotY+font+15*px], [dotX+12*px,dotY+font+15*px],
      [dotX-width/2,dotY-font*2.5], [dotX-width/2,dotY+font*3],
    ];
    let best: { x:number; y:number; box:Box; cost:number } | undefined;
    for (const [rawX, rawY] of candidates) {
      const x = Math.max(vb[0]+padding,Math.min(rawX,vb[0]+vb[2]-padding-width));
      const y = Math.max(vb[1]+padding+font*.9,Math.min(rawY,vb[1]+vb[3]-padding-font*.22));
      const box = {x:x-gap/2,y:y-font*.9-gap/2,width:width+gap,height:height+gap};
      const overlapArea = occupied.reduce((sum,other)=>sum+overlap(box,other),0);
      const dots = sources.reduce((sum,point)=>sum+overlap(box,{x:point.dotX-5*px,y:point.dotY-5*px,width:10*px,height:10*px}),0);
      const distance = Math.hypot(x-preferredX,y-preferredY)/px;
      const cost = (overlapArea+dots*2)/(px*px)*100 + distance;
      if (!best || cost<best.cost) best={x,y,box,cost};
      if (cost===0) break;
    }
    const placed=best!; occupied.push(placed.box);
    const edgeX=Math.max(placed.x,Math.min(dotX,placed.x+width));
    const edgeY=Math.max(placed.y-font*.85,Math.min(dotY,placed.y+font*.12));
    const leader=Math.hypot(edgeX-dotX,edgeY-dotY)>18*px ? {x:edgeX,y:edgeY}:null;
    return {name,dotX,dotY,x:placed.x,y:placed.y,box:placed.box,leader};
  });
}

const stateLabelAnchorCache = new Map<string, [number, number]>();
let stateLabelAnchorComputations = 0;
export function getStateLabelAnchorComputeCount(): number { return stateLabelAnchorComputations; }

/** Use an interior point of the main landmass, avoiding bbox centers in water. */
export function stateLabelAnchor(path: string): [number, number] {
  const cached = stateLabelAnchorCache.get(path);
  if (cached) return cached;
  stateLabelAnchorComputations++;
  const rings = (path.match(/[Mm][^Mm]*/g) ?? []).map(part => {
    const numbers=(part.match(/-?\d*\.?\d+(?:e[-+]?\d+)?/gi) ?? []).map(Number);
    const points: [number,number][]=[];for(let i=0;i+1<numbers.length;i+=2)points.push([numbers[i],numbers[i+1]]);
    return points;
  }).filter(ring=>ring.length>=3);
  const area=(ring:[number,number][])=>Math.abs(ring.reduce((sum,p,i)=>{const q=ring[(i+1)%ring.length];return sum+p[0]*q[1]-q[0]*p[1];},0));
  const ring=rings.sort((a,b)=>area(b)-area(a))[0];
  if(!ring)return [0,0];
  const xs=ring.map(p=>p[0]),ys=ring.map(p=>p[1]);const x0=Math.min(...xs),x1=Math.max(...xs),y0=Math.min(...ys),y1=Math.max(...ys);
  const clearance=(x:number,y:number)=>{
    let inside=false,min=Infinity;
    for(let i=0,j=ring.length-1;i<ring.length;j=i++){
      const a=ring[i],b=ring[j];
      if((a[1]>y)!==(b[1]>y)&&x<(b[0]-a[0])*(y-a[1])/(b[1]-a[1])+a[0])inside=!inside;
      const dx=b[0]-a[0],dy=b[1]-a[1],t=Math.max(0,Math.min(1,((x-a[0])*dx+(y-a[1])*dy)/(dx*dx+dy*dy||1)));
      min=Math.min(min,(x-a[0]-t*dx)**2+(y-a[1]-t*dy)**2);
    }
    return inside?min:-1;
  };
  let best:[number,number]=ring[0],bestScore=-1;
  for(let ix=0;ix<=24;ix++)for(let iy=0;iy<=24;iy++){
    const x=x0+(x1-x0)*ix/24,y=y0+(y1-y0)*iy/24,score=clearance(x,y);
    if(score>bestScore){best=[x,y];bestScore=score;}
  }
  let step=Math.max(x1-x0,y1-y0)/24;
  for(let pass=0;pass<3;pass++){
    const center=best;step/=3;
    for(let ix=-2;ix<=2;ix++)for(let iy=-2;iy<=2;iy++){
      const x=center[0]+ix*step,y=center[1]+iy*step,score=clearance(x,y);
      if(score>bestScore){best=[x,y];bestScore=score;}
    }
  }
  stateLabelAnchorCache.set(path, best);
  return best;
}
