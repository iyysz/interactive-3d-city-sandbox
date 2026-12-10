// 费县全县矢量与校验。
// node scripts/build-feixian.cjs --stage vectors|terrain|validate|page|all --input cache --out data/feixian --manifest data/feixian/manifest.json
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const parseOSM = require('osm-pbf-parser');
const polygonClipping = require('polygon-clipping');
const g = require('./feixian/geometry.cjs');
const countyGeom = require('./feixian/county.cjs');
const terrain = require('./feixian/terrain.cjs');

const root = path.resolve(__dirname, '..');
const osmPath = path.join(root, 'PBF', 'shandong-260625.osm.pbf');
const SCAN = { west: 117.50, south: 34.95, east: 118.40, north: 35.65 };
const COUNTY_RELATION = 2813696;
const MAJOR = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'motorway_link', 'trunk_link', 'primary_link', 'secondary_link', 'tertiary_link']);
const MINOR = new Set(['unclassified', 'residential', 'living_street']);
const ESTIMATE = { house: 6, detached: 7, semidetached_house: 7, terrace: 8, bungalow: 4, apartments: 21, residential: 15, dormitory: 18, commercial: 12, retail: 9, office: 24, hotel: 18, industrial: 9, warehouse: 8, factory: 10, school: 12, hospital: 16, university: 15, civic: 14, public: 14, garage: 3, shed: 3, roof: 3, ruins: 4, yes: 9 };
const PLACE_RANK = { city: 4, town: 3, village: 2, suburb: 2, town_center: 2, hamlet: 1, neighbourhood: 1, quarter: 1, locality: 1, isolated_dwelling: 0 };
const POI_RANK = { station: 2, halt: 2, hospital: 2, university: 2, college: 2, townhall: 2, bus_station: 2, courthouse: 2, museum: 2, attraction: 2, school: 1, kindergarten: 1, clinic: 1, library: 1, place_of_worship: 1, police: 1, fire_station: 1, community_centre: 1, marketplace: 1, park: 1, stadium: 1, nature_reserve: 1, fuel: 1, supermarket: 1, mall: 1, government: 1, peak: 1, memorial: 1, monument: 1, restaurant: 1 };
const SOURCES = {
  dem: [
    { id: 'N35E117', file: 'copernicus-glo30-N35-E117.tif', url: 'https://copernicus-dem-30m.s3.eu-central-1.amazonaws.com/Copernicus_DSM_COG_10_N35_00_E117_00_DEM/Copernicus_DSM_COG_10_N35_00_E117_00_DEM.tif' },
    { id: 'N35E118', file: 'copernicus-glo30-N35-E118.tif', url: 'https://copernicus-dem-30m.s3.eu-central-1.amazonaws.com/Copernicus_DSM_COG_10_N35_00_E118_00_DEM/Copernicus_DSM_COG_10_N35_00_E118_00_DEM.tif' },
  ],
  cnbh: [
    { id: 'X117Y35', file: 'CNBH10m_X117Y35.tif', url: 'https://zenodo.org/records/7923866/files/CNBH10m_X117Y35.tif?download=1', md5: '86f33fe882dddbf46ef6287fb4340cb7' },
    { id: 'X119Y35', file: 'CNBH10m_X119Y35.tif', url: 'https://zenodo.org/records/7923866/files/CNBH10m_X119Y35.tif?download=1', md5: '87c3d2b4e23f14edb91ae2e9a725934c' },
  ],
};

function args(argv) {
  const out = { stage: 'all', input: path.join(root, 'cache'), out: path.join(root, 'data', 'feixian'), manifest: '' };
  for (let i = 2; i < argv.length; i++) {
    const key = argv[i];
    if (key === '--stage') out.stage = argv[++i];
    else if (key === '--input') out.input = path.resolve(argv[++i]);
    else if (key === '--out') out.out = path.resolve(argv[++i]);
    else if (key === '--manifest') out.manifest = path.resolve(argv[++i]);
    else if (key === '--help') out.help = true;
    else throw new Error('未知参数 ' + key);
  }
  if (!out.manifest) out.manifest = path.join(out.out, 'manifest.json');
  return out;
}

