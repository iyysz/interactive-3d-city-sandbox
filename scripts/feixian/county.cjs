const g = require('./geometry.cjs');

function segmentHit(a, b, c, d) {
  const rx = b[0] - a[0], rz = b[1] - a[1];
  const sx = d[0] - c[0], sz = d[1] - c[1];
  const den = rx * sz - rz * sx;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((c[0] - a[0]) * sz - (c[1] - a[1]) * sx) / den;
  const u = ((c[0] - a[0]) * rz - (c[1] - a[1]) * rx) / den;
  if (t <= 1e-8 || t >= 1 - 1e-8 || u < -1e-8 || u > 1 + 1e-8) return null;
  return t;
}

function pointSegmentDistance(p, a, b) {
  const dx = b[0] - a[0], dz = b[1] - a[1];
  const len = dx * dx + dz * dz;
  const t = len ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / len)) : 0;
  return Math.hypot(a[0] + dx * t - p[0], a[1] + dz * t - p[1]);
}

function prepare(ring) {
  const edges = [];
  const buckets = new Map();
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    minX = Math.min(minX, a[0]);
    minZ = Math.min(minZ, a[1]);
    maxX = Math.max(maxX, a[0]);
    maxZ = Math.max(maxZ, a[1]);
    const edge = { a, b };
    edges.push(edge);
    const [tx0, tz0] = g.tileCoord(Math.min(a[0], b[0]), Math.min(a[1], b[1]));
    const [tx1, tz1] = g.tileCoord(Math.max(a[0], b[0]), Math.max(a[1], b[1]));
    for (let tx = tx0; tx <= tx1; tx++) for (let tz = tz0; tz <= tz1; tz++) {
      const key = g.tileKey(tx, tz);
      const list = buckets.get(key);
      if (list) list.push(edge);
      else buckets.set(key, [edge]);
    }
  }
  function edgesNear(a, b) {
    const [tx0, tz0] = g.tileCoord(Math.min(a[0], b[0]), Math.min(a[1], b[1]));
    const [tx1, tz1] = g.tileCoord(Math.max(a[0], b[0]), Math.max(a[1], b[1]));
    const seen = new Set();
    const out = [];
    for (let tx = tx0; tx <= tx1; tx++) for (let tz = tz0; tz <= tz1; tz++) {
      const list = buckets.get(g.tileKey(tx, tz));
      if (!list) continue;
      for (const edge of list) if (!seen.has(edge)) { seen.add(edge); out.push(edge); }
    }
    return out;
  }
  function crossings(a, b) {
    const hits = [];
    for (const edge of edgesNear(a, b)) {
      const t = segmentHit(a, b, edge.a, edge.b);
      if (t != null) hits.push(t);
    }
    hits.sort((p, q) => p - q);
    const unique = [];
    for (const t of hits) if (!unique.length || t - unique.at(-1) > 1e-6) unique.push(t);
    return unique;
  }
  function contains(p) {
    if (p[0] < minX || p[0] > maxX || p[1] < minZ || p[1] > maxZ) return false;
    return g.pointInRing(p[0], p[1], ring);
  }
  function distance(p) {
    const [tx, tz] = g.tileCoord(p[0], p[1]);
    let best = Infinity;
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
      const list = buckets.get(g.tileKey(tx + dx, tz + dz));
      if (!list) continue;
      for (const edge of list) best = Math.min(best, pointSegmentDistance(p, edge.a, edge.b));
    }
    return best;
  }
  function accepts(p) {
    return contains(p) || distance(p) < 2;
  }
  function clipPolyline(points) {
    const kept = [];
    let current = [];
    const flush = () => { if (current.length >= 2) kept.push(current); current = []; };
    for (let i = 0; i < points.length - 1; i++) {
      const a = points[i], b = points[i + 1];
      const marks = [0, ...crossings(a, b), 1];
      for (let k = 0; k < marks.length - 1; k++) {
        const t0 = marks[k], t1 = marks[k + 1];
        if (t1 - t0 < 1e-7) continue;
        const midT = (t0 + t1) * 0.5;
        const mid = [a[0] + (b[0] - a[0]) * midT, a[1] + (b[1] - a[1]) * midT];
        if (!contains(mid)) { flush(); continue; }
        const p0 = [a[0] + (b[0] - a[0]) * t0, a[1] + (b[1] - a[1]) * t0];
        const p1 = [a[0] + (b[0] - a[0]) * t1, a[1] + (b[1] - a[1]) * t1];
        if (!current.length) current.push(p0);
        else if (!g.same(current.at(-1), p0)) { flush(); current.push(p0); }
        current.push(p1);
      }
    }
    flush();
    return kept;
  }
  return {
    ring, bbox: [minX, minZ, maxX, maxZ], contains, accepts, distance, crossings, clipPolyline,
    areaKm2: g.ringArea(ring) / 1e6,
  };
}

module.exports = { prepare };
