// 费县全县 Copernicus GLO-30：30 米共边瓦片、县界掩膜、小空洞填补、240 米概览。
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const g = require('./geometry.cjs');
const countyGeom = require('./county.cjs');

const NODATA = -32768;
const SAMPLES = g.DEM_SAMPLES;
const STEP = g.DEM_STEP;

function gzip(bytes) {
  return zlib.gzipSync(Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes), { level: 9 });
}
function sha256(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex');
}
function save(dir, id, bytes) {
  const gz = gzip(bytes);
  fs.writeFileSync(path.join(dir, id + '.gz'), gz);
  return { id, bytes: gz.length, sha256: sha256(gz) };
}
function readI16(buf) {
  const out = new Int16Array(buf.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = buf.readInt16LE(i * 2);
  return out;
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
  if (col1 <= col0 || row1 <= row0) return { sample: () => null, nearest: () => null, window: [col0, row0, col1, row1], raster: [width, height] };
  const rasters = await image.readRasters({ window: [col0, row0, col1, row1] });
  const grid = rasters[0];
  const cols = col1 - col0, rows = row1 - row0;
  const missing = value => value == null || value === nodata || Number.isNaN(value) || value < -1000;
  function nearest(lon, lat) {
    const c = Math.round((lon - minX) / resX - col0);
    const r = Math.round((maxY - lat) / resY - row0);
    if (c < 0 || r < 0 || c > cols - 1 || r > rows - 1) return null;
    const value = grid[r * cols + c];
    return missing(value) ? null : value;
  }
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
  return { sample, nearest, window: [col0, row0, col1, row1], raster: [width, height] };
}

function countyMask(ring, bbox) {
  const pad = STEP * 2;
  const originX = Math.floor((bbox[0] - pad) / STEP) * STEP;
  const originZ = Math.floor((bbox[1] - pad) / STEP) * STEP;
  const cols = Math.ceil((bbox[2] + pad - originX) / STEP) + 1;
  const rows = Math.ceil((bbox[3] + pad - originZ) / STEP) + 1;
  const mask = new Uint8Array(cols * rows);
  for (let r = 0; r < rows; r++) {
    const z = originZ + r * STEP;
    const hits = [];
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i], b = ring[(i + 1) % ring.length];
      if ((a[1] > z) === (b[1] > z)) continue;
      hits.push(a[0] + (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]));
    }
    hits.sort((p, q) => p - q);
    for (let k = 0; k + 1 < hits.length; k += 2) {
      const c0 = Math.max(0, Math.ceil((hits[k] - originX) / STEP));
      const c1 = Math.min(cols - 1, Math.floor((hits[k + 1] - originX) / STEP));
      for (let c = c0; c <= c1; c++) mask[r * cols + c] = 1;
    }
  }
  let raw = 0;
  for (const value of mask) raw += value;
  const dilated = new Uint8Array(mask);
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    if (!mask[r * cols + c]) continue;
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      const rr = r + dz, cc = c + dx;
      if (rr >= 0 && cc >= 0 && rr < rows && cc < cols) dilated[rr * cols + cc] = 1;
    }
  }
  function inside(x, z) {
    const c = Math.round((x - originX) / STEP);
    const r = Math.round((z - originZ) / STEP);
    if (c < 0 || r < 0 || c >= cols || r >= rows) return false;
    return dilated[r * cols + c] === 1;
  }
  return { inside, rawKm2: raw * STEP * STEP / 1e6, cols, rows };
}

function fillSmallHoles(heights, inside) {
  let filled = 0;
  for (let pass = 0; pass < 6; pass++) {
    const next = new Int16Array(heights);
    let changed = 0;
    for (let row = 1; row < SAMPLES - 1; row++) for (let col = 1; col < SAMPLES - 1; col++) {
      const i = row * SAMPLES + col;
      if (heights[i] !== NODATA || !inside[i]) continue;
      const neighbors = [heights[i - 1], heights[i + 1], heights[i - SAMPLES], heights[i + SAMPLES]];
      const valid = neighbors.filter(value => value !== NODATA);
      if (valid.length < 2) continue;
      const mean = valid.reduce((sum, value) => sum + value, 0) / valid.length;
      next[i] = Math.max(-32767, Math.min(32767, Math.round(mean)));
      changed++;
    }
    if (!changed) break;
    heights.set(next);
    filled += changed;
  }
  return filled;
}