function sha256(file) {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(file));
  return hash.digest('hex');
}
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
function utm50(lon, lat) {
  const a = 6378137, f = 1 / 298.257223563, k0 = 0.9996, lon0 = 117 * Math.PI / 180;
  const e2 = f * (2 - f), ep2 = e2 / (1 - e2);
  const phi = lat * Math.PI / 180, lam = lon * Math.PI / 180;
  const sin = Math.sin(phi), cos = Math.cos(phi);
  const N = a / Math.sqrt(1 - e2 * sin * sin);
  const T = Math.tan(phi) ** 2, C = ep2 * cos * cos, A = (lam - lon0) * cos;
  const M = a * ((1 - e2 / 4 - 3 * e2 * e2 / 64 - 5 * e2 ** 3 / 256) * phi - (3 * e2 / 8 + 3 * e2 * e2 / 32 + 45 * e2 ** 3 / 1024) * Math.sin(2 * phi) + (15 * e2 * e2 / 256 + 45 * e2 ** 3 / 1024) * Math.sin(4 * phi) - (35 * e2 ** 3 / 3072) * Math.sin(6 * phi));
  const easting = 500000 + k0 * N * (A + (1 - T + C) * A ** 3 / 6 + (5 - 18 * T + T * T + 72 * C - 58 * ep2) * A ** 5 / 120);
  const northing = k0 * (M + N * Math.tan(phi) * (A * A / 2 + (5 - T + 9 * C + 4 * C * C) * A ** 4 / 24 + (61 - 58 * T + T * T + 600 * C - 330 * ep2) * A ** 6 / 720));
  return [easting, northing];
}
function isBuilding(tags) { return tags.building && tags.building !== 'no'; }
function isWater(tags) {
  return tags.natural === 'water' || tags.landuse === 'reservoir' || tags.waterway === 'riverbank' || tags.water === 'river' || tags.water === 'reservoir' || tags.water === 'canal';
}
function isWaterLine(tags) { return tags.waterway === 'river' || tags.waterway === 'stream' || tags.waterway === 'canal'; }
function poiOf(tags) {
  if (!tags.name || tags.place) return null;
  const kind = [tags.railway, tags.amenity, tags.tourism, tags.leisure, tags.historic, tags.office, tags.shop, tags.natural].find(value => value && POI_RANK[value] != null);
  return kind ? { kind, rank: POI_RANK[kind] } : null;
}
function centroid(points) {
  let sx = 0, sz = 0, count = 0;
  for (const point of points) if (point) { sx += point[0]; sz += point[1]; count++; }
  return count ? [sx / count, sz / count] : null;
}
function roundRing(ring) { return ring.map(p => [g.r1(p[0]), g.r1(p[1])]); }
function roundLine(line) { return line.map(p => [g.r1(p[0]), g.r1(p[1])]); }
function openRing(ring) {
  const out = [];
  for (const p of ring) {
    const q = [p[0], p[1]];
    if (!out.length || !g.same(out.at(-1), q)) out.push(q);
  }
  if (out.length >= 2 && g.same(out[0], out.at(-1))) out.pop();
  return out.length >= 3 ? out : null;
}
function stitch(parts) {
  const pool = parts.filter(p => p.length >= 2).map(p => p.map(q => [q[0], q[1]]));
  const rings = [];
  const open = [];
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
    else open.push(cur.length);
  }
  return { rings, open };
}

function readOsm(file) {
  const nodes = new Map();
  const ways = new Map();
  const relations = [];
  const places = [];
  let county = null;
  const stats = { nodes: 0, keptNodes: 0, ways: 0, relations: 0 };
  return new Promise((resolve, reject) => {
    const osm = parseOSM();
    osm.on('data', items => {
      for (const item of items) {
        if (item.type === 'node') {
          stats.nodes++;
          if (item.lon >= SCAN.west && item.lon <= SCAN.east && item.lat >= SCAN.south && item.lat <= SCAN.north) {
            const point = g.project(item.lon, item.lat);
            nodes.set(item.id, point);
            stats.keptNodes++;
            const tags = item.tags || {};
            const poi = poiOf(tags);
            if (tags.name && tags.place && PLACE_RANK[tags.place] != null) places.push({ id: 'n' + item.id, name: tags.name, kind: tags.place, rank: PLACE_RANK[tags.place], x: point[0], z: point[1] });
            else if (poi) places.push({ id: 'n' + item.id, name: tags.name, kind: poi.kind, rank: poi.rank, x: point[0], z: point[1] });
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
            const located = tags.name && (tags.place && PLACE_RANK[tags.place] != null ? { kind: tags.place, rank: PLACE_RANK[tags.place] } : poiOf(tags));
            const at = located && centroid(points);
            if (at) places.push({ id: 'w' + item.id, name: tags.name, kind: located.kind, rank: located.rank, x: at[0], z: at[1] });
          }
        } else if (item.type === 'relation') {
          stats.relations++;
          const tags = item.tags || {};
          if (item.id === COUNTY_RELATION) county = { id: item.id, tags, members: item.members || [] };
          else if (tags.type === 'multipolygon' && (isBuilding(tags) || isWater(tags)) && (item.members || []).some(member => member.type === 'way' && ways.has(member.id))) relations.push({ id: item.id, tags, members: item.members || [] });
        }
      }
    });
    osm.on('end', () => resolve({ nodes, ways, relations, places, county, stats }));
    osm.on('error', reject);
    fs.createReadStream(file).pipe(osm);
  });
}

