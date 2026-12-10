// 从 GeoNames 中国全量里裁出费县县界内的居民点。
// node scripts/feixian/clip-geonames.cjs
const fs = require('node:fs');
const path = require('node:path');
const readline = require('node:readline');
const g = require('./geometry.cjs');
const countyGeom = require('./county.cjs');

const root = path.resolve(__dirname, '..', '..');
const input = path.join(root, 'cache', 'geonames-CN.txt');
const output = path.join(root, 'cache', 'feixian-geonames.ndjson');
const indexPath = path.join(root, 'data', 'feixian', 'index.json');
const CJK = /[\u3400-\u9fff]/;
const RANK = { PPLA: 4, PPLA2: 4, PPLA3: 4, PPLA4: 3, PPL: 2, PPLF: 2, PPLL: 2, PPLX: 1 };
const BOX = { west: 117.55, south: 34.98, east: 118.30, north: 35.60 };

function chineseName(name, alternates) {
  const primary = (name || '').trim();
  if (CJK.test(primary) && primary.length <= 16 && !/[A-Za-z]/.test(primary)) return primary;
  let best = null;
  for (const part of (alternates || '').split(',')) {
    const text = part.trim();
    if (!CJK.test(text) || /[A-Za-z]/.test(text) || text.length < 2 || text.length > 12) continue;
    const score = (/[村庄屯营寨沟岭峪坡洼铺集乡]$/.test(text) ? 3 : 0) + (text.length <= 6 ? 2 : 0);
    if (!best || score > best.score || (score === best.score && text.length < best.text.length)) best = { text, score };
  }
  return best ? best.text : null;
}

async function main() {
  if (!fs.existsSync(input)) throw new Error('缺少 ' + input);
  const index = JSON.parse(fs.readFileSync(indexPath, 'utf8'));
  const county = countyGeom.prepare(index.county.ring);
  const out = fs.createWriteStream(output);
  const seen = new Set();
  let scanned = 0, inBox = 0, kept = 0, noName = 0;
  const kinds = {};
  const rl = readline.createInterface({ input: fs.createReadStream(input), crlfDelay: Infinity });
  for await (const line of rl) {
    scanned++;
    if (!line) continue;
    const col = line.split('\t');
    if (col[6] !== 'P' || RANK[col[7]] == null) continue;
    const lat = Number(col[4]), lon = Number(col[5]);
    if (lon < BOX.west || lon > BOX.east || lat < BOX.south || lat > BOX.north) continue;
    inBox++;
    const [x, z] = g.project(lon, lat);
    if (!county.contains([x, z])) continue;
    const name = chineseName(col[1], col[3]);
    if (!name) { noName++; continue; }
    const code = col[7];
    const key = name + '@' + Math.round(x / 80) + '@' + Math.round(z / 80);
    if (seen.has(key)) continue;
    seen.add(key);
    const town = code === 'PPLA4' && /[镇乡街道]$/.test(name);
    const record = {
      id: 'gn' + col[0],
      name,
      kind: town ? 'town' : code === 'PPLX' ? 'locality' : 'village',
      rank: town ? 3 : RANK[code],
      code,
      x: g.r1(x),
      z: g.r1(z),
    };
    kinds[code] = (kinds[code] || 0) + 1;
    out.write(JSON.stringify(record) + '\n');
    kept++;
  }
  await new Promise((resolve, reject) => out.end(error => error ? reject(error) : resolve()));
  console.log(JSON.stringify({ scanned, inBox, kept, noName, kinds, bytes: fs.statSync(output).size }, null, 2));
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