function gridFor(sample, inside, tx, tz) {
  const heights = new Int16Array(SAMPLES * SAMPLES);
  const mask = new Uint8Array(SAMPLES * SAMPLES);
  let sourced = 0;
  for (let row = 0; row < SAMPLES; row++) for (let col = 0; col < SAMPLES; col++) {
    const x = tx * g.TILE + col * STEP;
    const z = tz * g.TILE + row * STEP;
    const i = row * SAMPLES + col;
    if (!inside(x, z)) { heights[i] = NODATA; continue; }
    mask[i] = 1;
    const [lon, lat] = g.unproject(x, z);
    const value = sample(lon, lat);
    if (value == null || !Number.isFinite(value)) heights[i] = NODATA;
    else {
      heights[i] = Math.max(-32767, Math.min(32767, Math.round(value)));
      sourced++;
    }
  }
  const filled = fillSmallHoles(heights, mask);
  let min = Infinity, max = -Infinity, holes = 0;
  let high = null;
  for (let row = 0; row < SAMPLES; row++) for (let col = 0; col < SAMPLES; col++) {
    const i = row * SAMPLES + col;
    const value = heights[i];
    if (!mask[i]) continue;
    if (value === NODATA) { holes++; continue; }
    if (value < min) min = value;
    if (value > max) {
      max = value;
      high = { x: tx * g.TILE + col * STEP, z: tz * g.TILE + row * STEP, elevation: value };
    }
  }
  return { heights, min: Number.isFinite(min) ? min : 0, max: Number.isFinite(max) ? max : 0, holes, filled, sourced, mask, high };
}

function seamError(tiles) {
  let worst = 0, checked = 0;
  const byId = new Map(tiles.map(tile => [tile.key, tile]));
  for (const tile of tiles) {
    const east = byId.get(g.tileKey(tile.tx + 1, tile.tz));
    const south = byId.get(g.tileKey(tile.tx, tile.tz + 1));
    if (east) {
      checked++;
      for (let row = 0; row < SAMPLES; row++) worst = Math.max(worst, Math.abs(tile.heights[row * SAMPLES + SAMPLES - 1] - east.heights[row * SAMPLES]));
    }
    if (south) {
      checked++;
      for (let col = 0; col < SAMPLES; col++) worst = Math.max(worst, Math.abs(tile.heights[(SAMPLES - 1) * SAMPLES + col] - south.heights[col]));
    }
  }
  return { worst, checked };
}

function overviewFrom(tiles) {
  const stride = 8;
  const minTx = Math.min(...tiles.map(tile => tile.tx));
  const maxTx = Math.max(...tiles.map(tile => tile.tx));
  const minTz = Math.min(...tiles.map(tile => tile.tz));
  const maxTz = Math.max(...tiles.map(tile => tile.tz));
  const tilesX = maxTx - minTx + 1, tilesZ = maxTz - minTz + 1;
  const cols = tilesX * stride + 1, rows = tilesZ * stride + 1;
  const heights = new Int16Array(cols * rows);
  heights.fill(NODATA);
  for (const tile of tiles) {
    for (let r = 0; r <= stride; r++) for (let c = 0; c <= stride; c++) {
      const row = (tile.tz - minTz) * stride + r;
      const col = (tile.tx - minTx) * stride + c;
      heights[row * cols + col] = tile.heights[(r * stride) * SAMPLES + c * stride];
    }
  }
  const values = [];
  for (const value of heights) if (value !== NODATA) values.push(value);
  values.sort((a, b) => a - b);
  const fallback = values.length ? values[Math.floor(values.length / 2)] : 80;
  return {
    bounds: [minTx * g.TILE, minTz * g.TILE, (maxTx + 1) * g.TILE, (maxTz + 1) * g.TILE],
    step: STEP * stride,
    cols,
    rows,
    heights,
    fallback,
  };
}

function sampleError(tiles, dem) {
  let seed = 1;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const quant = [], resample = [];
  const picks = tiles.filter(tile => tile.sourced > 100);
  for (let n = 0; n < 400; n++) {
    const tile = picks[Math.floor(rnd() * picks.length)];
    if (!tile) break;
    const row = 1 + Math.floor(rnd() * (SAMPLES - 2));
    const col = 1 + Math.floor(rnd() * (SAMPLES - 2));
    const i = row * SAMPLES + col;
    if (!tile.mask[i] || tile.heights[i] === NODATA) continue;
    const x = tile.tx * g.TILE + col * STEP;
    const z = tile.tz * g.TILE + row * STEP;
    const [lon, lat] = g.unproject(x, z);
    const bilinear = dem.sample(lon, lat);
    const nearest = dem.nearest(lon, lat);
    if (bilinear != null) quant.push(Math.abs(tile.heights[i] - bilinear));
    if (nearest != null) resample.push(Math.abs(tile.heights[i] - nearest));
  }
  const stats = list => list.length ? { count: list.length, max: Math.round(Math.max(...list) * 100) / 100, mean: Math.round(list.reduce((sum, value) => sum + value, 0) / list.length * 100) / 100 } : { count: 0, max: null, mean: null };
  return { quantization: stats(quant), resample: stats(resample) };
}