function countyFrom(osm) {
  if (!osm.county) throw new Error('快照里没有费县边界关系 ' + COUNTY_RELATION);
  const lines = [];
  for (const member of osm.county.members) {
    if (member.type !== 'way' || member.role === 'inner') continue;
    const way = osm.ways.get(member.id);
    if (!way) throw new Error('县界成员缺失 ' + member.id);
    const line = [];
    for (const point of way.points) {
      if (!point) throw new Error('县界成员不完整 ' + member.id);
      line.push(point);
    }
    lines.push(line);
  }
  const stitched = stitch(lines);
  if (stitched.open.length || stitched.rings.length !== 1) throw new Error('县界没有合成单一外环');
  const county = countyGeom.prepare(stitched.rings[0]);
  county.id = osm.county.id;
  county.name = osm.county.tags.name;
  county.wikidata = osm.county.tags.wikidata || null;
  return county;
}

function buildingHeight(tags, dropped, at, heights) {
  const kind = tags.building || 'yes';
  const base = parseMeters(tags.min_height) || 0;
  const explicit = parseMeters(tags.height);
  if (explicit != null && explicit > base) return { kind, base, height: explicit, heightSource: 'OSM height' };
  if (tags.height) bump(dropped, 'invalid OSM height');
  const levels = Number(tags['building:levels']);
  if (Number.isFinite(levels) && levels >= 1 && levels * 3 > base) return { kind, base, height: levels * 3, heightSource: 'OSM levels' };
  if (heights && at) {
    const [lon, lat] = g.unproject(at[0], at[1]);
    const sampled = heights.sample(lon, lat);
    if (sampled != null && sampled > base) return { kind, base, height: sampled, heightSource: 'CNBH' };
  }
  const estimate = ESTIMATE[kind] || ESTIMATE.yes;
  if (estimate > base) return { kind, base, height: estimate, heightSource: 'typology estimate' };
  bump(dropped, 'height below base');
  return null;
}

function clipPolygon(rings, county) {
  const outer = rings[0];
  const outsideBox = outer.every(p => p[0] < county.bbox[0] || p[0] > county.bbox[2] || p[1] < county.bbox[1] || p[1] > county.bbox[3]);
  if (outsideBox) return [];
  if (rings.every(ring => ring.every(p => county.contains(p)))) return [rings];
  let result;
  try {
    result = polygonClipping.intersection(
      [rings.map(ring => ring.map(p => [p[0], p[1]]))],
      [[county.ring.map(p => [p[0], p[1]])]]
    );
  } catch (error) {
    return null;
  }
  const polygons = [];
  for (const polygon of result) {
    const next = polygon.map(openRing).filter(Boolean);
    if (next.length) polygons.push(next);
  }
  return polygons;
}

