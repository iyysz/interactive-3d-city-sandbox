const fs = require('fs');
const zlib = require('zlib');
const path = require('path');
const dir = path.join(__dirname, '..', 'data', 'feixian', 'payloads');
function load(name) {
  return JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(dir, name))).toString('utf8'));
}
const roads = [];
for (const file of fs.readdirSync(dir)) {
  if (!file.endsWith('-roads.gz')) continue;
  for (const line of load(file)) roads.push(line);
}
function distSeg(px, pz, a, b) {
  const dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz || 1;
  let t = ((px - a[0]) * dx + (pz - a[1]) * dz) / l2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (a[0] + t * dx), pz - (a[1] + t * dz));
}
const yi = roads.filter(line => line.name === '沂蒙路');
let hole = null;
for (let z = -1800; z <= 1400; z += 15) {
  let best = 1e9, bx = 0;
  for (const line of yi) {
    for (let i = 1; i < line.points.length; i++) {
      const a = line.points[i - 1], b = line.points[i];
      const dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz || 1;
      let t = ((-2300 - a[0]) * dx + (z - a[1]) * dz) / l2;
      t = Math.max(0, Math.min(1, t));
      const x = a[0] + t * dx;
      const d = Math.hypot(x + 2300, a[1] + t * dz - z);
      if (Math.abs(a[1] + t * dz - z) < 8 && d < best) { best = d; bx = x; }
    }
  }
  // distance from the road's own samples: nearest segment to a probe that follows the previous road x
}
const samples = [];
for (const line of yi) {
  for (let i = 1; i < line.points.length; i++) {
    const a = line.points[i - 1], b = line.points[i];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    samples.push({ len: Math.round(len), a: a.map(v => Math.round(v)), b: b.map(v => Math.round(v)), id: line.id });
  }
}
samples.sort((p, q) => q.len - p.len);
console.log('longest 沂蒙路 segments');
for (const sample of samples.slice(0, 8)) console.log(sample.len, sample.id, sample.a.join(','), '->', sample.b.join(','));

function readI16(file) {
  const raw = zlib.gunzipSync(fs.readFileSync(path.join(dir, file)));
  const out = new Int16Array(raw.buffer, raw.byteOffset, raw.byteLength / 2);
  return out;
}
const heights = readI16('fx--2_-1-terrain.gz');
const samplesN = 65, step = 30, ox = -3840, oz = -1920;
function hAt(x, z) {
  const c = (x - ox) / step, r = (z - oz) / step;
  const c0 = Math.floor(c), r0 = Math.floor(r);
  if (c0 < 0 || r0 < 0 || c0 >= 64 || r0 >= 64) return null;
  return heights[r0 * samplesN + c0];
}
console.log('heights along 沂蒙路');
for (const line of yi) {
  for (const point of line.points) {
    if (point[0] < -3840 || point[0] > -1920 || point[1] < -1920 || point[1] > 0) continue;
    console.log(point.map(v => Math.round(v)).join(','), 'h', hAt(point[0], point[1]));
  }
}