function emptyLayers(dir, key) {
  return {
    buildings: save(dir, 'fx-' + key + '-buildings', '[]'),
    roads: save(dir, 'fx-' + key + '-roads', '[]'),
    lanes: save(dir, 'fx-' + key + '-lanes', '[]'),
    water: save(dir, 'fx-' + key + '-water', '[]'),
  };
}

async function build(options) {
  const indexPath = path.join(options.out, 'index.json');
  const index = JSON.parse(fs.readFileSync(indexPath, 'utf8'));
  const county = countyGeom.prepare(index.county.ring);
  const [west, north] = g.unproject(county.bbox[0], county.bbox[1]);
  const [east, south] = g.unproject(county.bbox[2], county.bbox[3]);
  const bounds = { west: west - 0.02, south: south - 0.02, east: east + 0.02, north: north + 0.02 };
  const westFile = path.join(options.input, 'copernicus-glo30-N35-E117.tif');
  const eastFile = path.join(options.input, 'copernicus-glo30-N35-E118.tif');
  if (!fs.existsSync(westFile) || !fs.existsSync(eastFile)) throw new Error('缺少全县 DEM');
  console.log('reading DEM');
  const westDem = await openDem(westFile, bounds);
  const eastDem = await openDem(eastFile, bounds);
  const dem = {
    sample: (lon, lat) => westDem.sample(lon, lat) ?? eastDem.sample(lon, lat),
    nearest: (lon, lat) => westDem.nearest(lon, lat) ?? eastDem.nearest(lon, lat),
  };
  const mask = countyMask(index.county.ring, county.bbox);
  if (Math.abs(mask.rawKm2 - index.county.areaKm2) / index.county.areaKm2 > 0.02) throw new Error('县界掩膜面积偏差过大 ' + mask.rawKm2.toFixed(1));
  const payloadDir = path.join(options.out, 'payloads');
  const byKey = new Map(index.tiles.map(tile => [tile.id, tile]));
  const tx0 = Math.floor(county.bbox[0] / g.TILE) - 1;
  const tx1 = Math.floor(county.bbox[2] / g.TILE) + 1;
  const tz0 = Math.floor(county.bbox[1] / g.TILE) - 1;
  const tz1 = Math.floor(county.bbox[3] / g.TILE) + 1;
  const wanted = [];
  for (let tx = tx0; tx <= tx1; tx++) for (let tz = tz0; tz <= tz1; tz++) {
    let hit = byKey.has(g.tileKey(tx, tz));
    if (!hit) {
      for (let row = 0; row < SAMPLES && !hit; row += 8) for (let col = 0; col < SAMPLES && !hit; col += 8) {
        if (mask.inside(tx * g.TILE + col * STEP, tz * g.TILE + row * STEP)) hit = true;
      }
    }
    if (hit) wanted.push([tx, tz]);
  }
  console.log('terrain tiles', wanted.length);
  const built = [];
  let filled = 0, holes = 0, min = Infinity, max = -Infinity;
  let highest = null;
  for (const [tx, tz] of wanted) {
    const grid = gridFor(dem.sample, mask.inside, tx, tz);
    if (!grid.sourced && !grid.filled && !byKey.has(g.tileKey(tx, tz))) continue;
    const key = g.tileKey(tx, tz);
    built.push({ key, tx, tz, heights: grid.heights, min: grid.min, max: grid.max, holes: grid.holes, filled: grid.filled, sourced: grid.sourced, mask: grid.mask, high: grid.high });
    filled += grid.filled;
    holes += grid.holes;
    if (grid.sourced || grid.filled) {
      min = Math.min(min, grid.min);
      max = Math.max(max, grid.max);
    }
    if (grid.high && (!highest || grid.high.elevation > highest.elevation)) highest = { ...grid.high, tile: key };
  }
  const seam = seamError(built);
  if (seam.worst !== 0) throw new Error('相邻地形瓦片接缝不为 0：' + seam.worst);
  const error = sampleError(built, dem);
  if (error.quantization.max != null && error.quantization.max > 0.51) throw new Error('量化误差过大 ' + error.quantization.max);
  const overview = overviewFrom(built);
  const overviewLayer = save(payloadDir, 'fx-overview-terrain', Buffer.from(overview.heights.buffer));
  for (const tile of built) {
    const layer = save(payloadDir, 'fx-' + tile.key + '-terrain', Buffer.from(tile.heights.buffer));
    let record = byKey.get(tile.key);
    if (!record) {
      const bounds = g.tileBox(tile.tx, tile.tz);
      record = { id: tile.key, tx: tile.tx, tz: tile.tz, bounds, contentBounds: bounds.map(g.r1), counts: { buildings: 0, roads: 0, lanes: 0, water: 0 }, layers: emptyLayers(payloadDir, tile.key) };
      index.tiles.push(record);
      byKey.set(tile.key, record);
    }
    record.elevation = [tile.min, tile.max];
    record.layers.terrain = layer;
  }
  index.tiles.sort((a, b) => a.tx - b.tx || a.tz - b.tz);
  index.stage = 'terrain';
  index.terrain = {
    step: STEP,
    samples: SAMPLES,
    nodata: NODATA,
    vertical: 'EGM2008',
    fallback: overview.fallback,
    min,
    max,
    lod: [1, 8],
    overview: { bounds: overview.bounds, step: overview.step, cols: overview.cols, rows: overview.rows, layer: overviewLayer },
  };
  fs.writeFileSync(indexPath, JSON.stringify(index));
  const feicheng = index.places.find(place => place.name.includes('费城'));
  let feichengElevation = null;
  if (feicheng) {
    const tx = Math.floor(feicheng.x / g.TILE), tz = Math.floor(feicheng.z / g.TILE);
    const tile = built.find(item => item.tx === tx && item.tz === tz);
    if (tile) {
      const col = Math.round((feicheng.x - tx * g.TILE) / STEP);
      const row = Math.round((feicheng.z - tz * g.TILE) / STEP);
      const value = tile.heights[row * SAMPLES + col];
      feichengElevation = value === NODATA ? null : value;
    }
  }
  const terrainReport = {
    vertical: 'EGM2008',
    tiles: built.length,
    maskKm2: Math.round(mask.rawKm2 * 10) / 10,
    elevation: [min, max],
    filled,
    holes,
    seamMeters: seam.worst,
    seamEdges: seam.checked,
    error,
    highest,
    feichengElevation,
    overview: { step: overview.step, cols: overview.cols, rows: overview.rows, bytes: overviewLayer.bytes },
    windows: { E117: westDem.window, E118: eastDem.window },
  };
  const reportPath = path.join(options.out, 'report.json');
  const report = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
  report.stage = 'terrain';
  report.terrain = terrainReport;
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));
  console.log(JSON.stringify(terrainReport, null, 2));
  return terrainReport;
}