function placeStem(name) {
  return name.replace(/(村|庄|屯|社区)$/u, '');
}
function samePlace(places, place, limit) {
  const stem = placeStem(place.name);
  return places.some(other => {
    if (Math.hypot(other.x - place.x, other.z - place.z) >= limit) return false;
    if (other.name === place.name) return true;
    const otherStem = placeStem(other.name);
    return stem.length >= 2 && stem === otherStem;
  });
}
function appendGeonames(places, county) {
  const file = path.join(root, 'cache', 'feixian-geonames.ndjson');
  if (!fs.existsSync(file)) throw new Error('缺少 GeoNames 裁剪 ' + file);
  let added = 0;
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    if (!line) continue;
    const place = JSON.parse(line);
    if (!county.contains([place.x, place.z])) continue;
    if (samePlace(places, place, 800)) continue;
    places.push({ id: place.id, name: place.name, kind: place.kind, rank: place.rank, x: place.x, z: place.z });
    added++;
  }
  return { file: 'cache/feixian-geonames.ndjson', added };
}
function pack(osm, county, heights) {
  const tiles = new Map();
  const dropped = {};
  const heightSource = {};
  const roadKinds = {};
  const waterKinds = {};
  const consumed = new Set();
  function ensure(tx, tz) {
    const key = g.tileKey(tx, tz);
    let tile = tiles.get(key);
    if (!tile) {
      tile = { key, tx, tz, bounds: g.tileBox(tx, tz), buildings: [], roads: [], lanes: [], water: [], content: g.tileBox(tx, tz) };
      tiles.set(key, tile);
    }
    return tile;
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
  function addBuilding(id, rings, spec, at) {
    const [tx, tz] = g.tileCoord(at[0], at[1]);
    const tile = ensure(tx, tz);
    tile.buildings.push({ id, kind: spec.kind, height: g.r1(spec.height), base: g.r1(spec.base), heightSource: spec.heightSource, at: [g.r1(at[0]), g.r1(at[1])], rings: rings.map(roundRing) });
    for (const ring of rings) expand(tile, ring);
  }
  function addPolygon(id, rings, kind) {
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
      tile.water.push({ id, kind: kind || 'water', rings: [roundRing(clipped), ...holes] });
      expand(tile, clipped);
    }
  }
  function addLine(id, kind, tags, points, layer) {
    const width = parseMeters(tags.width);
    let part = 0;
    for (const piece of county.clipPolyline(points)) {
      for (const [tx, tz] of tileRange(piece)) {
        for (const local of g.clipPolyline(piece, g.tileBox(tx, tz))) {
          const tile = ensure(tx, tz);
          tile[layer].push({ id, part: part++, kind, name: tags.name || undefined, bridge: tags.bridge === 'yes' || tags.bridge === 'viaduct', tunnel: tags.tunnel === 'yes', layer: Number(tags.layer) || 0, width: width || undefined, points: roundLine(local) });
          expand(tile, local);
          bump(layer === 'water' ? waterKinds : roadKinds, kind);
        }
      }
    }
  }
  function placeWater(id, rings, kind) {
    const parts = clipPolygon(rings, county);
    if (parts == null) { bump(dropped, 'water clip failed'); return; }
    parts.forEach((part, index) => addPolygon(parts.length > 1 ? id + ':' + index : id, part, kind));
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
    const outer = stitch(groups.outer).rings;
    const inner = stitch(groups.inner).rings;
    if (!outer.length) { bump(dropped, 'incomplete relation'); continue; }
    if (isBuilding(rel.tags)) {
      let placed = 0;
      outer.forEach((ring, index) => {
        const at = g.representative(ring);
        if (!county.contains(at)) return;
        const spec = buildingHeight(rel.tags, dropped, at, heights);
        if (!spec) return;
        placed++;
        bump(heightSource, spec.heightSource);
        addBuilding('r' + rel.id + (outer.length > 1 ? ':' + index : ''), [ring, ...inner], spec, at);
      });
      if (!placed) { bump(dropped, 'building outside county'); continue; }
      for (const id of memberIds) consumed.add(id);
    } else if (isWater(rel.tags)) {
      for (const id of memberIds) consumed.add(id);
      outer.forEach((ring, index) => placeWater('r' + rel.id + (outer.length > 1 ? ':' + index : ''), [ring, ...inner], rel.tags.water || rel.tags.natural || 'water'));
    }
  }
  for (const [id, way] of osm.ways) {
    if (consumed.has(id)) continue;
    const tags = way.tags || {};
    if (isBuilding(tags)) {
      const ring = g.cleanRing(way.points);
      if (!ring) { bump(dropped, 'open building'); continue; }
      const at = g.representative(ring);
      if (!county.contains(at)) continue;
      const spec = buildingHeight(tags, dropped, at, heights);
      if (!spec) continue;
      bump(heightSource, spec.heightSource);
      addBuilding('w' + id, [ring], spec, at);
    } else if (isWater(tags)) {
      const ring = g.cleanRing(way.points);
      if (ring) placeWater('w' + id, [ring], tags.water || tags.natural || tags.waterway || 'water');
    } else if (isWaterLine(tags)) {
      for (const part of g.segmentsOf(way.points)) addLine('w' + id, tags.waterway, tags, part, 'water');
    } else if (MAJOR.has(tags.highway)) {
      for (const part of g.segmentsOf(way.points)) addLine('w' + id, tags.highway, tags, part, 'roads');
    } else if (MINOR.has(tags.highway)) {
      for (const part of g.segmentsOf(way.points)) addLine('w' + id, tags.highway, tags, part, 'lanes');
    }
  }
  const grid = new Map();
  const cell = 48;
  function occupy(ring) {
    let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
    for (const point of ring) {
      minX = Math.min(minX, point[0]); minZ = Math.min(minZ, point[1]);
      maxX = Math.max(maxX, point[0]); maxZ = Math.max(maxZ, point[1]);
    }
    const record = { ring, at: g.representative(ring), minX, minZ, maxX, maxZ };
    for (let x = Math.floor(minX / cell); x <= Math.floor(maxX / cell); x++) {
      for (let z = Math.floor(minZ / cell); z <= Math.floor(maxZ / cell); z++) {
        const key = x + ':' + z;
        const list = grid.get(key);
        if (list) list.push(record);
        else grid.set(key, [record]);
      }
    }
  }
  function overlaps(ring, at) {
    const list = grid.get(Math.floor(at[0] / cell) + ':' + Math.floor(at[1] / cell)) || [];
    for (const other of list) {
      if (at[0] < other.minX || at[0] > other.maxX || at[1] < other.minZ || at[1] > other.maxZ) continue;
      if (g.pointInRing(at[0], at[1], other.ring) || g.pointInRing(other.at[0], other.at[1], ring)) return true;
    }
    return false;
  }
  for (const tile of tiles.values()) for (const building of tile.buildings) if (building.rings[0]) occupy(building.rings[0]);
  function ingest(file, sourceName) {
    if (!fs.existsSync(file)) throw new Error('缺少建筑轮廓 ' + file);
    let count = 0;
    for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
      if (!line) continue;
      const record = JSON.parse(line);
      const ring = g.cleanRing(record.ring);
      if (!ring || g.ringArea(ring) < 12) { bump(dropped, 'tiny footprint'); continue; }
      const at = g.representative(ring);
      if (!county.contains(at)) { bump(dropped, 'footprint outside county'); continue; }
      if (overlaps(ring, at)) { bump(dropped, 'footprint overlap'); continue; }
      const given = Number(record.h);
      let spec;
      if (Number.isFinite(given) && given > 0 && given < 400) spec = { kind: record.kind || 'yes', base: 0, height: given, heightSource: sourceName };
      else {
        const [lon, lat] = g.unproject(at[0], at[1]);
        const sampled = heights && heights.sample(lon, lat);
        if (sampled != null && sampled > 0 && sampled < 400) spec = { kind: record.kind || 'yes', base: 0, height: sampled, heightSource: 'CNBH' };
        else spec = { kind: record.kind || 'yes', base: 0, height: ESTIMATE[record.kind] || 8, heightSource: 'typology estimate' };
      }
      occupy(ring);
      addBuilding(record.id, [ring], spec, at);
      bump(heightSource, spec.heightSource);
      count++;
    }
    return count;
  }
  const footprints = {
    cmab: ingest(path.join(root, 'cache', 'feixian-cmab.ndjson'), 'CMAB'),
    gba: ingest(path.join(root, 'cache', 'feixian-gba.ndjson'), 'GBA'),
  };
  const places = [];
  for (const place of osm.places) {
    if (!county.contains([place.x, place.z])) continue;
    const x = g.r1(place.x), z = g.r1(place.z);
    if (samePlace(places, { name: place.name, x, z }, 150)) continue;
    places.push({ id: place.id, name: place.name, kind: place.kind, rank: place.rank, x, z });
  }
  const geonames = appendGeonames(places, county);
  places.sort((a, b) => b.rank - a.rank || a.name.localeCompare(b.name, 'zh'));
  return { tiles, dropped, heightSource, roadKinds, waterKinds, places, footprints, geonames };
}

