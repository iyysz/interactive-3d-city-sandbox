const ORIGIN = [117.98, 35.27];
const SCALE = [90800, 111320];
const TILE = 1920;
const DEM_STEP = 30;
const DEM_SAMPLES = 65;

function project(lon, lat) {
  return [(lon - ORIGIN[0]) * SCALE[0], (ORIGIN[1] - lat) * SCALE[1]];
}
function unproject(x, z) {
  return [ORIGIN[0] + x / SCALE[0], ORIGIN[1] - z / SCALE[1]];
}
function tileCoord(x, z) {
  return [Math.floor(x / TILE), Math.floor(z / TILE)];
}
function tileKey(tx, tz) {
  return tx + '_' + tz;
}
function tileBox(tx, tz) {
  return [tx * TILE, tz * TILE, (tx + 1) * TILE, (tz + 1) * TILE];
}
function r1(n) {
  return Math.round(n * 10) / 10;
}
function same(a, b) {
  return a && b && Math.abs(a[0] - b[0]) < 0.05 && Math.abs(a[1] - b[1]) < 0.05;
}
function pointInRing(x, z, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0], zi = ring[i][1], xj = ring[j][0], zj = ring[j][1];
    if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}
function ringArea(ring) {
  let a = 0;
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i], q = ring[(i + 1) % ring.length];
    a += p[0] * q[1] - q[0] * p[1];
  }
  return Math.abs(a) * 0.5;
}
function cleanRing(points) {
  const ring = [];
  for (const p of points) {
    if (!p) return null;
    const q = [p[0], p[1]];
    const last = ring.at(-1);
    if (!last || !same(last, q)) ring.push(q);
  }
  if (ring.length >= 2 && same(ring[0], ring.at(-1))) ring.pop();
  return ring.length >= 3 ? ring : null;
}
function representative(ring) {
  let x = 0, z = 0;
  for (const p of ring) { x += p[0]; z += p[1]; }
  x /= ring.length; z /= ring.length;
  if (pointInRing(x, z, ring)) return [x, z];
  let best = 0, bestLen = -1;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len > bestLen) { best = i; bestLen = len; }
  }
  const a = ring[best], b = ring[(best + 1) % ring.length];
  return [(a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5];
}
function clipRing(ring, box) {
  const [minX, minZ, maxX, maxZ] = box;
  const stages = [
    { inside: p => p[0] >= minX - 1e-6, hit: (a, b) => [minX, a[1] + (b[1] - a[1]) * (minX - a[0]) / (b[0] - a[0])] },
    { inside: p => p[0] <= maxX + 1e-6, hit: (a, b) => [maxX, a[1] + (b[1] - a[1]) * (maxX - a[0]) / (b[0] - a[0])] },
    { inside: p => p[1] >= minZ - 1e-6, hit: (a, b) => [a[0] + (b[0] - a[0]) * (minZ - a[1]) / (b[1] - a[1]), minZ] },
    { inside: p => p[1] <= maxZ + 1e-6, hit: (a, b) => [a[0] + (b[0] - a[0]) * (maxZ - a[1]) / (b[1] - a[1]), maxZ] },
  ];
  let output = ring;
  for (const edge of stages) {
    if (output.length < 3) return null;
    const input = output;
    output = [];
    for (let i = 0; i < input.length; i++) {
      const cur = input[i], prev = input[(i + input.length - 1) % input.length];
      const cin = edge.inside(cur), pin = edge.inside(prev);
      if (cin) {
        if (!pin) output.push(edge.hit(prev, cur));
        output.push(cur);
      } else if (pin) output.push(edge.hit(prev, cur));
    }
  }
  return output.length >= 3 ? output : null;
}
function outCode(p, box) {
  let c = 0;
  if (p[0] < box[0]) c |= 1;
  else if (p[0] > box[2]) c |= 2;
  if (p[1] < box[1]) c |= 4;
  else if (p[1] > box[3]) c |= 8;
  return c;
}
function clipSegment(a, b, box) {
  let A = [a[0], a[1]], B = [b[0], b[1]];
  let ca = outCode(A, box), cb = outCode(B, box);
  for (let n = 0; n < 16; n++) {
    if (!(ca | cb)) return [A, B];
    if (ca & cb) return null;
    const outsideA = ca !== 0;
    const c = outsideA ? ca : cb;
    const P = outsideA ? A : B;
    const Q = outsideA ? B : A;
    let x = P[0], z = P[1];
    if (c & 1) { z = P[1] + (Q[1] - P[1]) * (box[0] - P[0]) / (Q[0] - P[0]); x = box[0]; }
    else if (c & 2) { z = P[1] + (Q[1] - P[1]) * (box[2] - P[0]) / (Q[0] - P[0]); x = box[2]; }
    else if (c & 4) { x = P[0] + (Q[0] - P[0]) * (box[1] - P[1]) / (Q[1] - P[1]); z = box[1]; }
    else { x = P[0] + (Q[0] - P[0]) * (box[3] - P[1]) / (Q[1] - P[1]); z = box[3]; }
    if (outsideA) { A = [x, z]; ca = outCode(A, box); }
    else { B = [x, z]; cb = outCode(B, box); }
  }
  return null;
}
function segmentsOf(points) {
  const parts = [];
  let current = [];
  for (const p of points) {
    if (!p) {
      if (current.length >= 2) parts.push(current);
      current = [];
      continue;
    }
    const q = [p[0], p[1]];
    if (!current.length || !same(current.at(-1), q)) current.push(q);
  }
  if (current.length >= 2) parts.push(current);
  return parts;
}
function clipPolyline(points, box) {
  const kept = [];
  let current = [];
  const flush = () => { if (current.length >= 2) kept.push(current); current = []; };
  for (let i = 0; i < points.length - 1; i++) {
    const seg = clipSegment(points[i], points[i + 1], box);
    if (!seg) { flush(); continue; }
    if (!current.length) current.push(seg[0]);
    else if (!same(current.at(-1), seg[0])) { flush(); current.push(seg[0]); }
    current.push(seg[1]);
  }
  flush();
  return kept;
}

module.exports = {
  ORIGIN, SCALE, TILE, DEM_STEP, DEM_SAMPLES,
  project, unproject, tileCoord, tileKey, tileBox, r1, same,
  pointInRing, ringArea, cleanRing, representative, clipRing, segmentsOf, clipPolyline,
};