function check(options, index, problems) {
  if (!index.terrain || index.terrain.step !== STEP || index.terrain.samples !== SAMPLES || index.terrain.nodata !== NODATA) {
    problems.push('缺少地形索引');
    return;
  }
  if (index.terrain.vertical !== 'EGM2008') problems.push('地形垂直基准不是 EGM2008');
  const tiles = [];
  for (const tile of index.tiles) {
    const meta = tile.layers && tile.layers.terrain;
    if (!meta) { problems.push('瓦片缺少地形 ' + tile.id); continue; }
    const file = path.join(options.out, 'payloads', meta.id + '.gz');
    if (!fs.existsSync(file)) { problems.push('缺少地形载荷 ' + meta.id); continue; }
    const gz = fs.readFileSync(file);
    if (crypto.createHash('sha256').update(gz).digest('hex') !== meta.sha256) problems.push('地形校验和不符 ' + meta.id);
    const raw = zlib.gunzipSync(gz);
    if (raw.length !== SAMPLES * SAMPLES * 2) problems.push('地形尺寸不符 ' + meta.id);
    else tiles.push({ key: tile.id, tx: tile.tx, tz: tile.tz, heights: readI16(raw) });
  }
  const seam = seamError(tiles);
  if (seam.worst !== 0) problems.push('地形接缝 ' + seam.worst + ' 米');
  const overview = index.terrain.overview;
  if (!overview) problems.push('缺少全县概览地形');
  else {
    const file = path.join(options.out, 'payloads', overview.layer.id + '.gz');
    if (!fs.existsSync(file)) problems.push('缺少概览地形');
    else {
      const raw = zlib.gunzipSync(fs.readFileSync(file));
      if (raw.length !== overview.cols * overview.rows * 2) problems.push('概览地形尺寸不符');
    }
  }
}

module.exports = { build, check };
