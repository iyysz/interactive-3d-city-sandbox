const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const parseOSM = require('osm-pbf-parser');
const esbuild = require('esbuild');
const g = require('./feixian/geometry.cjs');

const root = path.resolve(__dirname, '..');
const osmPath = path.join(root, 'PBF', 'shandong-260625.osm.pbf');
const demPath = path.join(root, 'cache', 'copernicus-glo30-N35-E117.tif');
const outDir = path.join(root, 'data', 'feixian', 'pilot');
const box = { west: 117.90, south: 35.20, east: 117.995, north: 35.34 };
const MAJOR = new Set(['motorway','trunk','primary','secondary','tertiary','motorway_link','trunk_link','primary_link','secondary_link','tertiary_link']);
const MINOR = new Set(['unclassified','residential','living_street']);
const ESTIMATE = { house:6, detached:7, semidetached_house:7, terrace:8, bungalow:4, apartments:21, residential:15, dormitory:18, commercial:12, retail:9, office:24, hotel:18, industrial:9, warehouse:8, factory:10, school:12, hospital:16, university:15, civic:14, public:14, garage:3, shed:3, roof:3, ruins:4, yes:9 };

function parseMeters(value) {
  if (value == null || value === '') return null;
  const text = String(value).trim().toLowerCase().replace(/,/g, '.');
  const match = text.match(/^(-?\d+(?:\.\d+)?)\s*(m|meter|meters|metre|metres|ft|feet|')?$/);
  if (!match) return null;
  let n = Number(match[1]);
  if (match[2] && match[2] !== 'm' && !match[2].startsWith('met')) n *= 0.3048;
  if (!Number.isFinite(n) || n <= 0 || n > 400) return null;
  return n;
}
function bump(map, key) { map[key] = (map[key] || 0) + 1; }
function buildingHeight(tags, dropped) {
  const kind = tags.building || 'yes';
  const base = parseMeters(tags.min_height) || 0;
  const explicit = parseMeters(tags.height);
  if (explicit != null && explicit > base) return { kind, base, height: explicit, heightSource: 'OSM height' };
  if (tags.height) bump(dropped, 'invalid OSM height');
  const levels = Number(tags['building:levels']);
  if (Number.isFinite(levels) && levels >= 1 && levels * 3 > base) return { kind, base, height: levels * 3, heightSource: 'OSM levels' };
  const estimate = ESTIMATE[kind] || ESTIMATE.yes;
  if (estimate > base) return { kind, base, height: estimate, heightSource: 'typology estimate' };
  bump(dropped, 'height below base');
  return null;
}
function isBuilding(tags) { return tags.building && tags.building !== 'no'; }
function isRoad(tags) { return MAJOR.has(tags.highway) || MINOR.has(tags.highway); }
function isWater(tags) {
  return tags.natural === 'water' || tags.landuse === 'reservoir' || tags.waterway === 'riverbank' || tags.water === 'river' || tags.water === 'reservoir' || tags.water === 'canal';
}
function isWaterLine(tags) { return tags.waterway === 'river' || tags.waterway === 'stream' || tags.waterway === 'canal'; }
function worldBox(bounds) {
  const a = g.project(bounds.west, bounds.north), b = g.project(bounds.east, bounds.south);
  return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])];
}
function inside(p, bounds) { return p[0] >= bounds[0] && p[0] <= bounds[2] && p[1] >= bounds[1] && p[1] <= bounds[3]; }
function roundRing(ring) { return ring.map(p => [g.r1(p[0]), g.r1(p[1])]); }
function roundLine(line) { return line.map(p => [g.r1(p[0]), g.r1(p[1])]); }

