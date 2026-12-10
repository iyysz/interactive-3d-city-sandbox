// 费城近景的道路、水面，以及交给 blocks.js 之前的轮廓采样。
import * as T from 'three';

export function inTown(at, center, half) {
  return Math.abs(at[0] - center[0]) <= half && Math.abs(at[1] - center[1]) <= half;
}

function densify(points, step) {
  const out = [points[0]];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const n = Math.max(1, Math.ceil(len / step));
    for (let k = 1; k <= n; k++) {
      const t = k / n;
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
  }
  return out;
}

function flatRing(ring) {
  const out = [];
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const n = Math.max(1, Math.ceil(len / 24));
    for (let k = 0; k < n; k++) {
      const t = k / n;
      out.push(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t);
    }
  }
  return out;
}

export function blockRecords(records) {
  return records.map(building => ({
    ...building,
    rings: (building.rings || []).map(flatRing).filter(ring => ring.length >= 6),
  })).filter(building => building.rings.length);
}

function snapSeams(lines) {
  const groups = new Map();
  for (const line of lines) {
    if (!line.points || line.points.length < 2 || line.tunnel) continue;
    const list = groups.get(line.id) || [];
    list.push(line);
    groups.set(line.id, list);
  }
  for (const parts of groups.values()) {
    if (parts.length < 2) continue;
    const ends = [];
    for (const part of parts) {
      ends.push({ part, at: 0 });
      ends.push({ part, at: part.points.length - 1 });
    }
    const used = new Set();
    for (let i = 0; i < ends.length; i++) {
      if (used.has(i)) continue;
      const a = ends[i].part.points[ends[i].at];
      let best = -1, bestD = 8;
      for (let j = i + 1; j < ends.length; j++) {
        if (used.has(j) || ends[j].part === ends[i].part) continue;
        const b = ends[j].part.points[ends[j].at];
        const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
        if (d > 0.15 && d < bestD) { best = j; bestD = d; }
      }
      if (best < 0) continue;
      const b = ends[best].part.points[ends[best].at];
      const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      ends[i].part.points[ends[i].at] = mid;
      ends[best].part.points[ends[best].at] = mid.slice();
      used.add(i);
      used.add(best);
    }
  }
}

export function prepareLines(lines, terrainAt, mode) {
  if (mode === 'road') snapSeams(lines);
  const out = [];
  for (const line of lines) {
    if (!line.points || line.points.length < 2) continue;
    if (mode === 'road' && line.tunnel) continue;
    const dense = densify(line.points, 30);
    let points;
    if (mode === 'road' && line.bridge) {
      const y0 = terrainAt(dense[0][0], dense[0][1]) + 0.55;
      const y1 = terrainAt(dense.at(-1)[0], dense.at(-1)[1]) + 0.55;
      points = dense.map((p, i) => {
        const t = dense.length === 1 ? 0 : i / (dense.length - 1);
        const chord = y0 + (y1 - y0) * t;
        return [p[0], p[1], Math.max(chord, terrainAt(p[0], p[1]) + 0.55)];
      });
    } else {
      const lift = mode === 'water' ? 0.35 : 0.55;
      points = dense.map(p => [p[0], p[1], terrainAt(p[0], p[1]) + lift]);
    }
    out.push({ ...line, points });
  }
  return out;
}

function percentile(values, t) {
  if (!values.length) return null;
  const list = values.slice().sort((a, b) => a - b);
  return list[Math.min(list.length - 1, Math.floor((list.length - 1) * t))];
}

function flatLevel(ring, terrainAt) {
  const samples = [];
  const loop = densify(ring.concat([ring[0]]), 40);
  for (let i = 0; i < loop.length - 1; i++) samples.push(terrainAt(loop[i][0], loop[i][1]));
  return percentile(samples, 0.3);
}

function riverLevels(ring, terrainAt) {
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (const p of ring) {
    minX = Math.min(minX, p[0]); minZ = Math.min(minZ, p[1]);
    maxX = Math.max(maxX, p[0]); maxZ = Math.max(maxZ, p[1]);
  }
  const alongX = maxX - minX >= maxZ - minZ;
  const origin = alongX ? minX : minZ;
  const span = Math.max(1, alongX ? maxX - minX : maxZ - minZ);
  const bins = Math.max(1, Math.ceil(span / 120));
  const bucket = Array.from({ length: bins }, () => []);
  const loop = densify(ring, 30);
  const station = p => Math.min(bins - 1, Math.max(0, Math.floor(((alongX ? p[0] : p[1]) - origin) / (span / bins))));
  for (const p of loop) bucket[station(p)].push(terrainAt(p[0], p[1]));
  const level = bucket.map(list => percentile(list, 0.2));
  for (let i = 0; i < level.length; i++) if (level[i] == null) level[i] = level[i - 1] ?? level[i + 1] ?? 0;
  return p => (level[station(p)] ?? 0) + 0.35;
}

function stillWater(kind, ring) {
  if (kind === 'reservoir' || kind === 'lake' || kind === 'pond') return true;
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (const p of ring) {
    minX = Math.min(minX, p[0]); minZ = Math.min(minZ, p[1]);
    maxX = Math.max(maxX, p[0]); maxZ = Math.max(maxZ, p[1]);
  }
  const a = maxX - minX, b = maxZ - minZ;
  return Math.max(a, b) < Math.min(a, b) * 2.2;
}

export function buildWaterBodies(records, terrainAt, material) {
  const pos = [], idx = [], kinds = [];
  for (const body of records) {
    const ring = body.rings?.[0];
    if (!ring || ring.length < 3) continue;
    const outer = densify(ring, 40).map(p => new T.Vector2(p[0], p[1]));
    if (outer.length < 3) continue;
    const holes = (body.rings || []).slice(1).filter(r => r.length >= 3).map(r => densify(r, 40).map(p => new T.Vector2(p[0], p[1])));
    let tris = [];
    try { tris = T.ShapeUtils.triangulateShape(outer, holes); } catch { continue; }
    const flat = [outer, ...holes].flat();
    const still = stillWater(body.kind, ring);
    const waterKind = body.kind === 'reservoir' || body.kind === 'lake' ? 1 : still && body.kind !== 'river' ? 2 : 0;
    const level = still ? flatLevel(ring, terrainAt) : null;
    const along = still ? null : riverLevels(ring, terrainAt);
    if (still && level == null) continue;
    const base = pos.length / 3;
    for (const p of flat) {
      const y = still ? level : along([p.x, p.y]);
      pos.push(p.x, y, p.y);
      kinds.push(waterKind);
    }
    for (const tri of tris) {
      const a = flat[tri[0]], b = flat[tri[1]], c = flat[tri[2]];
      const cx = (a.x + b.x + c.x) / 3, cz = (a.y + b.y + c.y) / 3;
      const ground = terrainAt(cx, cz);
      const y = still ? level : along([cx, cz]);
      if (ground > y + 1.2) continue;
      idx.push(base + tri[0], base + tri[2], base + tri[1]);
    }
  }
  if (!idx.length) return null;
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  geo.setAttribute('waterKind', new T.Float32BufferAttribute(kinds, 1));
  geo.setIndex(idx);
  const mesh = new T.Mesh(geo, material);
  mesh.renderOrder = 6;
  return mesh;
}
