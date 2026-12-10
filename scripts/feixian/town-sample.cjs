// 费城近景验收采样：坡地房子、道路接缝、桥梁、祊河、水库。
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const g = require('./geometry.cjs');

const root = path.resolve(__dirname, '..', '..');
const indexPath = path.join(root, 'data', 'feixian', 'index.json');
const index = JSON.parse(fs.readFileSync(indexPath, 'utf8'));
const seat = index.places.find(place => place.name.includes('费城'));
const half = 6000;
const NODATA = index.terrain.nodata;
const tiles = new Map();
function readI16(buf) {
  const out = new Int16Array(buf.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = buf.readInt16LE(i * 2);
  return out;
}
function load(id) {
  return JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(root, 'data', 'feixian', 'payloads', id + '.gz'))));
}
for (const tile of index.tiles) {
  if (!tile.layers.terrain) continue;
  const raw = zlib.gunzipSync(fs.readFileSync(path.join(root, 'data', 'feixian', 'payloads', tile.layers.terrain.id + '.gz')));
  tiles.set(tile.id, { meta: tile, heights: readI16(raw) });
}
function terrainAt(x, z) {
  const tx = Math.floor(x / g.TILE), tz = Math.floor(z / g.TILE);
  const tile = tiles.get(g.tileKey(tx, tz));
  if (!tile) return index.terrain.fallback;
  const c = (x - tile.meta.bounds[0]) / g.DEM_STEP;
  const r = (z - tile.meta.bounds[1]) / g.DEM_STEP;
  const cols = index.terrain.samples;
  if (c < 0 || r < 0 || c > cols - 1 || r > cols - 1) return index.terrain.fallback;
  const c0 = Math.floor(c), r0 = Math.floor(r);
  const c1 = Math.min(c0 + 1, cols - 1), r1 = Math.min(r0 + 1, cols - 1);
  const v = (cc, rr) => tile.heights[rr * cols + cc];
  const a = v(c0, r0), b = v(c1, r0), d = v(c0, r1), e = v(c1, r1);
  if ([a, b, d, e].some(n => n === NODATA)) return index.terrain.fallback;
  const u = c - c0, w = r - r0;
  return Math.round(((a * (1 - u) + b * u) * (1 - w) + (d * (1 - u) + e * u) * w) * 10) / 10;
}
const near = (x, z) => Math.abs(x - seat.x) <= half && Math.abs(z - seat.z) <= half;
let slope = null, bridge = null, reservoir = null;
const beng = [];
const ends = new Map();
let roads = 0, tunnels = 0, bridges = 0;
for (const tile of index.tiles) {
  for (const building of load(tile.layers.buildings.id)) {
    if (!near(building.at[0], building.at[1]) || !building.rings?.[0]) continue;
    const hs = building.rings[0].map(p => terrainAt(p[0], p[1]));
    const drop = Math.max(...hs) - Math.min(...hs);
    if (!slope || drop > slope.drop) slope = { id: building.id, kind: building.kind, height: building.height, at: building.at, drop: Math.round(drop * 10) / 10, low: Math.min(...hs), high: Math.max(...hs) };
  }
  for (const layer of ['roads', 'lanes']) {
    for (const line of load(tile.layers[layer].id)) {
      roads++;
      if (line.tunnel) tunnels++;
      if (line.bridge) bridges++;
      if (line.bridge && near(line.points[0][0], line.points[0][1])) {
        const y0 = terrainAt(line.points[0][0], line.points[0][1]);
        const y1 = terrainAt(line.points.at(-1)[0], line.points.at(-1)[1]);
        let dip = 0;
        for (const p of line.points) dip = Math.max(dip, Math.min(y0, y1) - terrainAt(p[0], p[1]));
        if (!bridge || dip > bridge.dip) bridge = { id: line.id, kind: line.kind, dip: Math.round(dip * 10) / 10, ends: [y0, y1] };
      }
      const list = ends.get(line.id) || [];
      list.push(line.points[0], line.points.at(-1));
      ends.set(line.id, list);
    }
  }
  for (const body of load(tile.layers.water.id)) {
    if (body.name === '祊河' && body.points) beng.push(body.points[Math.floor(body.points.length / 2)]);
    if (body.kind === 'reservoir' && body.rings?.[0]) {
      let area = 0;
      const ring = body.rings[0];
      for (let i = 0; i < ring.length; i++) {
        const p = ring[i], q = ring[(i + 1) % ring.length];
        area += p[0] * q[1] - q[0] * p[1];
      }
      area = Math.abs(area) * 0.5;
      if (!reservoir || area > reservoir.area) {
        const hs = ring.map(p => terrainAt(p[0], p[1])).sort((a, b) => a - b);
        const level = hs[Math.floor((hs.length - 1) * 0.3)];
        let x = 0, z = 0;
        for (const p of ring) { x += p[0]; z += p[1]; }
        reservoir = { area: Math.round(area), level, shore: [hs[0], hs.at(-1)], at: [Math.round(x / ring.length), Math.round(z / ring.length)] };
      }
    }
  }
}
let seamGaps = 0, checked = 0;
for (const points of ends.values()) {
  for (let i = 0; i < points.length; i++) {
    let best = Infinity;
    for (let j = 0; j < points.length; j++) if (i !== j) best = Math.min(best, Math.hypot(points[i][0] - points[j][0], points[i][1] - points[j][1]));
    if (best < 8) { checked++; if (best > 0.3) seamGaps++; }
  }
}
const bengHeights = beng.slice(0, 12).map(p => ({ x: Math.round(p[0]), z: Math.round(p[1]), y: terrainAt(p[0], p[1]) }));
const report = {
  closeup: { name: '费城街道', center: [seat.x, seat.z], size: 12000 },
  seatElevation: terrainAt(seat.x, seat.z),
  slope,
  bridge,
  benghe: bengHeights,
  reservoir,
  roads: { segments: roads, bridges, tunnels, nearJoins: checked, seamGaps },
};
index.closeup = report.closeup;
fs.writeFileSync(indexPath, JSON.stringify(index));
fs.writeFileSync(path.join(root, 'data', 'feixian', 'town-sample.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