const PLACE_RANK = { city:4, town:3, village:2, suburb:2, town_center:2, hamlet:1, neighbourhood:1, quarter:1, locality:1, isolated_dwelling:0 };
function placeOf(id, tags, x, z) {
  const name = tags && tags.name;
  if (!name) return null;
  if (tags.place && PLACE_RANK[tags.place] != null) return { id, name, kind: tags.place, rank: PLACE_RANK[tags.place], x: g.r1(x), z: g.r1(z) };
  if (tags.waterway === 'river' || tags.waterway === 'canal' || tags.natural === 'water' || tags.landuse === 'reservoir') return { id, name, kind: tags.waterway || tags.natural || 'water', rank: 2, x: g.r1(x), z: g.r1(z) };
  return null;
}
function readOsm(file, bounds) {
  const pad = 0.012;
  const nodesBox = { west: bounds.west - pad, south: bounds.south - pad, east: bounds.east + pad, north: bounds.north + pad };
  const area = worldBox(bounds);
  const nodes = new Map();
  const ways = new Map();
  const relations = [];
  const places = [];
  const stats = { nodes: 0, keptNodes: 0, ways: 0, relations: 0 };
  return new Promise((resolve, reject) => {
    const osm = parseOSM();
    osm.on('data', items => {
      for (const item of items) {
        if (item.type === 'node') {
          stats.nodes++;
          if (item.lon >= nodesBox.west && item.lon <= nodesBox.east && item.lat >= nodesBox.south && item.lat <= nodesBox.north) {
            const point = g.project(item.lon, item.lat);
            nodes.set(item.id, point);
            stats.keptNodes++;
            const place = placeOf('n' + item.id, item.tags, point[0], point[1]);
            if (place && inside(point, area)) places.push(place);
          }
          if (stats.nodes % 2000000 === 0) console.log('nodes', stats.nodes, 'kept', stats.keptNodes);
        } else if (item.type === 'way') {
          stats.ways++;
          const points = [];
          let hit = 0;
          for (const id of item.refs) {
            const p = nodes.get(id);
            if (p) { points.push(p); hit++; }
            else points.push(null);
          }
          if (hit >= 2) {
            const tags = item.tags || {};
            ways.set(item.id, { tags, points });
            let sx = 0, sz = 0, count = 0;
            for (const point of points) if (point) { sx += point[0]; sz += point[1]; count++; }
            const place = count ? placeOf('w' + item.id, tags, sx / count, sz / count) : null;
            if (place && inside([place.x, place.z], area)) places.push(place);
          }
        } else if (item.type === 'relation') {
          stats.relations++;
          const tags = item.tags || {};
          const members = item.members || [];
          if (tags.type === 'multipolygon' && (isBuilding(tags) || isWater(tags)) && members.some(member => member.type === 'way' && ways.has(member.id))) relations.push({ id: item.id, tags, members });
        }
      }
    });
    osm.on('end', () => resolve({ nodes, ways, relations, places, stats }));
    osm.on('error', reject);
    fs.createReadStream(file).pipe(osm);
  });
}

function stitch(parts) {
  const pool = parts.filter(p => p.length >= 2).map(p => p.map(q => [q[0], q[1]]));
  const rings = [];
  while (pool.length) {
    let cur = pool.pop();
    let grew = true;
    while (grew) {
      grew = false;
      for (let i = 0; i < pool.length; i++) {
        const other = pool[i];
        if (g.same(cur.at(-1), other[0])) cur = cur.concat(other.slice(1));
        else if (g.same(cur.at(-1), other.at(-1))) { other.reverse(); cur = cur.concat(other.slice(1)); }
        else if (g.same(cur[0], other.at(-1))) cur = other.concat(cur.slice(1));
        else if (g.same(cur[0], other[0])) { other.reverse(); cur = other.concat(cur.slice(1)); }
        else continue;
        pool.splice(i, 1);
        grew = true;
        break;
      }
    }
    if (g.same(cur[0], cur.at(-1)) && cur.length >= 4) rings.push(cur.slice(0, -1));
  }
  return rings;
}