async function openRaster(file, bounds) {
  const { fromFile } = require('geotiff');
  const tiff = await fromFile(file);
  const image = await tiff.getImage();
  const epsg = image.getGeoKeys().ProjectedCSTypeGeoKey;
  if (epsg !== 32650) throw new Error(file + ' 不是 WGS84 / UTM 50N');
  const [minX, minY, maxX, maxY] = image.getBoundingBox();
  const width = image.getWidth(), height = image.getHeight();
  const resX = (maxX - minX) / width, resY = (maxY - minY) / height;
  const nodata = Number(image.getGDALNoData());
  const corners = [utm50(bounds.west, bounds.south), utm50(bounds.east, bounds.south), utm50(bounds.west, bounds.north), utm50(bounds.east, bounds.north)];
  const west = Math.min(...corners.map(p => p[0])), east = Math.max(...corners.map(p => p[0]));
  const south = Math.min(...corners.map(p => p[1])), north = Math.max(...corners.map(p => p[1]));
  const col0 = Math.max(0, Math.floor((west - minX) / resX) - 2);
  const col1 = Math.min(width, Math.ceil((east - minX) / resX) + 2);
  const row0 = Math.max(0, Math.floor((maxY - north) / resY) - 2);
  const row1 = Math.min(height, Math.ceil((maxY - south) / resY) + 2);
  if (col1 <= col0 || row1 <= row0) return { sample: () => null, nodata, bbox: [minX, minY, maxX, maxY], epsg };
  const rasters = await image.readRasters({ window: [col0, row0, col1, row1] });
  const grid = rasters[0];
  const cols = col1 - col0, rows = row1 - row0;
  const missing = value => value == null || value === nodata || Number.isNaN(value) || value <= 0;
  function sample(lon, lat) {
    const [x, y] = utm50(lon, lat);
    const c = Math.round((x - minX) / resX - col0);
    const r = Math.round((maxY - y) / resY - row0);
    if (c < 0 || r < 0 || c > cols - 1 || r > rows - 1) return null;
    const value = grid[r * cols + c];
    return missing(value) ? null : value;
  }
  return { sample, nodata, bbox: [minX, minY, maxX, maxY], epsg, window: [col0, row0, col1, row1] };
}

async function openHeights(dir, bounds) {
  const rasters = [];
  for (const source of SOURCES.cnbh) {
    const file = path.join(dir, source.file);
    if (!fs.existsSync(file)) throw new Error('缺少 CNBH ' + file);
    console.log('reading', source.file);
    rasters.push(await openRaster(file, bounds));
  }
  return {
    rasters,
    sample(lon, lat) {
      for (const raster of rasters) {
        const value = raster.sample(lon, lat);
        if (value != null && value < 400) return value;
      }
      return null;
    },
  };
}

