import * as T from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { gunzipSync, strFromU8 } from 'three/addons/libs/fflate.module.js';

const NEAR_M = 2000, FAR_M = 8000, HYS = 0.1;
const statusEl = document.getElementById('status');
const metricsEl = document.getElementById('metrics');
const retryEl = document.getElementById('retry');
const started = performance.now();
const frames = [];
let decodedBytes = 0, decodedPeak = 0, gpuBytes = 0, gpuPeak = 0, firstInteractive = 0, released = 0, lastFrame = 0;
const gaps = [];
let failed = new Set(), broke = new Set();
const breakOnce = new URLSearchParams(location.search).get('break');

function setStatus(text) { statusEl.textContent = text; }
function metric(name, value) {
  let row = metricsEl.querySelector(`[data-k="${name}"]`);
  if (!row) {
    const dt = document.createElement('dt'); dt.textContent = name;
    row = document.createElement('dd'); row.dataset.k = name;
    metricsEl.append(dt, row);
  }
  row.textContent = value;
}
function b64(text) {
  const bin = atob(text);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
function inflate(id) {
  const el = document.getElementById(id);
  if (!el) throw new Error('缺少载荷 ' + id);
  if (breakOnce === id && !broke.has(id)) { broke.add(id); throw new Error('样例故障 ' + id); }
  const raw = gunzipSync(b64(el.textContent.trim()));
  decodedBytes += raw.byteLength;
  decodedPeak = Math.max(decodedPeak, decodedBytes);
  return raw;
}
function readI16(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out = new Int16Array(bytes.byteLength / 2);
  for (let i = 0; i < out.length; i++) out[i] = view.getInt16(i * 2, true);
  return out;
}
function jsonPayload(id) { return JSON.parse(strFromU8(inflate(id))); }

const index = JSON.parse(document.getElementById('fx-index').textContent);
const TILE = index.tileSize;
const samples = index.terrain.samples;
const step = index.terrain.step;
const nodata = index.terrain.nodata;
const tiles = new Map(index.tiles.map(tile => [tile.id, { meta: tile, band: '', decoded: null, meshes: [], error: '' }]));
const queue = [];
const seen = new Set();
let overview = null;

function enqueue(id) {
  if (seen.has(id) || failed.has(id)) return;
  seen.add(id);
  queue.push(id);
}
function terrainAt(x, z) {
  let best = null, bestD = Infinity;
  for (const tile of tiles.values()) {
    if (!tile.decoded?.heights) continue;
    const box = tile.meta.bounds;
    if (x < box[0] - step || x > box[2] + step || z < box[1] - step || z > box[3] + step) continue;
    const c = (x - box[0]) / step, r = (z - box[1]) / step;
    if (c < -0.5 || r < -0.5 || c > samples - 0.5 || r > samples - 0.5) continue;
    const d = Math.hypot(Math.max(0, box[0] - x, x - box[2]), Math.max(0, box[1] - z, z - box[3]));
    if (d < bestD) { bestD = d; best = sampleGrid(tile.decoded.heights, samples, c, r); }
  }
  if (best != null) return best;
  if (overview) {
    const b = overview.bounds;
    const c = (x - b[0]) / overview.step, r = (z - b[1]) / overview.step;
    return sampleGrid(overview.heights, overview.cols, c, r) ?? index.terrain.fallback;
  }
  return index.terrain.fallback;
}
function sampleGrid(heights, cols, c, r) {
  const rows = heights.length / cols;
  if (c < 0 || r < 0 || c > cols - 1 || r > rows - 1) return null;
  const c0 = Math.floor(c), r0 = Math.floor(r);
  const c1 = Math.min(c0 + 1, cols - 1), r1 = Math.min(r0 + 1, rows - 1);
  const v = (cc, rr) => heights[rr * cols + cc];
  const a = v(c0, r0), b = v(c1, r0), d = v(c0, r1), e = v(c1, r1);
  if ([a, b, d, e].some(n => n === nodata)) return null;
  const u = c - c0, w = r - r0;
  return (a * (1 - u) + b * u) * (1 - w) + (d * (1 - u) + e * u) * w;
}

const labelNodes = (index.places || []).map(place => {
  const el = document.createElement('div');
  el.className = 'place-label rank-' + place.rank;
  el.textContent = place.name;
  document.getElementById('labels').append(el);
  return { ...place, el, anchor: new T.Vector3(place.x, 0, place.z) };
});
const view = document.getElementById('view');
const renderer = new T.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.5));
renderer.outputColorSpace = T.SRGBColorSpace;
view.append(renderer.domElement);
const scene = new T.Scene();
scene.background = new T.Color('#d5e0d8');
scene.fog = new T.Fog('#d5e0d8', 5000, 22000);
const camera = new T.PerspectiveCamera(48, 1, 0.8, 80000);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.maxPolarAngle = Math.PI * 0.49;
controls.minDistance = 40;
controls.maxDistance = 24000;
scene.add(new T.HemisphereLight('#f4f7fb', '#8d7a62', 1.15));
const sun = new T.DirectionalLight('#fff4e4', 1.8);
sun.position.set(-0.6, 1.2, 0.4);
scene.add(sun);
const root = new T.Group();
scene.add(root);
const materials = {
  near: new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide }),
  mid: new T.MeshLambertMaterial({ color: '#d5cfc2', side: T.DoubleSide }),
  far: new T.MeshLambertMaterial({ color: '#b7b1a4', side: T.DoubleSide }),
  road: new T.MeshLambertMaterial({ color: '#4a433b', side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }),
  lane: new T.MeshLambertMaterial({ color: '#6a6458', side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }),
  water: new T.MeshLambertMaterial({ color: '#2f86b5', transparent: true, opacity: 0.96, side: T.DoubleSide, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -8, polygonOffsetUnits: -8 }),
  ground: new T.MeshLambertMaterial({ color: '#8ea184', flatShading: true }),
};
const kindColor = new T.Color();
function colorFor(kind, seed) {
  const palette = { residential: '#c6b49a', apartments: '#b7a894', house: '#d2c2a6', commercial: '#8ea6ae', retail: '#b7c0b4', office: '#7f98a4', industrial: '#9aa297', warehouse: '#a3a898', school: '#c2b8a4', hospital: '#d5d0c6', yes: '#c3b7a4' };
  kindColor.set(palette[kind] || palette.yes);
  kindColor.offsetHSL(0, 0, ((seed % 5) - 2) * 0.02);
  return kindColor;
}
function track(mesh) {
  let bytes = 0;
  const geo = mesh.geometry;
  for (const attr of Object.values(geo.attributes)) bytes += attr.array.byteLength;
  if (geo.index) bytes += geo.index.array.byteLength;
  mesh.userData.gpu = bytes;
  gpuBytes += bytes;
  gpuPeak = Math.max(gpuPeak, gpuBytes);
  return mesh;
}
function dropMeshes(list) {
  for (const mesh of list) {
    gpuBytes -= mesh.userData.gpu || 0;
    mesh.geometry.dispose();
    root.remove(mesh);
  }
  list.length = 0;
}
function gridMesh(originX, originZ, gridStep, cols, heights, material) {
  const rows = heights.length / cols;
  const pos = [], idx = [];
  const vert = new Int32Array(heights.length).fill(-1);
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const h = heights[r * cols + c];
    if (h === nodata) continue;
    vert[r * cols + c] = pos.length / 3;
    pos.push(originX + c * gridStep, h, originZ + r * gridStep);
  }
  for (let r = 0; r < rows - 1; r++) for (let c = 0; c < cols - 1; c++) {
    const a = vert[r * cols + c], b = vert[r * cols + c + 1], d = vert[(r + 1) * cols + c], e = vert[(r + 1) * cols + c + 1];
    if (a < 0 || b < 0 || d < 0 || e < 0) continue;
    idx.push(a, d, b, b, d, e);
  }
  if (!idx.length) return null;
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const mesh = track(new T.Mesh(geo, material));
  mesh.renderOrder = 0;
  return mesh;
}
function ribbon(lines, widthOf, yOf, material) {
  const pos = [], idx = [];
  for (const line of lines) {
    const pts = line.points;
    if (!pts || pts.length < 2) continue;
    const width = widthOf(line);
    const base = pos.length / 3;
    for (let i = 0; i < pts.length; i++) {
      const prev = pts[Math.max(0, i - 1)], next = pts[Math.min(pts.length - 1, i + 1)];
      let dx = next[0] - prev[0], dz = next[1] - prev[1];
      const len = Math.hypot(dx, dz) || 1;
      dx /= len; dz /= len;
      const x = pts[i][0], z = pts[i][1], y = yOf(line, i, pts);
      pos.push(x - dz * width * 0.5, y, z + dx * width * 0.5, x + dz * width * 0.5, y, z - dx * width * 0.5);
    }
    for (let i = 0; i < pts.length - 1; i++) {
      const a = base + i * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  if (!idx.length) return null;
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return track(new T.Mesh(geo, material));
}
function roadY(line, i, pts) {
  if (line.tunnel) return null;
  if (line.bridge) {
    const y0 = terrainAt(pts[0][0], pts[0][1]) + 2;
    const y1 = terrainAt(pts.at(-1)[0], pts.at(-1)[1]) + 2;
    return y0 + (y1 - y0) * (i / (pts.length - 1));
  }
  return terrainAt(pts[i][0], pts[i][1]) + 4;
}
const roadWidth = { motorway: 18, trunk: 14, primary: 12, secondary: 9, tertiary: 7, motorway_link: 7, trunk_link: 7, primary_link: 6, secondary_link: 6, tertiary_link: 6, unclassified: 5.5, residential: 4.2, living_street: 3.4, river: 26, stream: 7, canal: 12 };
function addRoads(lines, material, meshes) {
  const mesh = ribbon(lines.filter(line => !line.tunnel), line => Math.max(line.width || 0, roadWidth[line.kind] || 8), roadY, material);
  if (mesh) { mesh.renderOrder = 4; meshes.push(mesh); root.add(mesh); }
}
function addWater(records, meshes) {
  const lines = records.filter(r => r.points);
  const mesh = ribbon(lines, line => Math.max(line.width || 0, roadWidth[line.kind] || 16), (line, i, pts) => terrainAt(pts[i][0], pts[i][1]) + 6, materials.water);
  if (mesh) { mesh.renderOrder = 6; meshes.push(mesh); root.add(mesh); }
  const pos = [], idx = [];
  for (const body of records) {
    if (!body.rings?.[0] || body.rings[0].length < 3) continue;
    const outer = body.rings[0].map(p => new T.Vector2(p[0], p[1]));
    const holes = body.rings.slice(1).filter(r => r.length >= 3).map(r => r.map(p => new T.Vector2(p[0], p[1])));
    let tris = [];
    try { tris = T.ShapeUtils.triangulateShape(outer, holes); } catch { continue; }
    const flat = [outer, ...holes].flat();
    const base = pos.length / 3;
    for (const p of flat) pos.push(p.x, terrainAt(p.x, p.y) + 6, p.y);
    for (const tri of tris) idx.push(base + tri[0], base + tri[2], base + tri[1]);
  }
  if (!idx.length) return;
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const water = track(new T.Mesh(geo, materials.water));
  water.renderOrder = 6;
  meshes.push(water); root.add(water);
}
function addBuildings(records, mode, meshes) {
  const pos = [], col = [], idx = [];
  const push = (x, y, z, color) => { pos.push(x, y, z); if (color) col.push(color.r, color.g, color.b); };
  for (const [n, b] of records.entries()) {
    const ring = b.rings?.[0];
    if (!ring || ring.length < 3) continue;
    const [rx, rz] = b.at;
    const ground = terrainAt(rx, rz);
    const top = ground + b.height;
    let bottom = ground + (b.base || 0);
    for (const p of ring) bottom = Math.min(bottom, terrainAt(p[0], p[1]) - 0.45);
    if (!(top > bottom)) continue;
    const paint = mode === 'near' ? colorFor(b.kind, n) : null;
    const roof = paint ? paint.clone().multiplyScalar(0.72) : null;
    if (mode === 'far') {
      let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
      for (const p of ring) { x0 = Math.min(x0, p[0]); z0 = Math.min(z0, p[1]); x1 = Math.max(x1, p[0]); z1 = Math.max(z1, p[1]); }
      const box = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
      const base = pos.length / 3;
      for (const p of box) push(p[0], bottom, p[1]);
      for (const p of box) push(p[0], top, p[1]);
      idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
      for (let i = 0; i < 4; i++) {
        const a = base + i, c = base + (i + 1) % 4;
        idx.push(a, c, c + 4, a, c + 4, a + 4);
      }
      continue;
    }
    const base = pos.length / 3;
    for (const p of ring) push(p[0], bottom, p[1], paint);
    for (const p of ring) push(p[0], top, p[1], paint);
    for (let i = 0; i < ring.length; i++) {
      const j = (i + 1) % ring.length;
      idx.push(base + i, base + j, base + j + ring.length, base + i, base + j + ring.length, base + i + ring.length);
    }
    const outer = ring.map(p => new T.Vector2(p[0], p[1]));
    const holes = (b.rings || []).slice(1).filter(r => r.length >= 3).map(r => r.map(p => new T.Vector2(p[0], p[1])));
    let tris = [];
    try { tris = T.ShapeUtils.triangulateShape(outer, holes); } catch { tris = []; }
    const flat = [outer, ...holes].flat();
    const roofBase = pos.length / 3;
    for (const p of flat) push(p.x, top, p.y, roof);
    for (const tri of tris) idx.push(roofBase + tri[0], roofBase + tri[1], roofBase + tri[2]);
  }
  if (!idx.length) return;
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  if (col.length) geo.setAttribute('color', new T.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const mesh = track(new T.Mesh(geo, materials[mode]));
  mesh.renderOrder = 8;
  meshes.push(mesh); root.add(mesh);
}

function showOverview() {
  const bytes = inflate('fx-overview-terrain');
  const heights = readI16(bytes);
  overview = { bounds: index.overview.bounds, step: index.overview.step, cols: index.overview.cols, heights };
  const mesh = gridMesh(overview.bounds[0], overview.bounds[1], overview.step, overview.cols, heights, materials.ground);
  if (mesh) root.add(mesh);
  const roads = jsonPayload('fx-overview-roads');
  const water = jsonPayload('fx-overview-water');
  addRoads(roads, materials.road, []);
  addWater(water, []);
}
function decodeTile(tile) {
  const id = tile.meta.id;
  const before = decodedBytes;
  tile.decoded = {
    buildings: jsonPayload('fx-' + id + '-buildings'),
    roads: jsonPayload('fx-' + id + '-roads'),
    lanes: jsonPayload('fx-' + id + '-lanes'),
    water: jsonPayload('fx-' + id + '-water'),
    heights: readI16(inflate('fx-' + id + '-terrain')),
  };
  tile.decoded.bytes = decodedBytes - before;
}
function present(tile, band) {
  dropMeshes(tile.meshes);
  tile.band = band;
  if (band !== 'far') {
    const mesh = gridMesh(tile.meta.bounds[0], tile.meta.bounds[1], step, samples, tile.decoded.heights, materials.ground);
    if (mesh) { tile.meshes.push(mesh); root.add(mesh); }
  }
  addRoads(tile.decoded.roads, materials.road, tile.meshes);
  if (band === 'near') addRoads(tile.decoded.lanes, materials.lane, tile.meshes);
  addWater(tile.decoded.water, tile.meshes);
  addBuildings(tile.decoded.buildings, band === 'far' ? 'far' : band, tile.meshes);
}
function aabbDistance(point, tile) {
  const [x0, z0, x1, z1] = tile.meta.bounds;
  const y0 = tile.meta.elevation[0], y1 = tile.meta.elevation[1];
  const dx = Math.max(x0 - point.x, 0, point.x - x1);
  const dy = Math.max(y0 - point.y, 0, point.y - y1);
  const dz = Math.max(z0 - point.z, 0, point.z - z1);
  return Math.hypot(dx, dy, dz);
}
function bandFor(previous, distance) {
  const nearOut = NEAR_M * (1 + HYS), nearIn = NEAR_M * (1 - HYS);
  const farOut = FAR_M * (1 + HYS), farIn = FAR_M * (1 - HYS);
  if (!previous) return distance < NEAR_M ? 'near' : distance < FAR_M ? 'mid' : 'far';
  if (previous === 'near') return distance > farOut ? 'far' : distance > nearOut ? 'mid' : 'near';
  if (previous === 'mid') return distance < nearIn ? 'near' : distance > farOut ? 'far' : 'mid';
  return distance < nearIn ? 'near' : distance < farIn ? 'mid' : 'far';
}
function release(tile) {
  if (!tile.decoded && !tile.meshes.length) return;
  released++;
  dropMeshes(tile.meshes);
  if (tile.decoded?.bytes) decodedBytes -= tile.decoded.bytes;
  tile.decoded = null;
  tile.band = '';
  seen.delete(tile.meta.id);
}
const frustum = new T.Frustum();
const frustumMatrix = new T.Matrix4();
const sphere = new T.Sphere();
function tileVisible(tile) {
  const [x0, z0, x1, z1] = tile.meta.contentBounds || tile.meta.bounds;
  sphere.center.set((x0 + x1) * 0.5, (tile.meta.elevation[0] + tile.meta.elevation[1]) * 0.5, (z0 + z1) * 0.5);
  sphere.radius = 0.5 * Math.hypot(x1 - x0, z1 - z0) + 80;
  return frustum.intersectsSphere(sphere);
}

const center = new T.Vector3(index.overview.center[0], index.terrain.fallback + 20, index.overview.center[1]);
controls.target.copy(center);
const tour = [
  [0, 850, 0.42, 0],
  [2.4, 850, 0.42, 0],
  [5.2, 12000, 0.95, 0],
  [7.2, 12000, 0.95, 0],
  [9.4, 1600, 0.55, 0],
  [11.2, 700, 0.35, 1],
  [13.2, 850, 0.42, 0],
];
let touring = true;
function cameraAt(now) {
  const t = Math.min(tour.at(-1)[0], (now - started) / 1000);
  let a = tour[0], b = tour.at(-1);
  for (let i = 0; i < tour.length - 1; i++) if (t >= tour[i][0] && t <= tour[i + 1][0]) { a = tour[i]; b = tour[i + 1]; }
  const u = a === b ? 1 : (t - a[0]) / (b[0] - a[0]);
  const dist = a[1] + (b[1] - a[1]) * u, pitch = a[2] + (b[2] - a[2]) * u, away = a[3] + (b[3] - a[3]) * u;
  const flat = Math.cos(pitch) * dist;
  camera.position.set(center.x + flat * 0.35, center.y + Math.sin(pitch) * dist, center.z + flat * 0.92);
  const look = away ? new T.Vector3(center.x + 6000, center.y, center.z) : center;
  camera.lookAt(look);
  camera.updateMatrixWorld();
  if (t >= tour.at(-1)[0]) touring = false;
}
controls.enabled = false;

function pump() {
  if (!queue.length) return;
  const id = queue.shift();
  try {
    if (id === 'overview') showOverview();
    else {
      const tile = tiles.get(id);
      decodeTile(tile);
      seen.add('tile:' + id);
    }
    if (!firstInteractive && overview && [...tiles.values()].some(tile => tile.decoded)) firstInteractive = performance.now() - started;
  } catch (error) {
    failed.add(id);
    seen.delete(id);
    if (id !== 'overview') tiles.get(id).error = error.message;
    setStatus(error.message);
    retryEl.hidden = false;
  }
}
retryEl.onclick = () => {
  retryEl.hidden = true;
  for (const id of failed) { failed.delete(id); enqueue(id); }
  setStatus('正在重试…');
};

function resize() {
  const w = view.clientWidth, h = Math.max(1, view.clientHeight);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h, false);
}
addEventListener('resize', resize);
resize();
enqueue('overview');
for (const id of tiles.keys()) enqueue(id);

function frame(now) {
  requestAnimationFrame(frame);
  const t0 = performance.now();
  if (touring) cameraAt(now);
  else { controls.enabled = true; controls.update(); }
  pump();
  frustum.setFromProjectionMatrix(frustumMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  let near = 0, mid = 0, far = 0;
  for (const tile of tiles.values()) {
    if (!tile.decoded) { if (tileVisible(tile)) enqueue(tile.meta.id); continue; }
    const distance = aabbDistance(camera.position, tile);
    const visible = tileVisible(tile);
    if (!visible) { release(tile); continue; }
    const band = bandFor(tile.band, distance);
    if (band !== tile.band) present(tile, band);
    if (band === 'near') near++; else if (band === 'mid') mid++; else far++;
  }
  renderer.render(scene, camera);
  const labelDistance = camera.position.distanceTo(center);
  const minRank = labelDistance > 8000 ? 3 : labelDistance > 2800 ? 2 : 0;
  const viewW = view.clientWidth, viewH = view.clientHeight;
  for (const place of labelNodes) {
    place.anchor.set(place.x, terrainAt(place.x, place.z) + 8, place.z);
    place.anchor.project(camera);
    const visible = place.rank >= minRank && place.anchor.z > -1 && place.anchor.z < 1;
    place.el.hidden = !visible;
    if (visible) place.el.style.transform = 'translate(' + ((place.anchor.x * 0.5 + 0.5) * viewW).toFixed(1) + 'px,' + ((0.5 - place.anchor.y * 0.5) * viewH).toFixed(1) + 'px) translate(-50%,-120%)';
  }
  const dt = performance.now() - t0;
  if (lastFrame) gaps.push(now - lastFrame);
  lastFrame = now;
  if ((now - started) / 1000 <= tour.at(-1)[0]) frames.push(dt);
  const p95of = list => { const sorted = list.slice().sort((a, b) => a - b); return sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] : 0; };
  const p95 = p95of(gaps.length ? gaps : frames);
  metric('瓦片', `${near} 近景 / ${mid} 中景 / ${far} 远景`);
  metric('首屏', firstInteractive ? (firstInteractive / 1000).toFixed(2) + ' 秒' : '…');
  metric('帧耗时 p95', p95.toFixed(1) + ' ms');
  metric('解码缓存峰值', (decodedPeak / 1048576).toFixed(2) + ' MiB');
  metric('几何峰值', (gpuPeak / 1048576).toFixed(2) + ' MiB');
  if (!failed.size && overview) setStatus(touring ? '正在飞越样例…' : '可以拖动查看。近景带村路和分色立面，拉远后只留体块。');
  window.__fxPilot = { firstInteractive, p95, workP95: p95of(frames), decodedPeak, gpuPeak, gpuNow: gpuBytes, near, mid, far, released, touring, failed: [...failed], tiles: index.tiles.map(t => t.id) };
}
requestAnimationFrame(frame);