function emptyTile(tx, tz) {
  return { key: g.tileKey(tx, tz), tx, tz, bounds: g.tileBox(tx, tz), buildings: [], roads: [], lanes: [], water: [], content: g.tileBox(tx, tz) };
}
function tileRange(points) {
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (const p of points) { minX = Math.min(minX, p[0]); minZ = Math.min(minZ, p[1]); maxX = Math.max(maxX, p[0]); maxZ = Math.max(maxZ, p[1]); }
  const [tx0, tz0] = g.tileCoord(minX, minZ);
  const [tx1, tz1] = g.tileCoord(maxX, maxZ);
  const out = [];
  for (let tx = tx0; tx <= tx1; tx++) for (let tz = tz0; tz <= tz1; tz++) out.push([tx, tz]);
  return out;
}
function expand(tile, points) {
  for (const p of points) {
    tile.content[0] = Math.min(tile.content[0], p[0]);
    tile.content[1] = Math.min(tile.content[1], p[1]);
    tile.content[2] = Math.max(tile.content[2], p[0]);
    tile.content[3] = Math.max(tile.content[3], p[1]);
  }
}

function pack(osm, bounds) {
  const area = worldBox(bounds);
  const tiles = new Map();
  const dropped = {};
  const heightSource = {};
  const roadKinds = {};
  const consumed = new Set();
  const ensure = (tx, tz) => {
    const key = g.tileKey(tx, tz);
    if (!tiles.has(key)) tiles.set(key, emptyTile(tx, tz));
    return tiles.get(key);
  };
  function addBuilding(id, rings, spec, at) {
    const [tx, tz] = g.tileCoord(at[0], at[1]);
    const tile = ensure(tx, tz);
    tile.buildings.push({ id, kind: spec.kind, height: g.r1(spec.height), base: g.r1(spec.base), heightSource: spec.heightSource, at: [g.r1(at[0]), g.r1(at[1])], rings: rings.map(roundRing) });
    for (const ring of rings) expand(tile, ring);
  }
  function addPolygon(id, rings, put) {
    const outer = rings[0];
    if (!outer || g.ringArea(outer) < 4) { bump(dropped, 'tiny polygon'); return; }
    for (const [tx, tz] of tileRange(outer)) {
      const clipped = g.clipRing(outer, g.tileBox(tx, tz));
      if (!clipped || g.ringArea(clipped) < 4) continue;
      const holes = [];
      for (const hole of rings.slice(1)) {
        const next = g.clipRing(hole, g.tileBox(tx, tz));
        if (next && g.ringArea(next) >= 1) holes.push(roundRing(next));
      }
      const tile = ensure(tx, tz);
      const record = put(clipped, holes, tile);
      expand(tile, clipped);
      if (record) tile[record.layer].push(record.item);
    }
  }
  function addLine(id, kind, tags, points, layer) {
    const width = parseMeters(tags.width);
    let part = 0;
    for (const piece of g.clipPolyline(points, area)) {
      for (const [tx, tz] of tileRange(piece)) {
        for (const local of g.clipPolyline(piece, g.tileBox(tx, tz))) {
          const tile = ensure(tx, tz);
          tile[layer].push({ id, part: part++, kind, name: tags.name || undefined, bridge: tags.bridge === 'yes' || tags.bridge === 'viaduct', tunnel: tags.tunnel === 'yes', layer: Number(tags.layer) || 0, width: width || undefined, points: roundLine(local) });
          expand(tile, local);
          bump(roadKinds, kind);
        }
      }
    }
  }
  for (const rel of osm.relations) {
    const groups = { outer: [], inner: [] };
    const memberIds = [];
    for (const member of rel.members) {
      if (member.type !== 'way') continue;
      memberIds.push(member.id);
      const way = osm.ways.get(member.id);
      if (!way) continue;
      const role = member.role === 'inner' ? 'inner' : 'outer';
      groups[role].push(...g.segmentsOf(way.points));
    }
    const outer = stitch(groups.outer);
    const inner = stitch(groups.inner);
    if (!outer.length) { bump(dropped, 'incomplete relation'); continue; }
    if (isBuilding(rel.tags)) {
      const spec = buildingHeight(rel.tags, dropped);
      if (!spec) continue;
      let placed = 0;
      outer.forEach((ring, index) => {
        const at = g.representative(ring);
        if (!inside(at, area)) return;
        placed++;
        addBuilding('r' + rel.id + (outer.length > 1 ? ':' + index : ''), [ring, ...inner], spec, at);
      });
      if (!placed) { bump(dropped, 'building outside sample'); continue; }
      for (const id of memberIds) consumed.add(id);
      bump(heightSource, spec.heightSource);
    } else if (isWater(rel.tags)) {
      for (const id of memberIds) consumed.add(id);
      outer.forEach((ring, index) => addPolygon('r' + rel.id + (outer.length > 1 ? ':' + index : ''), [ring, ...inner], (clipped, holes) => ({ layer: 'water', item: { id: 'r' + rel.id, kind: rel.tags.water || rel.tags.natural || 'water', rings: [roundRing(clipped), ...holes] } })));
    }
  }
  for (const [id, way] of osm.ways) {
    if (consumed.has(id)) continue;
    const tags = way.tags || {};
    if (isBuilding(tags)) {
      const ring = g.cleanRing(way.points);
      if (!ring) { bump(dropped, 'open building'); continue; }
      const spec = buildingHeight(tags, dropped);
      if (!spec) continue;
      const at = g.representative(ring);
      if (!inside(at, area)) continue;
      bump(heightSource, spec.heightSource);
      addBuilding('w' + id, [ring], spec, at);
    } else if (isWater(tags)) {
      const ring = g.cleanRing(way.points);
      if (ring) addPolygon('w' + id, [ring], (clipped, holes) => ({ layer: 'water', item: { id: 'w' + id, kind: tags.water || tags.natural || 'water', rings: [roundRing(clipped), ...holes] } }));
    } else if (isWaterLine(tags)) {
      const parts = g.segmentsOf(way.points);
      for (const part of parts) addLine('w' + id, tags.waterway, tags, part, 'water');
    } else if (MAJOR.has(tags.highway)) {
      for (const part of g.segmentsOf(way.points)) addLine('w' + id, tags.highway, tags, part, 'roads');
    } else if (MINOR.has(tags.highway)) {
      for (const part of g.segmentsOf(way.points)) addLine('w' + id, tags.highway, tags, part, 'lanes');
    }
  }
  return { tiles, dropped, heightSource, roadKinds };
}