function save(dir, id, bytes) {
  const gz = zlib.gzipSync(Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes), { level: 9 });
  fs.writeFileSync(path.join(dir, id + '.gz'), gz);
  return { id, bytes: gz.length, sha256: crypto.createHash('sha256').update(gz).digest('hex') };
}

function writeVectors(options, osm, county, packed) {
  const payloadDir = path.join(options.out, 'payloads');
  fs.mkdirSync(payloadDir, { recursive: true });
  const tiles = [...packed.tiles.values()].sort((a, b) => a.tx - b.tx || a.tz - b.tz);
  const tileIndex = [];
  const counts = { buildings: 0, roads: 0, lanes: 0, water: 0 };
  for (const tile of tiles) {
    const layers = {
      buildings: save(payloadDir, 'fx-' + tile.key + '-buildings', JSON.stringify(tile.buildings)),
      roads: save(payloadDir, 'fx-' + tile.key + '-roads', JSON.stringify(tile.roads)),
      lanes: save(payloadDir, 'fx-' + tile.key + '-lanes', JSON.stringify(tile.lanes)),
      water: save(payloadDir, 'fx-' + tile.key + '-water', JSON.stringify(tile.water)),
    };
    counts.buildings += tile.buildings.length;
    counts.roads += tile.roads.length;
    counts.lanes += tile.lanes.length;
    counts.water += tile.water.length;
    tileIndex.push({ id: tile.key, tx: tile.tx, tz: tile.tz, bounds: tile.bounds, contentBounds: tile.content.map(g.r1), counts: { buildings: tile.buildings.length, roads: tile.roads.length, lanes: tile.lanes.length, water: tile.water.length }, layers });
  }
  const [west, south] = g.unproject(county.bbox[0], county.bbox[3]);
  const [east, north] = g.unproject(county.bbox[2], county.bbox[1]);
  const index = {
    format: 1,
    stage: 'vectors',
    origin: g.ORIGIN,
    scale: g.SCALE,
    tileSize: g.TILE,
    terrain: null,
    county: { id: county.id, name: county.name, wikidata: county.wikidata, areaKm2: Math.round(county.areaKm2 * 10) / 10, bbox: [west, south, east, north], ring: roundRing(county.ring) },
    places: packed.places,
    tiles: tileIndex,
  };
  fs.writeFileSync(path.join(options.out, 'index.json'), JSON.stringify(index));
  const towns = packed.places.filter(place => place.kind === 'town' || place.kind === 'city');
  const report = {
    stage: 'vectors',
    generatedAt: new Date().toISOString(),
    osm: { file: 'PBF/shandong-260625.osm.pbf', snapshot: '2026-06-25T20:21:15Z', relation: COUNTY_RELATION },
    county: { name: county.name, areaKm2: index.county.areaKm2, bbox: index.county.bbox },
    scan: osm.stats,
    tiles: tiles.length,
    counts,
    roadKinds: packed.roadKinds,
    waterKinds: packed.waterKinds,
    heightSource: packed.heightSource,
    dropped: packed.dropped,
    places: { total: packed.places.length, towns: towns.map(place => place.name), geonames: packed.geonames },
    footprints: packed.footprints,
    gaps: ['城区轮廓来自 CMAB，县内其余轮廓来自 GlobalBuildingAtlas。重叠时保留 OSM，其次 CMAB。CMAB 自带楼高，其余用 CNBH 采样。', '居民点在 OSM 之外用 GeoNames 中国地名补齐，800 米内同名或去村/庄/屯后同名的不重复放入。'],
    samples: {
      feicheng: packed.places.find(place => place.name.includes('费城')) || null,
      town: towns.find(place => place.name.endsWith('镇') || place.name.endsWith('乡')) || null,
    },
  };
  fs.writeFileSync(path.join(options.out, 'report.json'), JSON.stringify(report, null, 2));
  return report;
}

