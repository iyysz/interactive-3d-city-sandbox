// 从 GlobalBuildingAtlas 的 5° 多边形瓦片里裁出费县轮廓。
// node scripts/feixian/clip-gba.cjs cache/gba-e115_n40_e120_n35.geojson cache/feixian-gba.ndjson
const fs = require('node:fs');
const path = require('node:path');
const g = require('./geometry.cjs');
const countyGeom = require('./county.cjs');

const R = 20037508.342789244;
const root = path.resolve(__dirname, '..', '..');

function mercatorToLonLat(x, y) {
  const lon = (x / R) * 180;
  const lat = (Math.atan(Math.sinh((y / R) * Math.PI)) * 180) / Math.PI;
  return [lon, lat];
}
function mercatorBox(bbox) {
  const corners = [
    projectMercator(bbox[0], bbox[1]),
    projectMercator(bbox[2], bbox[1]),
    projectMercator(bbox[0], bbox[3]),
    projectMercator(bbox[2], bbox[3]),
  ];
  return [
    Math.min(...corners.map(p => p[0])) - 2500,
    Math.min(...corners.map(p => p[1])) - 2500,
    Math.max(...corners.map(p => p[0])) + 2500,
    Math.max(...corners.map(p => p[1])) + 2500,
  ];
}
function projectMercator(lon, lat) {
  const x = (lon * R) / 180;
  const phi = (lat * Math.PI) / 180;
  const y = Math.log(Math.tan(Math.PI / 4 + phi / 2)) * (R / Math.PI);
  return [x, y];
}
function simplify(ring, tolerance) {
  if (ring.length <= 16) return ring;
  const keep = new Uint8Array(ring.length);
  keep[0] = 1;
  keep[ring.length - 1] = 1;
  const stack = [[0, ring.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    let best = -1;
    let bestDist = tolerance;
    const ax = ring[a][0], az = ring[a][1], bx = ring[b][0], bz = ring[b][1];
    const dx = bx - ax, dz = bz - az;
    const len = dx * dx + dz * dz;
    for (let i = a + 1; i < b; i++) {
      let dist;
      if (len < 1e-6) dist = Math.hypot(ring[i][0] - ax, ring[i][1] - az);
      else {
        const t = Math.max(0, Math.min(1, ((ring[i][0] - ax) * dx + (ring[i][1] - az) * dz) / len));
        dist = Math.hypot(ax + dx * t - ring[i][0], az + dz * t - ring[i][1]);
      }
      if (dist > bestDist) { bestDist = dist; best = i; }
    }
    if (best >= 0) {
      keep[best] = 1;
      stack.push([a, best], [best, b]);
    }
  }
  const out = [];
  for (let i = 0; i < ring.length; i++) if (keep[i]) out.push(ring[i]);
  return out.length >= 3 ? out : ring;
}
function localRing(outer) {
  const ring = [];
  for (const point of outer) {
    const [lon, lat] = mercatorToLonLat(point[0], point[1]);
    const projected = projectLocal(lon, lat);
    const last = ring.at(-1);
    if (!last || !g.same(last, projected)) ring.push(projected);
  }
  if (ring.length >= 2 && g.same(ring[0], ring.at(-1))) ring.pop();
  return ring.length >= 3 ? simplify(ring, 0.8) : null;
}
function projectLocal(lon, lat) {
  const [x, z] = g.project(lon, lat);
  return [g.r1(x), g.r1(z)];
}
function firstPair(text) {
  const match = text.match(/\[\s*(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)\s*,\s*(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)/);
  return match ? [Number(match[1]), Number(match[2])] : null;
}
function featureEnd(text) {
  let depth = 0;
  let quote = false;
  let escape = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      if (escape) escape = false;
      else if (ch === '\\') escape = true;
      else if (ch === '"') quote = false;
      continue;
    }
    if (ch === '"') quote = true;
    else if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return i + 1;
    }
  }
  return -1;
}

async function main() {
  const input = path.resolve(process.argv[2] || path.join(root, 'cache', 'gba-e115_n40_e120_n35.geojson'));
  const output = path.resolve(process.argv[3] || path.join(root, 'cache', 'feixian-gba.ndjson'));
  const index = JSON.parse(fs.readFileSync(path.join(root, 'data', 'feixian', 'index.json'), 'utf8'));
  const county = countyGeom.prepare(index.county.ring);
  const box = mercatorBox(index.county.bbox);
  const expected = 10487781103;
  const size = fs.statSync(input).size;
  const partial = process.argv.includes('--partial');
  if (size !== expected && !partial) throw new Error('GBA 瓦片还没下完，当前 ' + size + ' / ' + expected);
  const out = fs.createWriteStream(output);
  const stream = fs.createReadStream(input, { highWaterMark: 8 * 1024 * 1024 });
  let pending = '';
  let seen = 0;
  let kept = 0;
  let skipped = 0;
  const marker = '{ "type": "Feature"';
  for await (const chunk of stream) {
    pending += chunk.toString('utf8');
    let start = pending.indexOf(marker);
    while (start >= 0) {
      const end = featureEnd(pending.slice(start));
      if (end < 0) {
        if (start > 0) pending = pending.slice(start);
        break;
      }
      const text = pending.slice(start, start + end);
      pending = pending.slice(start + end);
      seen++;
      const pair = firstPair(text);
      if (!pair || pair[0] < box[0] || pair[0] > box[2] || pair[1] < box[1] || pair[1] > box[3]) skipped++;
      else {
        let feature;
        try { feature = JSON.parse(text); } catch { feature = null; }
        const outer = feature && feature.geometry && feature.geometry.type === 'Polygon' ? feature.geometry.coordinates[0] : null;
        const ring = outer && localRing(outer);
        const at = ring && g.representative(ring);
        if (ring && at && county.contains(at) && g.ringArea(ring) >= 12 && g.ringArea(ring) < 200000) {
          const id = 'gba-' + (feature.properties && feature.properties.id || kept);
          out.write(JSON.stringify({ id, src: 'gba', kind: 'yes', ring }) + '\n');
          kept++;
        }
      }
      if (seen % 200000 === 0) console.log(JSON.stringify({ seen, kept, skipped }));
      start = pending.indexOf(marker);
    }
  }
  await new Promise((resolve, reject) => out.end(err => err ? reject(err) : resolve()));
  console.log(JSON.stringify({ seen, kept, skipped, output }, null, 2));
}

main().catch(error => {
  console.error(error);
  process.exit(1);
});