async function openDem(file, bounds) {
  const { fromFile } = require('geotiff');
  const tiff = await fromFile(file);
  const image = await tiff.getImage();
  const [minX, minY, maxX, maxY] = image.getBoundingBox();
  const width = image.getWidth(), height = image.getHeight();
  const resX = (maxX - minX) / width, resY = (maxY - minY) / height;
  const nodata = Number(image.getGDALNoData());
  const col0 = Math.max(0, Math.floor((bounds.west - minX) / resX) - 2);
  const col1 = Math.min(width, Math.ceil((bounds.east - minX) / resX) + 2);
  const row0 = Math.max(0, Math.floor((maxY - bounds.north) / resY) - 2);
  const row1 = Math.min(height, Math.ceil((maxY - bounds.south) / resY) + 2);
  const rasters = await image.readRasters({ window: [col0, row0, col1, row1] });
  const grid = rasters[0];
  const cols = col1 - col0, rows = row1 - row0;
  const missing = value => value == null || value === nodata || Number.isNaN(value);
  function sample(lon, lat) {
    const c = (lon - minX) / resX - col0;
    const r = (maxY - lat) / resY - row0;
    if (c < 0 || r < 0 || c > cols - 1 || r > rows - 1) return null;
    const c0 = Math.floor(c), r0 = Math.floor(r);
    const c1 = Math.min(c0 + 1, cols - 1), r1 = Math.min(r0 + 1, rows - 1);
    const v = (cc, rr) => grid[rr * cols + cc];
    const a = v(c0, r0), b = v(c1, r0), d = v(c0, r1), e = v(c1, r1);
    if ([a, b, d, e].some(missing)) return null;
    const u = c - c0, w = r - r0;
    return (a * (1 - u) + b * u) * (1 - w) + (d * (1 - u) + e * u) * w;
  }
  return { sample, bbox: [minX, minY, maxX, maxY], raster: [width, height], window: [col0, row0, col1, row1] };
}
function heightsFor(sample, tx, tz) {
  const out = new Int16Array(g.DEM_SAMPLES * g.DEM_SAMPLES);
  let min = Infinity, max = -Infinity, holes = 0;
  for (let row = 0; row < g.DEM_SAMPLES; row++) for (let col = 0; col < g.DEM_SAMPLES; col++) {
    const x = tx * g.TILE + col * g.DEM_STEP;
    const z = tz * g.TILE + row * g.DEM_STEP;
    const [lon, lat] = g.unproject(x, z);
    const value = sample(lon, lat);
    const stored = value == null ? -32768 : Math.max(-32767, Math.min(32767, Math.round(value)));
    out[row * g.DEM_SAMPLES + col] = stored;
    if (stored === -32768) holes++;
    else { min = Math.min(min, stored); max = Math.max(max, stored); }
  }
  return { out, min: Number.isFinite(min) ? min : 0, max: Number.isFinite(max) ? max : 0, holes };
}
function seamError(sample, list) {
  let worst = 0;
  const byId = new Map(list.map(tile => [tile.key, tile]));
  for (const tile of list) {
    const east = byId.get(g.tileKey(tile.tx + 1, tile.tz));
    const south = byId.get(g.tileKey(tile.tx, tile.tz + 1));
    if (east) for (let row = 0; row < g.DEM_SAMPLES; row++) worst = Math.max(worst, Math.abs(tile.heights[row * g.DEM_SAMPLES + 64] - east.heights[row * g.DEM_SAMPLES]));
    if (south) for (let col = 0; col < g.DEM_SAMPLES; col++) worst = Math.max(worst, Math.abs(tile.heights[64 * g.DEM_SAMPLES + col] - south.heights[col]));
  }
  return worst;
}
function measure(list) {
  const roads = new Map();
  let buildings = 0, water = 0, lanes = 0, min = Infinity, max = -Infinity, holes = 0;
  for (const tile of list) {
    buildings += tile.buildings.length;
    water += tile.water.length;
    lanes += tile.lanes.length;
    holes += tile.holes;
    min = Math.min(min, tile.min); max = Math.max(max, tile.max);
    for (const road of tile.roads) {
      if (!roads.has(road.id)) roads.set(road.id, new Set());
      roads.get(road.id).add(tile.key);
    }
  }
  let crossing = 0;
  for (const set of roads.values()) if (set.size > 1) crossing++;
  return { buildings, water, lanes, crossing, range: max - min, holes, min, max };
}
function choose(ready) {
  const coords = [...ready.values()];
  let best = null;
  for (const origin of coords) {
    const group = [];
    for (let dx = 0; dx < 2; dx++) for (let dz = 0; dz < 2; dz++) {
      const tile = ready.get(g.tileKey(origin.tx + dx, origin.tz + dz));
      if (tile) group.push(tile);
    }
    if (group.length < 2) continue;
    const stats = measure(group);
    const ok = stats.buildings > 0 && stats.water > 0 && stats.crossing > 0 && stats.range >= 5;
    const score = stats.buildings + stats.water * 30 + stats.crossing * 12 + stats.range + (group.length === 4 ? 40 : 0);
    if (!best || (ok && !best.ok) || (ok === best.ok && score > best.score)) best = { ok, score, group, stats };
  }
  return best;
}