function manifest(options) {
  const files = [
    { role: 'osm', file: osmPath, url: 'https://download.geofabrik.de/asia/china/shandong-updates', note: 'Geofabrik Shandong extract, snapshot 2026-06-25T20:21:15Z' },
    ...SOURCES.dem.map(source => ({ role: 'dem', id: source.id, file: path.join(options.input, source.file), url: source.url, vertical: 'EGM2008' })),
    ...SOURCES.cnbh.map(source => ({ role: 'cnbh', id: source.id, file: path.join(options.input, source.file), url: source.url, md5: source.md5, license: 'CC BY 4.0', doi: '10.5281/zenodo.7923866' })),
    { role: 'geonames', file: path.join(options.input, 'geonames-CN.zip'), url: 'https://download.geonames.org/export/dump/CN.zip', license: 'CC BY 4.0' },
  ];
  for (const item of files) {
    if (!fs.existsSync(item.file)) throw new Error('缺少锁定输入 ' + item.file);
    item.bytes = fs.statSync(item.file).size;
    item.sha256 = sha256(item.file);
    item.file = path.relative(root, item.file).replaceAll('\\', '/');
  }
  const doc = {
    county: '费县',
    tools: { node: process.version, geotiff: '3.0.5', 'osm-pbf-parser': '2.3.0', 'polygon-clipping': '0.15.7' },
    projection: { origin: g.ORIGIN, scale: g.SCALE, tileSize: g.TILE },
    files,
  };
  fs.mkdirSync(path.dirname(options.manifest), { recursive: true });
  fs.writeFileSync(options.manifest, JSON.stringify(doc, null, 2));
  return doc;
}

