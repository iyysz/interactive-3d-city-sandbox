// 全县按相机到瓦片的距离分档。近景立面、中景墙屋顶、远景体块，离开视锥的按最近使用淘汰。
import * as T from 'three';
import { horizonBuildingMaterial, makeBuildings, makeHorizonBuildings } from '../hangzhou/urban-blocks.js';
import { prepareLines } from './town.js';

const NEAR_M = 2000;
const FAR_M = 8000;
const HYS = 0.1;
const DECODED_BUDGET = 96 * 1048576;
const GPU_BUDGET = 128 * 1048576;
export function bandFor(previous, distance) {
  const nearIn = NEAR_M * (1 - HYS);
  const nearOut = 6400;
  const farOut = FAR_M * (1 + HYS), farIn = FAR_M * (1 - HYS);
  if (!previous) return distance < NEAR_M ? 'near' : distance < FAR_M ? 'mid' : 'far';
  if (previous === 'near') return distance > farOut ? 'far' : distance > nearOut ? 'mid' : 'near';
  if (previous === 'mid') return distance < nearIn ? 'near' : distance > farOut ? 'far' : 'mid';
  return distance < nearIn ? 'near' : distance < farIn ? 'mid' : 'far';
}

function geometryBytes(root) {
  let bytes = 0;
  if (!root) return 0;
  root.traverse(obj => {
    const geo = obj.geometry;
    if (!geo) return;
    for (const attr of Object.values(geo.attributes)) if (attr?.array) bytes += attr.array.byteLength;
    if (geo.index?.array) bytes += geo.index.array.byteLength;
  });
  return bytes;
}