function labelPlaces(places, tiles, minTx, maxTx, minTz, maxTz) {
  const box = [minTx * g.TILE, minTz * g.TILE, (maxTx + 1) * g.TILE, (maxTz + 1) * g.TILE];
  const labels = places.filter(place => inside([place.x, place.z], box));
  const roads = new Map();
  for (const tile of tiles) for (const line of [...tile.roads, ...tile.lanes]) {
    if (!line.name || line.tunnel || line.points.length < 2) continue;
    let length = 0;
    for (let i = 1; i < line.points.length; i++) length += Math.hypot(line.points[i][0] - line.points[i - 1][0], line.points[i][1] - line.points[i - 1][1]);
    const kept = roads.get(line.name);
    if (kept && kept.length >= length) continue;
    const mid = line.points[Math.floor((line.points.length - 1) / 2)];
    roads.set(line.name, { id: 'road-' + line.id, name: line.name, kind: line.kind, rank: MAJOR.has(line.kind) ? 2 : 1, x: mid[0], z: mid[1], length });
  }
  for (const road of roads.values()) if (!labels.some(place => place.name === road.name)) labels.push({ id: road.id, name: road.name, kind: road.kind, rank: road.rank, x: road.x, z: road.z });
  return labels.sort((a, b) => b.rank - a.rank || a.name.localeCompare(b.name, 'zh'));
}
function sha256(buf) { return crypto.createHash('sha256').update(buf).digest('hex'); }