function loadJsonGz(file) {
  return JSON.parse(zlib.gunzipSync(fs.readFileSync(file)).toString('utf8'));
}
function validate(options) {
  const index = JSON.parse(fs.readFileSync(path.join(options.out, 'index.json'), 'utf8'));
  const county = countyGeom.prepare(index.county.ring);
  const problems = [];
  const ids = new Set();
  const edgePoints = [];
  const featureTiles = new Map();
  let buildings = 0, roads = 0, lanes = 0, water = 0, outside = 0, badHeight = 0;
  for (const tile of index.tiles) {
    for (const layer of ['buildings', 'roads', 'lanes', 'water']) {
      const meta = tile.layers[layer];
      const file = path.join(options.out, 'payloads', meta.id + '.gz');
      if (!fs.existsSync(file)) problems.push('缺少载荷 ' + meta.id);
      else if (crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex') !== meta.sha256) problems.push('校验和不符 ' + meta.id);
      else {
        const records = loadJsonGz(file);
        if (records.length !== tile.counts[layer]) problems.push('计数不符 ' + meta.id);
        if (layer === 'buildings') {
          buildings += records.length;
          for (const building of records) {
            if (ids.has(building.id)) problems.push('建筑重复 ' + building.id);
            ids.add(building.id);
            if (!(building.height > building.base) || !building.heightSource || !building.rings?.[0] || building.rings[0].length < 3) badHeight++;
            if (!county.contains(building.at)) outside++;
          }
        } else {
          if (layer === 'roads') roads += records.length;
          if (layer === 'lanes') lanes += records.length;
          if (layer === 'water') water += records.length;
          for (const record of records) {
            const lines = record.points ? [record.points] : (record.rings || []);
            if (!lines.length || lines[0].length < 2) problems.push('空几何 ' + meta.id);
            for (const line of lines) for (const point of line) if (!county.accepts(point)) outside++;
            if (record.points) {
              const seen = featureTiles.get(record.id) || new Set();
              seen.add(tile.id);
              featureTiles.set(record.id, seen);
              for (const end of [record.points[0], record.points.at(-1)]) {
                const onX = Math.abs(end[0] - tile.bounds[0]) < 0.05 || Math.abs(end[0] - tile.bounds[2]) < 0.05;
                const onZ = Math.abs(end[1] - tile.bounds[1]) < 0.05 || Math.abs(end[1] - tile.bounds[3]) < 0.05;
                if (onX || onZ) edgePoints.push({ id: record.id, x: end[0], z: end[1], tile: tile.id });
              }
            }
          }
        }
      }
    }
  }
  const groups = new Map();
  for (let i = 0; i < edgePoints.length; i++) {
    const point = edgePoints[i];
    const key = point.id + ':' + Math.round(point.x) + ':' + Math.round(point.z);
    const list = groups.get(key) || [];
    list.push(i);
    groups.set(key, list);
  }
  const used = new Set();
  for (const list of groups.values()) {
    for (let a = 0; a < list.length; a++) for (let b = a + 1; b < list.length; b++) {
      const p = edgePoints[list[a]], q = edgePoints[list[b]];
      if (p.tile !== q.tile && Math.hypot(p.x - q.x, p.z - q.z) < 0.2) { used.add(list[a]); used.add(list[b]); }
    }
  }
  const tileIds = new Set(index.tiles.map(tile => tile.id));
  const unmatched = [];
  for (let i = 0; i < edgePoints.length; i++) {
    if (used.has(i)) continue;
    const point = edgePoints[i];
    const [tx, tz] = point.tile.split('_').map(Number);
    const neighbors = [];
    if (Math.abs(point.x - tx * g.TILE) < 0.05) neighbors.push((tx - 1) + '_' + tz);
    if (Math.abs(point.x - (tx + 1) * g.TILE) < 0.05) neighbors.push((tx + 1) + '_' + tz);
    if (Math.abs(point.z - tz * g.TILE) < 0.05) neighbors.push(tx + '_' + (tz - 1));
    if (Math.abs(point.z - (tz + 1) * g.TILE) < 0.05) neighbors.push(tx + '_' + (tz + 1));
    const present = featureTiles.get(point.id);
    if (neighbors.some(id => present && present.has(id) && tileIds.has(id))) unmatched.push({ id: point.id, tile: point.tile });
  }
  const feicheng = index.places.find(place => place.name.includes('费城'));
  const otherTown = index.places.find(place => (place.kind === 'town' || place.kind === 'city') && place.name !== '费城' && place.name !== '费城镇');
  if (!feicheng) problems.push('没有费城地名');
  if (!otherTown) problems.push('没有第二个乡镇地名');
  if (badHeight) problems.push('无效楼高 ' + badHeight);
  if (outside) problems.push('县界外几何 ' + outside);
  if (unmatched.length) problems.push('跨瓦片路段未接上 ' + unmatched.length + ' ' + JSON.stringify(unmatched.slice(0, 3)));
  terrain.check(options, index, problems);
  const summary = { tiles: index.tiles.length, buildings, roads, lanes, water, places: index.places.length, feicheng: feicheng && feicheng.name, town: otherTown && otherTown.name, problems };
  fs.writeFileSync(path.join(options.out, 'validate.json'), JSON.stringify(summary, null, 2));
  if (problems.length) throw new Error(problems.slice(0, 8).join('；'));
  return summary;
}

async function writePage(options) {
  const esbuild = require('esbuild');
  const index = JSON.parse(fs.readFileSync(path.join(options.out, 'index.json'), 'utf8'));
  const data = ['<script type="application/json" id="fx-index">' + JSON.stringify(index).replace(/</g, '\\u003c') + '</script>'];
  if (index.terrain && index.terrain.overview) {
    const layer = index.terrain.overview.layer;
    const overview = fs.readFileSync(path.join(options.out, 'payloads', layer.id + '.gz'));
    data.push('<script type="application/octet-stream" id="' + layer.id + '">' + overview.toString('base64') + '</script>');
  }
  for (const tile of index.tiles) {
    for (const layer of Object.values(tile.layers)) {
      const buf = fs.readFileSync(path.join(options.out, 'payloads', layer.id + '.gz'));
      data.push('<script type="application/octet-stream" id="' + layer.id + '">' + buf.toString('base64') + '</script>');
    }
  }
  const shell = fs.readFileSync(path.join(root, 'src', 'feixian', 'county-shell.html'), 'utf8');
  const bundled = await esbuild.build({
    entryPoints: [path.join(root, 'src', 'feixian', 'boot.js')],
    bundle: true, write: false, minify: true, format: 'iife', legalComments: 'inline', charset: 'utf8',
    nodePaths: [path.join(root, 'node_modules')],
    target: ['chrome109', 'edge109', 'firefox116', 'safari16.4'],
  });
  const html = shell
    .replace('<!-- FX_DATA -->', () => data.join('\n'))
    .replace('<!-- FX_APP -->', () => '<script>' + bundled.outputFiles[0].text.replace(/<\/script/gi, '<\\/script') + '</script>');
  const page = path.join(options.out, 'feixian-county.html');
  fs.writeFileSync(page, html);
  console.log(JSON.stringify({ page, bytes: fs.statSync(page).size }, null, 2));
}

async function main() {
  const options = args(process.argv);
  if (options.help) {
    console.log('node scripts/build-feixian.cjs --stage vectors|terrain|validate|page|all --input <原始数据目录> --out <输出目录> --manifest <来源清单>');
    return;
  }
  if (options.stage === 'vectors' || options.stage === 'all') {
    console.log('locking sources');
    manifest(options);
    console.log('reading OSM');
    const osm = await readOsm(osmPath);
    console.log(osm.stats, 'ways kept', osm.ways.size);
    const county = countyFrom(osm);
    console.log('county', county.name, county.areaKm2.toFixed(1), 'km2');
    const [west, south] = g.unproject(county.bbox[0], county.bbox[3]);
    const [east, north] = g.unproject(county.bbox[2], county.bbox[1]);
    const heights = await openHeights(options.input, { west, south, east, north });
    console.log('packing vectors');
    const packed = pack(osm, county, heights);
    const report = writeVectors(options, osm, county, packed);
    console.log(JSON.stringify({ tiles: report.tiles, counts: report.counts, places: report.places, heightSource: report.heightSource }, null, 2));
  }
  if (options.stage === 'terrain' || options.stage === 'all') await terrain.build(options);
  if (options.stage === 'page' || options.stage === 'all') await writePage(options);
  if (options.stage === 'validate' || options.stage === 'all') {
    console.log('validating');
    console.log(JSON.stringify(validate(options), null, 2));
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