function ribbon(lines, widthOf, material, lift = 0) {
  const pos = [], idx = [], lane = [];
  for (const line of lines) {
    const pts = line.points;
    if (!pts || pts.length < 2) continue;
    const width = widthOf(line);
    const name = line.kind || '';
    const major = name === 'motorway' || name === 'motorway_link' ? 1 : name === 'trunk' || name === 'trunk_link' ? 0.82 : name === 'primary' || name === 'primary_link' ? 0.64 : name === 'secondary' || name === 'secondary_link' ? 0.48 : name === 'tertiary' || name === 'tertiary_link' ? 0.34 : /footway|path|pedestrian|cycleway|steps|track/.test(name) ? 0.08 : 0.2;
    const base = pos.length / 3;
    let along = 0;
    for (let i = 0; i < pts.length; i++) {
      const prev = pts[Math.max(0, i - 1)], next = pts[Math.min(pts.length - 1, i + 1)];
      let dx = next[0] - prev[0], dz = next[1] - prev[1];
      const len = Math.hypot(dx, dz) || 1;
      dx /= len; dz /= len;
      if (i > 0) along += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
      const y = (pts[i].length > 2 ? pts[i][2] : 0) + lift;
      pos.push(pts[i][0] - dz * width * 0.5, y, pts[i][1] + dx * width * 0.5, pts[i][0] + dz * width * 0.5, y, pts[i][1] - dx * width * 0.5);
      lane.push(-1, along, major, 1, along, major);
    }
    for (let i = 0; i < pts.length - 1; i++) {
      const a = base + i * 2;
      idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
  }
  if (!idx.length) return null;
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  geo.setAttribute('lane', new T.Float32BufferAttribute(lane, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const mesh = new T.Mesh(geo, material);
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  mesh.renderOrder = 4;
  return mesh;
}

function farMesh(records, terrainAt, material) {
  const pos = [], idx = [];
  for (const building of records) {
    const ring = building.rings?.[0];
    if (!ring || ring.length < 3) continue;
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (const p of ring) {
      x0 = Math.min(x0, p[0]); z0 = Math.min(z0, p[1]);
      x1 = Math.max(x1, p[0]); z1 = Math.max(z1, p[1]);
    }
    const ground = terrainAt((x0 + x1) / 2, (z0 + z1) / 2);
    const top = ground + Math.max(building.height || 8, 4);
    const box = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
    const base = pos.length / 3;
    for (const p of box) pos.push(p[0], ground, p[1]);
    for (const p of box) pos.push(p[0], top, p[1]);
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    idx.push(base + 4, base + 6, base + 5, base + 4, base + 7, base + 6);
    for (let i = 0; i < 4; i++) {
      const a = base + i, c = base + (i + 1) % 4;
      idx.push(a, c, c + 4, a, c + 4, a + 4);
    }
  }
  if (!idx.length) return null;
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const mesh = new T.Mesh(geo, material);
  mesh.renderOrder = 8;
  return mesh;
}

function midMesh(records, terrainAt, material) {
  const contextBuildings = [];
  for (const building of records) {
    if (!building.rings?.[0] || building.rings[0].length < 3) continue;
    contextBuildings.push({
      id: building.id,
      height: Math.max(building.height || 8, 4),
      rings: building.rings.map(ring => ring.flat()),
    });
  }
  if (!contextBuildings.length) return null;
  const mesh = makeHorizonBuildings({ contextBuildings }, terrainAt, { night: { value: 0 }, seconds: { value: 0 } }, material);
  mesh.geometry.computeVertexNormals();
  mesh.renderOrder = 8;
  return mesh;
}

const wallGroups = [
  ['#637f91', '#728e9a', '#657b7c', '#80a0a9', '#4e7989', '#78919d', '#637e94'],
  ['#c9b6a2', '#b69f95', '#c7c4b7', '#c5c5b0', '#a89e91', '#a6b6ac', '#c6aa98', '#9faeae'],
  ['#d0c9b8', '#c9ccbe', '#b9c6c4', '#d2c2ac', '#aebcbd'],
  ['#cac4ac', '#b4babb', '#b1c2c3', '#b4bab2', '#bbb5a7'],
  ['#bdc4b6', '#c6c9bd', '#d1baad', '#bfc6ba', '#b8c8c6'],
  ['#d3cec0', '#c9c9c2', '#d8cdaf', '#bbbfba', '#c3cacf'],
];
function wallKind(kind) {
  const k = String(kind || '');
  if (/office|commercial|retail|hotel/.test(k)) return 0;
  if (/industrial|warehouse|factory/.test(k)) return 3;
  if (/school|university|hospital|civic|public/.test(k)) return 4;
  if (/house|detached|semidetached|terrace|bungalow|yes|hut|cabin/.test(k)) return 5;
  return 1;
}
function nearWallMaterial() {
  return new T.ShaderMaterial({
    side: T.DoubleSide,
    vertexShader: 'attribute vec3 color;varying vec3 ink,w;void main(){ink=color;w=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: `varying vec3 ink,w;
      float hzBand(float x,float duty){float width=clamp(fwidth(x),.018,5.),a=x-.5*width,b=x+.5*width;
        return clamp(((floor(b)-floor(a))*duty+min(fract(b),duty)-min(fract(a),duty))/width,0.,1.);}
      void main(){
        float pane=hzBand((w.x+w.z)*.24,.72)*hzBand(w.y*.26+.12,.66);
        vec3 c=mix(ink,mix(ink*.32,vec3(.042,.099,.127),.53),pane*.55);
        gl_FragColor=vec4(c,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}
function nearWallMesh(THREE, records, terrainAt, material) {
  const pos = [], col = [], idx = [];
  const swatch = new Map();
  const rgb = hex => {
    if (!swatch.has(hex)) swatch.set(hex, new THREE.Color(hex));
    const color = swatch.get(hex);
    return [color.r, color.g, color.b];
  };
  for (const building of records) {
    const rings = (building.rings || []).filter(ring => ring.length >= 3);
    if (!rings.length) continue;
    let foundation = -Infinity;
    for (const point of rings[0]) foundation = Math.max(foundation, terrainAt(point[0], point[1]));
    if (!Number.isFinite(foundation)) continue;
    const height = Math.max(4, Number(building.height) || 8);
    const floor = foundation - 0.5, roof = foundation + height;
    let seed = 2166136261;
    for (const ch of String(building.id || '')) seed = Math.imul(seed ^ ch.charCodeAt(0), 16777619);
    seed >>>= 0;
    const group = wallGroups[wallKind(building.kind)];
    const color = rgb(group[seed % group.length]);
    rings.forEach((ring, hole) => {
      let area = 0;
      for (let i = 0; i < ring.length; i++) {
        const p = ring[i], q = ring[(i + 1) % ring.length];
        area += p[0] * q[1] - q[0] * p[1];
      }
      const winding = (area < 0 ? -1 : 1) * (hole ? -1 : 1);
      for (let i = 0; i < ring.length; i++) {
        const p = ring[i], q = ring[(i + 1) % ring.length];
        const dx = q[0] - p[0], dz = q[1] - p[1], len = Math.hypot(dx, dz);
        if (len < 0.08) continue;
        const orientation = Math.min(1, Math.max(0, 0.46 + winding * (-dz * 0.64 - dx * 0.43) / len));
        const tone = 0.48 + 0.44 * orientation;
        const base = pos.length / 3;
        pos.push(p[0], floor, p[1], q[0], floor, q[1], q[0], roof, q[1], p[0], roof, p[1]);
        for (let n = 0; n < 4; n++) col.push(color[0] * tone, color[1] * tone, color[2] * tone);
        idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
      }
    });
  }
  if (!idx.length) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.renderOrder = 8;
  return mesh;
}

export function createCountyLod({ index, scene, camera, terrainAt, jsonPayload, cache, laneMaterial, markMaterial, roadWidth, terrainGroup, baseMeshes, setStatus, metricsEl, retryEl, onRecover, host, treeGroup, waterBodies, roadLines }) {
  const group = host || new T.Group();
  if (!host) scene.add(group);
  const treesRoot = treeGroup || group;
  const buildingUniforms = { night: { value: 0 }, seconds: { value: 0 }, showSeconds: { value: 0 }, clay: { value: 0 }, blockVisibility: { value: 1 } };
  const midMaterial = horizonBuildingMaterial(buildingUniforms);
  const farMaterial = new T.MeshLambertMaterial({ color: '#b7b1a4', side: T.DoubleSide });
  const nearWallMat = nearWallMaterial();
  const tiles = new Map(index.tiles.map(meta => [meta.id, {
    meta, band: '', buildings: null, buildingBytes: 0, lanes: null, laneBytes: 0,
    mesh: null, blocks: null, empty: false, used: 0, swaps: 0, error: '',
  }]));
  const failed = new Set();
  const frustum = new T.Frustum();
  const frustumMatrix = new T.Matrix4();
  const sphere = new T.Sphere();
  const metricsNode = metricsEl || document.getElementById('metrics');
  const retryNode = retryEl || document.getElementById('retry');
  let generation = 0;
  let laneMesh = null;
  let markMesh = null;
  let laneKey = '';
  let streetLines = [];
  let streetEpoch = 0;
  let gpuCache = -1;
  let evicted = 0;
  let swaps = 0;
  let maxSwaps = 0;
  let awaitingRecover = false;
  const fixedGpu = (baseMeshes || []).reduce((sum, mesh) => sum + geometryBytes(mesh), 0);

  function gpuNow() {
    if (gpuCache < 0) {
      gpuCache = fixedGpu + geometryBytes(terrainGroup) + geometryBytes(group) + (treesRoot === group ? 0 : geometryBytes(treesRoot)) + geometryBytes(laneMesh) + geometryBytes(markMesh);
    }
    return gpuCache;
  }
  function touchGpu() { gpuCache = -1; }

  function aabbDistance(tile) {
    const [x0, z0, x1, z1] = tile.meta.bounds;
    const y0 = tile.meta.elevation[0], y1 = tile.meta.elevation[1];
    const dx = Math.max(x0 - camera.position.x, 0, camera.position.x - x1);
    const dy = Math.max(y0 - camera.position.y, 0, camera.position.y - y1);
    const dz = Math.max(z0 - camera.position.z, 0, camera.position.z - z1);
    return Math.hypot(dx, dy, dz);
  }
  function tileVisible(tile) {
    const [x0, z0, x1, z1] = tile.meta.contentBounds || tile.meta.bounds;
    sphere.center.set((x0 + x1) * 0.5, (tile.meta.elevation[0] + tile.meta.elevation[1]) * 0.5, (z0 + z1) * 0.5);
    sphere.radius = 0.5 * Math.hypot(x1 - x0, z1 - z0) + 80;
    return frustum.intersectsSphere(sphere);
  }
  function load(tile, kind) {
    const before = cache.bytes;
    try {
      const value = jsonPayload(tile.meta.layers[kind].id);
      return { value, bytes: cache.bytes - before };
    } catch (error) {
      cache.bytes = before;
      tile.error = error.message;
      failed.add(tile.meta.id);
      if (retryNode) retryNode.hidden = false;
      setStatus('有瓦片没读出来。地形和主路还在，可以重试。');
      return null;
    }
  }
  function dropVisual(tile) {
    if (tile.mesh) {
      tile.mesh.geometry.dispose();
      group.remove(tile.mesh);
      tile.mesh = null;
    }
    if (tile.blocks) {
      group.remove(tile.blocks.group);
      tile.blocks.dispose();
      tile.blocks = null;
      tile.blocksEye = null;
    }
    tile.empty = false;
    touchGpu();
  }
  function release(tile) {
    dropVisual(tile);
    if (tile.buildingBytes) cache.bytes -= tile.buildingBytes;
    if (tile.laneBytes) cache.bytes -= tile.laneBytes;
    tile.buildings = null;
    tile.buildingBytes = 0;
    tile.lanes = null;
    tile.laneBytes = 0;
    tile.band = '';
    evicted++;
  }
  function hangzhouRecords(records) {
    const out = [];
    for (const building of records) {
      const rings = [];
      for (const ring of building.rings || []) {
        if (!ring || ring.length < 3) continue;
        const flat = [];
        for (const point of ring) flat.push(point[0], point[1]);
        if (flat.length >= 6) rings.push(flat);
      }
      if (rings.length) out.push({ id: building.id, kind: building.kind || 'yes', name: building.name || '', height: building.height, base: building.base || 0, rings });
    }
    return out;
  }
  function present(tile, band) {
    if (!tile.buildings) {
      const loaded = load(tile, 'buildings');
      if (!loaded) return false;
      tile.buildings = loaded.value;
      tile.buildingBytes = loaded.bytes;
    }
    let nextMesh = null;
    let nextBlocks = null;
    try {
      if (tile.buildings.length && band === 'near') {
        try {
          const built = makeBuildings(hangzhouRecords(tile.buildings), terrainAt, [], buildingUniforms);
          built.settle(camera.position, camera);
          built.group = built.mesh;
          nextBlocks = built;
          group.add(built.mesh);
        } catch {
          nextMesh = nearWallMesh(T, tile.buildings, terrainAt, nearWallMat);
          if (nextMesh) group.add(nextMesh);
        }
      } else if (tile.buildings.length) {
        try { nextMesh = midMesh(tile.buildings, terrainAt, midMaterial); }
        catch { nextMesh = farMesh(tile.buildings, terrainAt, farMaterial); }
        if (nextMesh) group.add(nextMesh);
      }
    } catch (error) {
      tile.error = error.message;
      failed.add(tile.meta.id);
      if (retryNode) retryNode.hidden = false;
      if (nextBlocks) { group.remove(nextBlocks.group); nextBlocks.dispose(); }
      if (nextMesh) { group.remove(nextMesh); nextMesh.geometry.dispose(); }
      return false;
    }
    dropVisual(tile);
    tile.mesh = nextMesh;
    tile.blocks = nextBlocks;
    if (nextBlocks) {
      if (!tile.blocksEye) tile.blocksEye = new T.Vector3();
      tile.blocksEye.copy(camera.position);
    }
    tile.empty = !nextMesh && !nextBlocks;
    tile.band = band;
    tile.swaps += 1;
    swaps += 1;
    maxSwaps = Math.max(maxSwaps, tile.swaps);
    touchGpu();
    return true;
  }
  function evictOne(protect) {
    let oldest = null;
    for (const tile of tiles.values()) {
      if (protect.has(tile)) continue;
      if (!tile.buildings && !tile.mesh && !tile.blocks) continue;
      if (!oldest || tile.used < oldest.used) oldest = tile;
    }
    if (!oldest) return false;
    release(oldest);
    return true;
  }
  function syncLanes() {
    const near = [];
    for (const tile of tiles.values()) if (tile.band === 'near') near.push(tile);
    const key = near.map(tile => tile.meta.id).sort().join('|');
    if (key === laneKey) return;
    const lines = [];
    for (const tile of near) {
      if (!tile.lanes) {
        const loaded = load(tile, 'lanes');
        if (!loaded) continue;
        tile.lanes = loaded.value;
        tile.laneBytes = loaded.bytes;
      }
      lines.push(...tile.lanes);
    }
    const prepared = prepareLines(lines, terrainAt, 'road');
    const next = ribbon(prepared, line => Math.max(line.width || 0, roadWidth[line.kind] || 4), laneMaterial);
    const marked = prepared.filter(line => /motorway|trunk/.test(line.kind || ''));
    const marks = markMaterial && marked.length ? ribbon(marked, () => 0.45, markMaterial, 0.2) : null;
    if (next) scene.add(next);
    if (marks) scene.add(marks);
    if (laneMesh) {
      scene.remove(laneMesh);
      laneMesh.geometry.dispose();
    }
    if (markMesh) {
      scene.remove(markMesh);
      markMesh.geometry.dispose();
    }
    laneMesh = next;
    markMesh = marks;
    laneKey = key;
    streetLines = lines;
    streetEpoch += 1;
    touchGpu();
  }
  function pump(budgetMs) {
    const started = performance.now();
    const gen = generation;
    camera.updateMatrixWorld();
    frustum.setFromProjectionMatrix(frustumMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const wanted = [];
    for (const tile of tiles.values()) {
      tile.distance = aabbDistance(tile);
      if (tile.distance < NEAR_M * (1 + HYS) || tileVisible(tile)) wanted.push(tile);
    }
    wanted.sort((a, b) => a.distance - b.distance);
    const protect = new Set(wanted);
    let more = false;
    for (const tile of wanted) {
      if (generation !== gen) return false;
      if (failed.has(tile.meta.id)) continue;
      const band = bandFor(tile.band, tile.distance);
      tile.used = performance.now();
      const shown = tile.band === band && (tile.blocks || tile.mesh || tile.empty);
      if (shown) continue;
      if (band === 'far' && gpuNow() > GPU_BUDGET) continue;
      if (performance.now() - started > budgetMs) { more = true; break; }
      present(tile, band);
    }
    let guard = 0;
    while (guard++ < 8 && (cache.bytes > DECODED_BUDGET || gpuNow() > GPU_BUDGET)) {
      if (!evictOne(protect)) break;
    }
    return more;
  }
  function counts() {
    let near = 0, mid = 0, far = 0, pending = 0;
    for (const tile of tiles.values()) {
      if (tile.band === 'near') near++;
      else if (tile.band === 'mid') mid++;
      else if (tile.band === 'far') far++;
      if (!failed.has(tile.meta.id) && tile.distance != null && (tile.distance < NEAR_M * (1 + HYS) || tileVisible(tile))) {
        const band = bandFor(tile.band, tile.distance);
        if (!(tile.band === band && (tile.blocks || tile.mesh || tile.empty))) pending++;
      }
    }
    return { near, mid, far, pending };
  }
  function publish() {
    const gpu = gpuNow();
    cache.peak = Math.max(cache.peak, cache.bytes);
    const stats = counts();
    const decodedMiB = cache.bytes / 1048576;
    const gpuMiB = gpu / 1048576;
    const text = `近景 ${stats.near} · 中景 ${stats.mid} · 远景 ${stats.far}${stats.pending ? ' · 待加载 ' + stats.pending : ''} · 解码 ${decodedMiB.toFixed(1)}/96 MiB · 几何 ${gpuMiB.toFixed(1)}/128 MiB`;
    if (metricsNode && metricsNode.textContent !== text) metricsNode.textContent = text;
    const roads = (baseMeshes || []).filter(Boolean).every(mesh => mesh.parent);
    window.__fxLod = {
      ...stats, decoded: cache.bytes, decodedPeak: cache.peak, gpu, gpuPeak: Math.max(window.__fxLod?.gpuPeak || 0, gpu),
      evicted, swaps, maxSwaps, failed: [...failed], roads, terrain: terrainGroup ? terrainGroup.children.length : 0,
      generation, bandFor,
    };
  }
  function update() {
    buildingUniforms.seconds.value = performance.now() * 0.001;
    buildingUniforms.showSeconds.value = buildingUniforms.seconds.value;
    touchGpu();
    pump(8);
    syncLanes();
    publish();
    if (awaitingRecover && failed.size === 0 && counts().pending === 0) {
      awaitingRecover = false;
      if (onRecover) onRecover();
    }
  }
  function settle() {
    const gen = generation;
    const started = performance.now();
    let rounds = 0;
    while (rounds++ < 30 && performance.now() - started < 600 && generation === gen) {
      touchGpu();
      if (!pump(16)) break;
    }
    syncLanes();
    for (const tile of tiles.values()) if (tile.blocks) {
      tile.blocks.settle(camera.position, camera);
      if (!tile.blocksEye) tile.blocksEye = new T.Vector3();
      tile.blocksEye.copy(camera.position);
    }
    publish();
  }
  function stop() { generation += 1; }
  function dispose() {
    stop();
    for (const tile of tiles.values()) release(tile);
    if (laneMesh) { scene.remove(laneMesh); laneMesh.geometry.dispose(); laneMesh = null; }
    if (markMesh) { scene.remove(markMesh); markMesh.geometry.dispose(); markMesh = null; }
    scene.remove(group);
    midMaterial.dispose();
    farMaterial.dispose();
    nearWallMat.dispose();
  }
  if (retryNode) retryNode.onclick = () => {
    failed.clear();
    retryNode.hidden = true;
    for (const tile of tiles.values()) tile.error = '';
    awaitingRecover = true;
    setStatus('正在重试未读完的瓦片。');
  };
  return { group, update, settle, stop, dispose, streetLines: () => streetLines, streetEpoch: () => streetEpoch };
}