async function main() {
  if (!fs.existsSync(osmPath)) throw new Error('缺少 ' + osmPath);
  if (!fs.existsSync(demPath)) throw new Error('缺少 DEM ' + demPath);
  console.log('reading OSM sample');
  const osm = await readOsm(osmPath, box);
  console.log(osm.stats, 'ways kept', osm.ways.size, 'relations', osm.relations.length);
  const packed = pack(osm, box);
  console.log('vector tiles', packed.tiles.size);
  console.log('reading DEM');
  const dem = await openDem(demPath, box);
  const ready = new Map();
  for (const tile of packed.tiles.values()) {
    const grid = heightsFor(dem.sample, tile.tx, tile.tz);
    ready.set(tile.key, { ...tile, heights: grid.out, min: grid.min, max: grid.max, holes: grid.holes });
  }
  const chosen = choose(ready);
  if (!chosen) throw new Error('样例窗口里没有可用瓦片');
  const list = chosen.group.sort((a, b) => a.tx - b.tx || a.tz - b.tz);
  const seam = seamError(dem.sample, list);
  if (seam !== 0) throw new Error('相邻瓦片高程接缝不为 0：' + seam);
  const minTx = Math.min(...list.map(t => t.tx)), maxTx = Math.max(...list.map(t => t.tx));
  const minTz = Math.min(...list.map(t => t.tz)), maxTz = Math.max(...list.map(t => t.tz));
  const overviewStep = 120;
  const width = (maxTx - minTx + 1) * g.TILE, depth = (maxTz - minTz + 1) * g.TILE;
  const cols = width / overviewStep + 1, rows = depth / overviewStep + 1;
  const overviewHeights = new Int16Array(cols * rows);
  let fallback = 0, fallbackCount = 0;
  for (let row = 0; row < rows; row++) for (let col = 0; col < cols; col++) {
    const x = minTx * g.TILE + col * overviewStep;
    const z = minTz * g.TILE + row * overviewStep;
    const [lon, lat] = g.unproject(x, z);
    const value = dem.sample(lon, lat);
    const stored = value == null ? -32768 : Math.round(value);
    overviewHeights[row * cols + col] = stored;
    if (stored !== -32768) { fallback += stored; fallbackCount++; }
  }
  fallback = fallbackCount ? Math.round(fallback / fallbackCount) : 40;
  const overviewRoads = list.flatMap(tile => tile.roads);
  const overviewWater = list.flatMap(tile => tile.water);
  fs.mkdirSync(outDir, { recursive: true });
  const payloads = {};
  function save(id, bytes) {
    const gz = zlib.gzipSync(Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes), { level: 9 });
    payloads[id] = gz;
    fs.writeFileSync(path.join(outDir, id + '.gz'), gz);
    return { id, bytes: gz.length, sha256: sha256(gz) };
  }
  const tileIndex = [];
  for (const tile of list) {
    const layers = {
      buildings: save('fx-' + tile.key + '-buildings', JSON.stringify(tile.buildings)),
      roads: save('fx-' + tile.key + '-roads', JSON.stringify(tile.roads)),
      lanes: save('fx-' + tile.key + '-lanes', JSON.stringify(tile.lanes)),
      water: save('fx-' + tile.key + '-water', JSON.stringify(tile.water)),
      terrain: save('fx-' + tile.key + '-terrain', Buffer.from(tile.heights.buffer)),
    };
    tileIndex.push({ id: tile.key, tx: tile.tx, tz: tile.tz, bounds: tile.bounds, contentBounds: tile.content.map(g.r1), elevation: [tile.min, tile.max], counts: { buildings: tile.buildings.length, roads: tile.roads.length, lanes: tile.lanes.length, water: tile.water.length }, layers });
  }
  const overview = {
    bounds: [minTx * g.TILE, minTz * g.TILE, maxTx * g.TILE + g.TILE, maxTz * g.TILE + g.TILE],
    step: overviewStep, cols, rows,
    center: [((minTx + maxTx + 1) * g.TILE) / 2, ((minTz + maxTz + 1) * g.TILE) / 2],
    terrain: save('fx-overview-terrain', Buffer.from(overviewHeights.buffer)),
    roads: save('fx-overview-roads', JSON.stringify(overviewRoads)),
    water: save('fx-overview-water', JSON.stringify(overviewWater)),
  };
  const index = {
    format: 1,
    origin: g.ORIGIN,
    scale: g.SCALE,
    tileSize: g.TILE,
    terrain: { step: g.DEM_STEP, samples: g.DEM_SAMPLES, nodata: -32768, vertical: 'EGM2008', fallback },
    county: null,
    bbox: box,
    places: labelPlaces(osm.places, list, minTx, maxTx, minTz, maxTz),
    overview,
    tiles: tileIndex,
  };
  fs.writeFileSync(path.join(outDir, 'index.json'), JSON.stringify(index, null, 2));
  const demBytes = fs.statSync(demPath).size;
  const report = {
    stage: 'pilot',
    osm: { file: 'PBF/shandong-260625.osm.pbf', bytes: fs.statSync(osmPath).size, snapshot: '2026-06-25T20:21:15Z', reader: 'osm-pbf-parser@2.3.0' },
    dem: { file: 'cache/copernicus-glo30-N35-E117.tif', bytes: demBytes, sha256: sha256(fs.readFileSync(demPath)), source: 'Copernicus DEM GLO-30 N35 E117', reader: 'geotiff@3.0.5', raster: dem.raster, window: dem.window },
    sampleBbox: box,
    osmScan: osm.stats,
    notUsed: ['费县县界', 'CNBH'],
    selected: chosen.stats,
    constraints: { buildings: chosen.stats.buildings > 0, water: chosen.stats.water > 0, crossingRoad: chosen.stats.crossing > 0, elevationRange: chosen.stats.range, seamMeters: seam, satisfied: chosen.ok },
    heightSource: packed.heightSource,
    dropped: packed.dropped,
    roadKinds: packed.roadKinds,
    tiles: tileIndex.map(tile => ({ id: tile.id, counts: tile.counts, elevation: tile.elevation, bytes: Object.fromEntries(Object.entries(tile.layers).map(([name, layer]) => [name, layer.bytes])) })),
    payloadBytes: Object.values(payloads).reduce((sum, buf) => sum + buf.length, 0),
  };
  fs.writeFileSync(path.join(outDir, 'report.json'), JSON.stringify(report, null, 2));
  const shell = fs.readFileSync(path.join(root, 'src', 'feixian', 'pilot-shell.html'), 'utf8');
  const data = ['<script type="application/json" id="fx-index">' + JSON.stringify(index).replace(/</g, '\\u003c') + '</script>'];
  for (const [id, buf] of Object.entries(payloads)) data.push('<script type="application/octet-stream" id="' + id + '">' + buf.toString('base64') + '</script>');
  const bundled = await esbuild.build({
    entryPoints: [path.join(root, 'src', 'feixian', 'pilot.js')],
    bundle: true, write: false, minify: true, format: 'iife', legalComments: 'inline', charset: 'utf8',
    nodePaths: [path.join(root, 'node_modules')],
    target: ['chrome109', 'edge109', 'firefox116', 'safari16.4'],
  });
  const html = shell
    .replace('<!-- FX_DATA -->', () => data.join('\n'))
    .replace('<!-- FX_APP -->', () => '<script>' + bundled.outputFiles[0].text.replace(/<\/script/gi, '<\\/script') + '</script>');
  const page = path.join(outDir, 'feixian-pilot.html');
  fs.writeFileSync(page, html);
  console.log(JSON.stringify({ page, bytes: fs.statSync(page).size, tiles: list.map(t => t.key), stats: chosen.stats, seam, heightSource: packed.heightSource }, null, 2));
}

main().catch(error => { console.error(error); process.exit(1); });
