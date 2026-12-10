import * as T from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { gunzipSync, strFromU8 } from 'three/addons/libs/fflate.module.js';
import { buildWaterBodies, prepareLines } from './town.js';
import { createCountyLod } from './lod.js';
import { createSky } from '../sky.js';
import { installSunShadows } from '../sun-shadows.js';
import { createNightShow } from '../night-show.js';
import { estuaryBirds } from '../estuary-flyways.js';
import { riverTraffic } from '../shanghai/traffic.js';
import { landLight } from '../hangzhou/horizon.js';
import { createLandmarkEnvironment } from '../landmark-day-environment.js';
import { placeFeixianLandmarks } from './landmarks.js';
import { installTrees } from '../landscape-trees.js';
import { canopy as canopyEncoded, twig as twigEncoded } from '../landscape-pack.json';

const failedOnce = new Set();

export async function mountFeixian(options = {}) {
const view = options.view;
const labels = options.labels;
const statusEl = options.status;
const metricsEl = options.metrics;
const retryEl = options.retry;
const breakId = options.breakId ?? new URLSearchParams(location.search).get('break');
const cancelled = () => options.cancelled?.() === true;
function setStatus(text) { if (statusEl) statusEl.textContent = text; }
function b64(text) {
  const bin = atob(text);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
const cache = { bytes: 0, peak: 0 };
function inflate(id) {
  if (breakId && id === breakId && !failedOnce.has(id)) {
    failedOnce.add(id);
    throw new Error('样例故障 ' + id);
  }
  const el = document.getElementById(id);
  if (!el) throw new Error('缺少载荷 ' + id);
  const raw = gunzipSync(b64(el.textContent.trim()));
  cache.bytes += raw.byteLength;
  cache.peak = Math.max(cache.peak, cache.bytes);
  return raw;
}
function jsonPayload(id) {
  return JSON.parse(strFromU8(inflate(id)));
}
function readI16(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out = new Int16Array(bytes.byteLength / 2);
  for (let i = 0; i < out.length; i++) out[i] = view.getInt16(i * 2, true);
  return out;
}

const index = JSON.parse(document.getElementById('fx-index').textContent);
const ring = index.county.ring;
let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
for (const p of ring) {
  minX = Math.min(minX, p[0]); minZ = Math.min(minZ, p[1]);
  maxX = Math.max(maxX, p[0]); maxZ = Math.max(maxZ, p[1]);
}
const center = new T.Vector3((minX + maxX) / 2, 0, (minZ + maxZ) / 2);
const span = Math.max(maxX - minX, maxZ - minZ);
const seat = index.places.find(place => place.name.includes('费城')) || index.places[0];
const townCenter = (index.closeup && index.closeup.center) || [seat.x, seat.z];

function poiCategory(kind) {
  if (kind === 'station' || kind === 'halt' || kind === 'bus_station') return 'poi-transit';
  if (kind === 'hospital' || kind === 'clinic') return 'poi-medical';
  if (kind === 'school' || kind === 'kindergarten' || kind === 'university' || kind === 'college' || kind === 'library') return 'poi-edu';
  if (kind === 'supermarket' || kind === 'mall' || kind === 'marketplace' || kind === 'restaurant') return 'poi-shop';
  if (kind === 'fuel') return 'poi-auto';
  if (kind === 'townhall' || kind === 'government' || kind === 'courthouse' || kind === 'police' || kind === 'fire_station' || kind === 'community_centre') return 'poi-gov';
  if (kind === 'attraction' || kind === 'museum' || kind === 'park' || kind === 'nature_reserve' || kind === 'peak' || kind === 'memorial' || kind === 'monument' || kind === 'place_of_worship' || kind === 'stadium') return 'poi-scenic';
  return 'poi-place';
}
const labelNodes = index.places.map(place => {
  const el = document.createElement('div');
  el.className = 'place-label rank-' + place.rank + ' ' + poiCategory(place.kind);
  el.textContent = place.name;
  labels.append(el);
  return { ...place, el, anchor: new T.Vector3() };
});

await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
if (cancelled()) return null;
const canvas = options.canvas || document.createElement('canvas');
if (!canvas.isConnected) view.append(canvas);
const renderer = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.5));
renderer.outputColorSpace = T.SRGBColorSpace;
renderer.toneMapping = T.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.96;
if (renderer.domElement.parentElement !== view) view.append(renderer.domElement);
const scene = new T.Scene();
scene.background = new T.Color('#c3d9d7');
scene.fog = new T.FogExp2('#9bbbc4', 0.000033);
const camera = new T.PerspectiveCamera(48, 1, 2, span * 8);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.screenSpacePanning = false;
controls.zoomToCursor = true;
controls.mouseButtons.LEFT = T.MOUSE.PAN;
controls.mouseButtons.RIGHT = T.MOUSE.ROTATE;
controls.mouseButtons.MIDDLE = T.MOUSE.DOLLY;
controls.maxPolarAngle = Math.PI * 0.48;
controls.minDistance = 40;
controls.maxDistance = 40000;
controls.target.copy(center);
const hemi = new T.HemisphereLight('#f2f8f5', '#bdb397', 1.65);
const sun = new T.DirectionalLight('#fff2ce', 2.22);
sun.position.set(-3700, 5100, 2300);
scene.add(hemi, sun);
const sky = createSky(T, scene);
const roadGroup = new T.Group();
roadGroup.name = 'roads';
scene.add(roadGroup);
const buildingGroup = new T.Group();
buildingGroup.name = 'buildings';
scene.add(buildingGroup);
const treeGroup = new T.Group();
treeGroup.name = 'trees';
scene.add(treeGroup);
const landmarkGroup = new T.Group();
landmarkGroup.name = 'landmarks';
scene.add(landmarkGroup);

function roadSurface() {
  return new T.ShaderMaterial({
    side: T.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
    vertexShader: 'attribute vec3 lane;varying vec3 vLane,vWhere;void main(){vLane=lane;vec3 p=position;p.y+=lane.z*.55;vWhere=p;gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);}',
    fragmentShader: `varying vec3 vLane,vWhere;
      void main(){
        float rank=vLane.z;
        float hw=smoothstep(.90,.96,rank);
        float nat=smoothstep(.74,.82,rank)*(1.-hw);
        float art=smoothstep(.56,.64,rank)*(1.-smoothstep(.74,.82,rank));
        float col=smoothstep(.40,.48,rank)*(1.-smoothstep(.56,.64,rank));
        float branch=smoothstep(.28,.34,rank)*(1.-smoothstep(.40,.48,rank));
        float street=smoothstep(.12,.20,rank)*(1.-smoothstep(.28,.34,rank));
        float path=1.-smoothstep(.12,.20,rank);
        vec3 paving=vec3(1.00,.624,.184)*hw+vec3(.941,.769,.227)*nat+vec3(1.00,.878,.478)*art+vec3(1.00,.953,.788)*col+vec3(.992,.976,.925)*branch+vec3(.961,.961,.949)*street+vec3(.894,.875,.843)*path;
        float edge=smoothstep(.72,.94,abs(vLane.x));
        vec3 casing=mix(vec3(.74,.73,.70),vec3(.78,.40,.08),clamp(hw+nat*.85+art*.35,0.,1.));
        vec3 c=mix(paving,casing,edge*(.55+.40*hw));
        float dash=(1.-smoothstep(.012,.04+fwidth(vLane.x),abs(vLane.x)))*step(.42,fract(vLane.y/18.));
        float nearDash=1.-smoothstep(220.,900.,distance(cameraPosition,vWhere));
        c=mix(c,vec3(1.),dash*hw*nearDash*.9);
        c=mix(c,vec3(.98,.96,.86),dash*nat*nearDash*.55);
        gl_FragColor=vec4(c,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}
const materials = {
  ground: new T.ShaderMaterial({
    side: T.DoubleSide,
    vertexShader: 'varying vec3 w,n;void main(){n=normal;vec4 world=modelMatrix*vec4(position,1.);w=world.xyz;gl_Position=projectionMatrix*viewMatrix*world;}',
    fragmentShader: `varying vec3 w,n;
      ${landLight}
      void main(){
        vec3 normal=normalize(n);
        if(normal.y<0.)normal=-normal;
        float slope=1.-clamp(normal.y,0.,1.);
        float basin=noise2(w.xz*.0067);
        float mosaic=noise2(w.xz*.022+vec2(basin,-basin)*1.9);
        float forestFine=noise2(w.xz*.086+basin*1.9);
        vec3 shadowGreen=vec3(.016,.061,.042),sunGreen=vec3(.116,.227,.092);
        vec3 forestColor=mix(shadowGreen,sunGreen,clamp(.18+.43*basin+.27*mosaic+.21*forestFine+.13*normal.x,0.,1.));
        forestColor*=.83+.20*mosaic+.12*forestFine;
        vec3 grasses=mix(vec3(.215,.315,.153),vec3(.37,.435,.223),basin*.53+mosaic*.47);
        vec3 field=mix(vec3(.250,.270,.200),grasses,.72);
        float wood=max(smoothstep(95.,170.,w.y),smoothstep(.22,.48,slope));
        vec3 real=mix(field,forestColor,clamp(wood,0.,.92));
        float grit=noise2(w.xz*.24);
        vec3 stone=mix(vec3(.123,.109,.083),vec3(.46,.424,.326),smoothstep(.033,.39,grit));
        vec3 granite=mix(vec3(.215,.237,.204),vec3(.38,.36,.293),basin*.67+forestFine*.33);
        real=mix(real,mix(granite,stone,smoothstep(.45,.75,slope)),smoothstep(.34,.62,slope)*smoothstep(140.,320.,w.y));
        vec3 c=litTerrain(w,normal,real,0.,wood*.85,1.,1.,0.,0.);
        gl_FragColor=vec4(c,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }),
  road: roadSurface(),
  lane: roadSurface(),
  mark: new T.MeshBasicMaterial({ color: new T.Color().setRGB(1, 1, 1), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 }),
  water: new T.ShaderMaterial({
    side: T.DoubleSide,
    polygonOffset: true, polygonOffsetFactor: -8, polygonOffsetUnits: -8,
    uniforms: { time: { value: 0 } },
    vertexShader: `attribute float waterKind;uniform float time;varying vec3 w;varying float wk;
      void main(){
        wk=waterKind;vec4 local=vec4(position,1.);vec3 world0=(modelMatrix*local).xyz;
        float lake=1.-step(.4,abs(waterKind-1.)),still=step(1.6,waterKind);
        vec2 p=world0.xz;
        if(lake>.5)p=mat2(.76,-.65,.65,.76)*p*1.32;
        if(still>.5)p=mat2(.94,.34,-.34,.94)*p*1.55;
        float t=time*mix(1.,.69,lake)*mix(1.,.49,still);
        vec2 flow=mix(vec2(.83,.55),vec2(.31,-.95),lake);float u=dot(flow,p),crossing=dot(vec2(-flow.y,flow.x),p);
        float group=.35+.65*pow(.5+.5*cos(u*.0051-t*.41+.71*sin(crossing*.009)),4.);
        float surge=(sin(u*.027-t*1.23+.62*sin(crossing*.011))+.30*sin(crossing*.048+t*.88))*group;
        local.y+=mix(.56,.16,lake)*surge;
        vec4 world=modelMatrix*local;w=world.xyz;gl_Position=projectionMatrix*viewMatrix*world;
      }`,
    fragmentShader: `varying vec3 w;varying float wk;uniform float time;
      float hash(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
      float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),mix(hash(i+vec2(0.,1.)),hash(i+vec2(1.,1.)),f.x),f.y);}
      float resolved(float phase){float footprint=fwidth(phase);return cos(phase)*(1.-smoothstep(.95,3.14,footprint));}
      void main(){
        float regime=wk,lake=1.-step(.4,abs(regime-1.)),still=step(1.6,regime);
        vec2 p=w.xz;
        if(lake>.5)p=mat2(.76,-.65,.65,.76)*p*1.32;
        if(still>.5)p=mat2(.94,.34,-.34,.94)*p*1.55;
        float t=time*mix(1.,.69,lake)*mix(1.,.49,still);
        float front=dot(p,vec2(.74,.67)),across=dot(p,vec2(-.67,.74));
        vec2 stream=p-vec2(1.7,.72)*t;
        float curl=noise(stream*.010),eddy=noise(stream*.031+vec2(t*.02,19.));
        float patchiness=noise(vec2(front*.011-t*.044,across*.027));
        float packet=smoothstep(.46,.75,patchiness)*(.34+.66*pow(.5+.5*cos(front*.011-t*.48+curl*8.),3.));
        float longFlow=resolved(front*.143-t*1.57+(curl-.5)*11.5+eddy*2.5);
        float crossFlow=resolved(dot(p,vec2(-.56,.81))*.27-t*1.33+eddy*5.9+curl*3.3);
        float ripples=resolved(front*.73-t*2.57+eddy*8.3+3.7*noise(stream*.078));
        float capillary=resolved(across*.55+t*2.4+9.1*noise(stream*.064));
        vec2 facets=vec2(noise(stream*.093+vec2(4.,18.)),noise(stream*.089))-vec2(.5);
        float chop=1.-smoothstep(.55,2.8,fwidth(front)*.13);
        float swell=.064+.102*packet;
        vec2 slopes=vec2(.64*longFlow+.56*crossFlow,.78*longFlow-.47*crossFlow)*swell;
        slopes+=(vec2(ripples+.66*capillary,capillary-.54*ripples)*.061+facets*.19)*chop*(.62+.41*eddy);
        slopes*=1.-.30*lake-.53*still;
        vec3 N=normalize(vec3(slopes.x,1.,slopes.y));
        vec3 eye=normalize(cameraPosition-w);
        float fresnel=.22+.55*pow(1.-max(dot(eye,N),0.),2.);
        float sediment=.11+.38*noise(vec2(front*.0017,across*.0041)+curl);
        vec3 deep=mix(vec3(.017,.103,.126),vec3(.080,.176,.123),sediment);
        deep=mix(deep,vec3(.030,.119,.111),lake);
        deep=mix(deep,vec3(.047,.103,.065),still);
        vec3 skyGlow=vec3(.24,.38,.41);
        float sun=pow(max(dot(reflect(normalize(vec3(.61,-.64,-.45)),N),eye),0.),80.);
        float crest=smoothstep(.61,.93,longFlow*.45+crossFlow*.32+ripples*.23)*packet*smoothstep(.36,.70,eddy);
        vec3 c=mix(deep,skyGlow,clamp(fresnel,0.,.89))+sun*vec3(.39,.32,.21);
        c+=vec3(.068,.095,.076)*crest;
        gl_FragColor=vec4(c,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }),
};
const roadWidth = { motorway: 22, trunk: 16, primary: 13, secondary: 10, tertiary: 8, motorway_link: 8, trunk_link: 7, primary_link: 6, secondary_link: 5.4, tertiary_link: 5.4, unclassified: 5, residential: 5.8, living_street: 4, service: 3.8, pedestrian: 4, path: 2.3, footway: 2.2, cycleway: 2.7, track: 3.2, rail: 4, river: 26, stream: 7, canal: 12 };
function roadRank(kind) {
  const name = kind || '';
  if (name === 'motorway' || name === 'motorway_link') return 1;
  if (name === 'trunk' || name === 'trunk_link') return 0.82;
  if (name === 'primary' || name === 'primary_link') return 0.64;
  if (name === 'secondary' || name === 'secondary_link') return 0.48;
  if (name === 'tertiary' || name === 'tertiary_link') return 0.34;
  if (/footway|path|pedestrian|cycleway|steps|track/.test(name)) return 0.08;
  return 0.2;
}

function ribbon(lines, widthOf, yOf, material, order, kindValue) {
  const heightAt = typeof yOf === 'function' ? yOf : () => yOf;
  const pos = [], idx = [], lane = [];
  for (const line of lines) {
    const pts = line.points;
    if (!pts || pts.length < 2) continue;
    const width = widthOf(line);
    const major = roadRank(line.kind);
    const base = pos.length / 3;
    let along = 0;
    for (let i = 0; i < pts.length; i++) {
      const prev = pts[Math.max(0, i - 1)], next = pts[Math.min(pts.length - 1, i + 1)];
      let dx = next[0] - prev[0], dz = next[1] - prev[1];
      const len = Math.hypot(dx, dz) || 1;
      dx /= len; dz /= len;
      if (i > 0) along += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
      const y = pts[i].length > 2 ? pts[i][2] : heightAt(pts[i][0], pts[i][1]);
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
  if (kindValue != null) geo.setAttribute('waterKind', new T.Float32BufferAttribute(new Float32Array(pos.length / 3).fill(kindValue), 1));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const mesh = new T.Mesh(geo, material);
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  mesh.renderOrder = order;
  scene.add(mesh);
  return mesh;
}

const terrainMeta = index.terrain;
const terrainNodata = terrainMeta ? terrainMeta.nodata : -32768;
const terrainTiles = [];
const terrainByKey = new Map();
const terrainGroup = new T.Group();
scene.add(terrainGroup);
let overviewGrid = null;
function sampleGrid(heights, cols, c, r) {
  const rows = heights.length / cols;
  if (c < 0 || r < 0 || c > cols - 1 || r > rows - 1) return null;
  const c0 = Math.floor(c), r0 = Math.floor(r);
  const c1 = Math.min(c0 + 1, cols - 1), r1 = Math.min(r0 + 1, rows - 1);
  const v = (cc, rr) => heights[rr * cols + cc];
  const a = v(c0, r0), b = v(c1, r0), d = v(c0, r1), e = v(c1, r1);
  if ([a, b, d, e].some(n => n === terrainNodata)) return null;
  const u = c - c0, w = r - r0;
  return (a * (1 - u) + b * u) * (1 - w) + (d * (1 - u) + e * u) * w;
}
function terrainAt(x, z) {
  const tx = Math.floor(x / index.tileSize), tz = Math.floor(z / index.tileSize);
  const tile = terrainByKey.get(tx + '_' + tz);
  if (tile) {
    const box = tile.meta.bounds;
    const height = sampleGrid(tile.heights, terrainMeta.samples, (x - box[0]) / terrainMeta.step, (z - box[1]) / terrainMeta.step);
    if (height != null) return height;
  }
  if (overviewGrid) {
    const box = overviewGrid.bounds;
    const height = sampleGrid(overviewGrid.heights, overviewGrid.cols, (x - box[0]) / overviewGrid.step, (z - box[1]) / overviewGrid.step);
    if (height != null) return height;
  }
  return terrainMeta ? terrainMeta.fallback : 0;
}
function terrainMesh(tile, stride, skirts) {
  const samples = terrainMeta.samples;
  const step = terrainMeta.step;
  const heights = tile.heights;
  const originX = tile.meta.bounds[0], originZ = tile.meta.bounds[1];
  const pos = [], idx = [];
  const vert = new Int32Array(samples * samples).fill(-1);
  for (let r = 0; r < samples; r += stride) for (let c = 0; c < samples; c += stride) {
    const h = heights[r * samples + c];
    if (h === terrainNodata) continue;
    vert[r * samples + c] = pos.length / 3;
    pos.push(originX + c * step, h, originZ + r * step);
  }
  for (let r = 0; r + stride < samples; r += stride) for (let c = 0; c + stride < samples; c += stride) {
    const a = vert[r * samples + c], b = vert[r * samples + c + stride], d = vert[(r + stride) * samples + c], e = vert[(r + stride) * samples + c + stride];
    if (a < 0 || b < 0 || d < 0 || e < 0) continue;
    idx.push(a, d, b, b, d, e);
  }
  function hang(cells) {
    let top0 = -1, skirt0 = -1;
    for (const [r, c] of cells) {
      const top = vert[r * samples + c];
      if (top < 0) { top0 = -1; continue; }
      const skirt = pos.length / 3;
      pos.push(pos[top * 3], pos[top * 3 + 1] - 160, pos[top * 3 + 2]);
      if (top0 >= 0) idx.push(top0, skirt0, top, skirt0, skirt, top);
      top0 = top;
      skirt0 = skirt;
    }
  }
  const edge = [];
  if (skirts) {
    if (skirts.north) { edge.length = 0; for (let c = 0; c < samples; c += stride) edge.push([0, c]); hang(edge); }
    if (skirts.south) { edge.length = 0; for (let c = 0; c < samples; c += stride) edge.push([samples - 1, c]); hang(edge); }
    if (skirts.west) { edge.length = 0; for (let r = 0; r < samples; r += stride) edge.push([r, 0]); hang(edge); }
    if (skirts.east) { edge.length = 0; for (let r = 0; r < samples; r += stride) edge.push([r, samples - 1]); hang(edge); }
  }
  if (!idx.length) return null;
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const mesh = new T.Mesh(geo, materials.ground);
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  mesh.renderOrder = 0;
  return mesh;
}
function tileDistance(tile) {
  const box = tile.meta.bounds;
  const y0 = tile.meta.elevation[0], y1 = tile.meta.elevation[1];
  const dx = Math.max(box[0] - camera.position.x, 0, camera.position.x - box[2]);
  const dz = Math.max(box[1] - camera.position.z, 0, camera.position.z - box[3]);
  const dy = Math.max(y0 - camera.position.y, 0, camera.position.y - y1);
  return Math.hypot(dx, dy, dz);
}
function refreshTerrain(force) {
  if (!terrainTiles.length) return;
  let changed = false;
  for (const tile of terrainTiles) {
    const dist = tileDistance(tile);
    const band = tile.band === 'near' ? (dist < 8800 ? 'near' : 'far') : (dist < 7200 ? 'near' : 'far');
    if (band !== tile.band) { tile.band = band; changed = true; }
  }
  if (!changed && !force) return;
  for (const tile of terrainTiles) {
    const skirts = tile.band === 'near' ? {
      west: terrainByKey.get((tile.meta.tx - 1) + '_' + tile.meta.tz)?.band === 'far',
      east: terrainByKey.get((tile.meta.tx + 1) + '_' + tile.meta.tz)?.band === 'far',
      north: terrainByKey.get(tile.meta.tx + '_' + (tile.meta.tz - 1))?.band === 'far',
      south: terrainByKey.get(tile.meta.tx + '_' + (tile.meta.tz + 1))?.band === 'far',
    } : null;
    const key = tile.band + (skirts ? [skirts.west, skirts.east, skirts.north, skirts.south].join('') : '');
    if (tile.meshKey === key) continue;
    if (tile.mesh) { tile.mesh.geometry.dispose(); terrainGroup.remove(tile.mesh); }
    tile.mesh = terrainMesh(tile, tile.band === 'near' ? 1 : 8, skirts);
    tile.meshKey = key;
    if (tile.mesh) terrainGroup.add(tile.mesh);
  }
}
function addGround() {
  if (terrainMeta && terrainMeta.overview) {
    overviewGrid = { ...terrainMeta.overview, heights: readI16(inflate(terrainMeta.overview.layer.id)) };
  }
}

let lod = null;
let forest = null;
let night = null;
let flocks = null;
let boats = null;
let disposed = false;
let northJob = null;
let compassBtn = null;
let compassRose = null;
let compassTurned = false;
const compassOffset = new T.Vector3();
const compassSphere = new T.Spherical();
function clearOrbitInertia() {
  controls._sphericalDelta.set(0, 0, 0);
  controls._panOffset.set(0, 0, 0);
  controls._scale = 1;
}
function mapHeading() {
  return T.MathUtils.euclideanModulo(controls.getAzimuthalAngle() + Math.PI, Math.PI * 2) - Math.PI;
}
function paintCompass() {
  if (!compassRose) return;
  compassRose.style.transform = 'rotate(' + (controls.getAzimuthalAngle() * 180 / Math.PI).toFixed(2) + 'deg)';
  const turned = Math.abs(mapHeading()) > 0.02;
  if (turned === compassTurned) return;
  compassTurned = turned;
  compassBtn.classList.toggle('is-turned', turned);
  compassBtn.title = turned ? '回到正北' : '正北';
  compassBtn.setAttribute('aria-label', turned ? '回到正北' : '正北');
}
function lookAt(target, distance, heading, elevation = 0.72) {
  northJob = null;
  target.y = terrainAt(target.x, target.z);
  controls.target.copy(target);
  compassOffset.set(distance * 0.25, distance * elevation, distance * heading);
  compassSphere.setFromVector3(compassOffset);
  compassSphere.theta = 0;
  compassOffset.setFromSpherical(compassSphere);
  camera.position.copy(target).add(compassOffset);
  camera.lookAt(target);
  clearOrbitInertia();
  controls.update();
  paintCompass();
  refreshTerrain(false);
  if (lod) lod.settle();
}
function cancelNorthTurn() { northJob = null; }
function faceNorth() {
  clearOrbitInertia();
  const theta = controls.getAzimuthalAngle();
  const delta = T.MathUtils.euclideanModulo(-theta + Math.PI, Math.PI * 2) - Math.PI;
  if (Math.abs(delta) < 0.012) {
    northJob = null;
    paintCompass();
    return;
  }
  northJob = { theta, delta, t0: performance.now(), ms: 280 + Math.min(380, Math.abs(delta) / Math.PI * 380) };
}
function stepNorth(now) {
  const job = northJob;
  if (!job) return;
  const u = Math.min(1, (now - job.t0) / job.ms);
  const eased = 1 - Math.pow(1 - u, 3);
  compassOffset.copy(camera.position).sub(controls.target);
  compassSphere.setFromVector3(compassOffset);
  compassSphere.theta = job.theta + job.delta * eased;
  compassSphere.makeSafe();
  compassOffset.setFromSpherical(compassSphere);
  camera.position.copy(controls.target).add(compassOffset);
  camera.lookAt(controls.target);
  clearOrbitInertia();
  controls.update();
  if (u >= 1) northJob = null;
}
const OVERVIEW_FLOOR = 40000;
function fitDistance() {
  const tan = Math.tan(camera.fov * Math.PI / 360);
  const aspect = Math.max(camera.aspect, 0.35);
  const vertical = (maxZ - minZ) / 2 / tan;
  const horizontal = (maxX - minX) / 2 / (tan * aspect);
  return Math.max(OVERVIEW_FLOOR, vertical, horizontal) * 1.08;
}
function describeView() {
  const distance = camera.position.distanceTo(controls.target);
  if (distance > 7000) setStatus('全县地形 ' + terrainMeta.min + '–' + terrainMeta.max + ' 米。主路和水系保持可见，近处的房子会换成带墙面的立面。');
  else setStatus('费城近景。2 公里内是立面和村路，8 公里外留地形、主路和水系。坡地上的墙补到地面。');
}
function showCounty() {
  controls.maxDistance = Math.max(fitDistance() * 1.6, OVERVIEW_FLOOR);
  lookAt(center, fitDistance(), 0.72);
  describeView();
}
function showSeat() {
  if (!seat) return;
  lookAt(new T.Vector3(townCenter[0], 0, townCenter[1]), 1400, 0.9);
  describeView();
}
options.whole?.addEventListener('click', showCounty);
options.seat?.addEventListener('click', showSeat);

const roads = [], water = [];
let packed = 0;
for (const tile of index.tiles) {
  if (cancelled()) return abort();
  if (++packed % 40 === 0) await new Promise(resolve => setTimeout(resolve, 0));
  if (cancelled()) return abort();
  roads.push(...jsonPayload(tile.layers.roads.id));
  water.push(...jsonPayload(tile.layers.water.id));
  if (tile.layers.terrain) {
    const record = { meta: tile, heights: readI16(inflate(tile.layers.terrain.id)), band: '', mesh: null, meshKey: '' };
    terrainTiles.push(record);
    terrainByKey.set(tile.id, record);
  }
}
function roadRank(kind) {
  if (kind === 'motorway' || kind === 'motorway_link') return 4;
  if (kind === 'trunk' || kind === 'trunk_link' || kind === 'primary' || kind === 'primary_link') return 3;
  if (kind === 'secondary' || kind === 'secondary_link') return 2;
  if (kind === 'tertiary' || kind === 'tertiary_link') return 1;
  return 0;
}
function connectRoadParts(parts) {
  const tol2 = 16 * 16;
  const used = new Array(parts.length).fill(false);
  const out = [];
  const near = (a, b) => {
    const dx = a[0] - b[0], dz = a[1] - b[1];
    return dx * dx + dz * dz <= tol2;
  };
  for (let i = 0; i < parts.length; i++) {
    if (used[i]) continue;
    used[i] = true;
    let seq = parts[i].slice();
    let grew = true;
    while (grew) {
      grew = false;
      const head = seq[0], tail = seq[seq.length - 1];
      for (let j = 0; j < parts.length; j++) {
        if (used[j]) continue;
        const other = parts[j];
        const a = other[0], b = other[other.length - 1];
        if (near(tail, a)) { seq.push(...other.slice(1)); used[j] = true; grew = true; }
        else if (near(tail, b)) { seq.push(...other.slice(0, -1).reverse()); used[j] = true; grew = true; }
        else if (near(head, b)) { seq = other.slice(0, -1).concat(seq); used[j] = true; grew = true; }
        else if (near(head, a)) { seq = other.slice(1).reverse().concat(seq); used[j] = true; grew = true; }
      }
    }
    out.push(seq);
  }
  return out;
}
function measureRoad(points, name, rank) {
  const clean = [points[0]];
  for (let i = 1; i < points.length; i++) {
    const prev = clean[clean.length - 1];
    if (Math.hypot(points[i][0] - prev[0], points[i][1] - prev[1]) > 0.8) clean.push(points[i]);
  }
  if (clean.length < 2) return null;
  const cum = [0];
  for (let i = 1; i < clean.length; i++) cum.push(cum[i - 1] + Math.hypot(clean[i][0] - clean[i - 1][0], clean[i][1] - clean[i - 1][1]));
  const length = cum[cum.length - 1];
  if (length < 45) return null;
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (const point of clean) {
    minX = Math.min(minX, point[0]); minZ = Math.min(minZ, point[1]);
    maxX = Math.max(maxX, point[0]); maxZ = Math.max(maxZ, point[1]);
  }
  return { name, rank, points: clean, cum, length, minX, minZ, maxX, maxZ };
}
function pointAlong(chain, dist) {
  const cum = chain.cum, pts = chain.points;
  let lo = 1, hi = cum.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] < dist) lo = mid + 1;
    else hi = mid;
  }
  const span = cum[lo] - cum[lo - 1] || 1;
  const t = Math.min(1, Math.max(0, (dist - cum[lo - 1]) / span));
  return [pts[lo - 1][0] + (pts[lo][0] - pts[lo - 1][0]) * t, pts[lo - 1][1] + (pts[lo][1] - pts[lo - 1][1]) * t];
}
function stitchRoads(lines) {
  const groups = new Map();
  for (const line of lines || []) {
    const name = line.name && String(line.name).trim();
    if (!name || name.length < 2 || line.tunnel || !line.points || line.points.length < 2) continue;
    let list = groups.get(name);
    if (!list) groups.set(name, list = []);
    list.push({ rank: roadRank(line.kind), points: line.points.map(point => [point[0], point[1]]) });
  }
  const chains = [];
  for (const [name, list] of groups) {
    const rank = list.reduce((best, line) => Math.max(best, line.rank), 0);
    for (const points of connectRoadParts(list.map(line => line.points))) {
      const chain = measureRoad(points, name, rank);
      if (chain) chains.push(chain);
    }
  }
  return chains;
}
const majorChains = stitchRoads(roads).sort((a, b) => b.rank - a.rank || b.length - a.length);
let streetChains = [];
let streetSeen = -1;
const roadLabelPool = [];
const roadAnchor = new T.Vector3();
const roadAhead = new T.Vector3();
function roadFont(rank) { return rank >= 3 ? 14 : rank === 0 ? 12 : 13; }
function roadLabelEl(index) {
  let el = roadLabelPool[index];
  if (!el) {
    el = document.createElement('div');
    el.className = 'fx-road-label';
    el.setAttribute('aria-hidden', 'true');
    labels.append(el);
    roadLabelPool.push(el);
  }
  el.hidden = false;
  return el;
}
let blockerBoxes = [];
let blockerStamp = -1;
function roadNearRadius(distance) {
  return Math.max(700, Math.min(1800, distance * 0.55));
}
function paintRoadNames(viewW, viewH, placed, distance) {
  const epoch = lod && lod.streetEpoch ? lod.streetEpoch() : 0;
  if (epoch !== streetSeen) {
    streetSeen = epoch;
    streetChains = stitchRoads(lod && lod.streetLines ? lod.streetLines() : []).sort((a, b) => b.rank - a.rank || b.length - a.length);
  }
  const mpp = distance * 2 * Math.tan(camera.fov * Math.PI / 360) / Math.max(1, viewH);
  const frameNo = Math.round(performance.now() / 16);
  if (frameNo - blockerStamp > 20) {
    blockerStamp = frameNo;
    blockerBoxes = [];
    const host = labels.getBoundingClientRect();
    for (const node of [view.parentElement && view.parentElement.querySelector('.fx-header, aside'), document.getElementById('fx-compass')]) {
      if (!node) continue;
      const rect = node.getBoundingClientRect();
      blockerBoxes.push({ l: rect.left - host.left - 6, t: rect.top - host.top - 6, r: rect.right - host.left + 6, b: rect.bottom - host.top + 6 });
    }
  }
  const nearR = roadNearRadius(distance);
  const nearR2 = nearR * nearR;
  const farPad = Math.max(nearR, distance * 1.7);
  const stepNear = Math.max(22, mpp * 72);
  const stepFar = Math.max(stepNear * 5, mpp * 280);
  const aimX = controls.target.x, aimZ = controls.target.z;
  const seen = new Map();
  let used = 0;
  const nearCap = 48;
  const totalCap = 64;
  function stampChain(chain, mode, maxOnChain) {
    const limit = mode === 'near' ? nearCap : totalCap;
    if (used >= limit) return;
    const reach = mode === 'near' ? nearR : farPad;
    if (aimX < chain.minX - reach || aimX > chain.maxX + reach || aimZ < chain.minZ - reach || aimZ > chain.maxZ + reach) return;
    const font = roadFont(chain.rank);
    const textPx = chain.name.length * font * 1.16;
    if (chain.length < textPx * mpp * 0.75) return;
    const gapNear = (textPx + 36) * 16 / 3;
    const gapFar = Math.max((textPx + 36) * 2.4, 220) * 16 / 3;
    const single = chain.length < stepNear * 1.6;
    let bestD = chain.length * 0.5;
    if (!single && chain.points.length > 2) {
      let best = Infinity;
      const hop = Math.max(1, Math.floor(chain.points.length / 32));
      for (let i = 0; i < chain.points.length; i += hop) {
        const point = chain.points[i];
        const d2 = (point[0] - aimX) * (point[0] - aimX) + (point[1] - aimZ) * (point[1] - aimZ);
        if (d2 < best) { best = d2; bestD = chain.cum[i]; }
      }
    }
    let dist = single ? chain.length * 0.5 : Math.max(stepNear * 0.45, bestD - reach);
    const end = single ? chain.length * 0.5 : Math.min(chain.length - 4, bestD + reach);
    let last = null;
    let onChain = 0;
    while (dist <= end && used < limit && onChain < maxOnChain) {
      const mid = pointAlong(chain, dist);
      const dx = mid[0] - aimX, dz = mid[1] - aimZ;
      const near = dx * dx + dz * dz <= nearR2;
      const stride = near || single ? stepNear : stepFar;
      if (mode === 'near' && !near) { dist += stride; last = null; continue; }
      if (mode === 'far' && near) { dist += stride; continue; }
      roadAnchor.set(mid[0], terrainAt(mid[0], mid[1]) + 3, mid[1]).project(camera);
      if (roadAnchor.z < -1 || roadAnchor.z > 1) { dist += stride; last = null; continue; }
      const x = (roadAnchor.x * 0.5 + 0.5) * viewW;
      const y = (0.5 - roadAnchor.y * 0.5) * viewH;
      if (x < -80 || y < -80 || x > viewW + 80 || y > viewH + 80) { dist += stride; last = null; continue; }
      if (x < 4 || y < 4 || x > viewW - 4 || y > viewH - 4) { dist += stride; continue; }
      const gapPx = near ? gapNear : gapFar;
      const earlier = seen.get(chain.name);
      if ((last && Math.hypot(x - last.x, y - last.y) < gapPx) || (earlier && earlier.some(item => Math.hypot(item.x - x, item.y - y) < gapPx))) { dist += stride; continue; }
      if (blockerBoxes.some(box => x > box.l && x < box.r && y > box.t && y < box.b)) { dist += stride; continue; }
      const reachPx = (near ? textPx * 0.48 : textPx * 0.7) + 8;
      if (placed.some(item => Math.hypot(item.x - x, item.y - y) < reachPx + (item.r || 18))) { dist += stride; continue; }
      const half = Math.min(stride * 0.45, chain.length * 0.25);
      const d0 = Math.max(0.4, dist - half);
      const d1 = Math.min(chain.length - 0.4, dist + half);
      const p0 = pointAlong(chain, d0);
      const p1 = pointAlong(chain, d1);
      roadAhead.set(p0[0], terrainAt(p0[0], p0[1]) + 3, p0[1]).project(camera);
      const z0 = roadAhead.z;
      const x0 = (roadAhead.x * 0.5 + 0.5) * viewW;
      const y0 = (0.5 - roadAhead.y * 0.5) * viewH;
      roadAhead.set(p1[0], terrainAt(p1[0], p1[1]) + 3, p1[1]).project(camera);
      if (z0 < -1 || z0 > 1 || roadAhead.z < -1 || roadAhead.z > 1) { dist += stride; continue; }
      const x1 = (roadAhead.x * 0.5 + 0.5) * viewW;
      const y1 = (0.5 - roadAhead.y * 0.5) * viewH;
      let deg = Math.atan2(y1 - y0, x1 - x0) * 180 / Math.PI;
      if (deg > 90) deg -= 180;
      else if (deg < -90) deg += 180;
      const el = roadLabelEl(used++);
      const rankClass = chain.rank >= 3 ? 'fx-road-label rank-high' : chain.rank === 0 ? 'fx-road-label rank-low' : 'fx-road-label';
      if (el.className !== rankClass) el.className = rankClass;
      if (el.textContent !== chain.name) el.textContent = chain.name;
      el.style.transform = 'translate(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px) translate(-50%,-50%) rotate(' + deg.toFixed(1) + 'deg)';
      placed.push({ x, y, r: near ? textPx * 0.42 : textPx * 0.62 });
      let bucket = seen.get(chain.name);
      if (!bucket) seen.set(chain.name, bucket = []);
      bucket.push({ x, y });
      last = { x, y };
      onChain += 1;
      dist += stride;
    }
  }
  for (const chain of majorChains) stampChain(chain, 'near', 2);
  for (const chain of streetChains) stampChain(chain, 'near', 2);
  for (const chain of majorChains) stampChain(chain, 'near', 5);
  for (const chain of streetChains) stampChain(chain, 'near', 4);
  for (const chain of majorChains) if (chain.rank >= 2) stampChain(chain, 'far', 2);
  for (let i = used; i < roadLabelPool.length; i++) roadLabelPool[i].hidden = true;
}
addGround();
const baseMeshes = [];
const roadMesh = ribbon(prepareLines(roads, terrainAt, 'road'), line => Math.max(line.width || 0, roadWidth[line.kind] || 8), null, materials.road, 4);
  const waterLineMesh = ribbon(prepareLines(water.filter(record => record.points), terrainAt, 'water'), line => Math.max(line.width || 0, roadWidth[line.kind] || 16) + 18, null, materials.water, 6, 0);
const waterMesh = buildWaterBodies(water.filter(record => record.rings), terrainAt, materials.water);
if (roadMesh) { roadGroup.attach(roadMesh); baseMeshes.push(roadMesh); }
if (waterLineMesh) baseMeshes.push(waterLineMesh);
if (waterMesh) { scene.add(waterMesh); baseMeshes.push(waterMesh); }
night = createNightShow(T, { roads: roadGroup }, terrainAt, roads.filter(line => line.points && line.points.length > 1));
night.setNight(false);
flocks = estuaryBirds('feixian', (x, z) => terrainAt(x, z), [townCenter[0], terrainAt(townCenter[0], townCenter[1]) + 40, townCenter[1]]);
scene.add(flocks.group);
const projectLon = lon => (lon - 117.98) * 90800;
const projectLat = lat => (35.27 - lat) * 111320;
const landmarkSites = [
  { name: '颜真卿公园', x: projectLon(117.977983), z: projectLat(35.259075) },
  { name: '蓝色港湾', x: projectLon(117.97974), z: projectLat(35.26820) },
  { name: '望沂门', x: projectLon(117.97573), z: projectLat(35.26291) },
  { name: '中华奇石城', x: projectLon(117.943844), z: projectLat(35.295422) },
  { name: '费县故城', x: -3930.7, z: -8936.8 },
  { name: '玉泉观', x: -2494.7, z: -14362.7 },
  { name: '丛柏庵', x: -7205, z: 3075 },
  { name: '天景湖', x: projectLon(117.87583), z: projectLat(35.19750) },
  { name: '大青山突围', x: 10548, z: -17858 },
  { name: '白石屋', x: 7594, z: -22403 },
  { name: '塔山', x: 3762.3, z: -24254.1 },
];
let landmarkEnv = createLandmarkEnvironment(T, renderer);
placeFeixianLandmarks(T, landmarkGroup, landmarkSites, terrainAt, landmarkEnv.texture);
for (const site of landmarkSites) {
  const el = document.createElement('button');
  el.type = 'button';
  el.className = 'place-label landmark-label rank-4 poi-scenic';
  el.textContent = site.name;
  el.addEventListener('click', () => lookAt(new T.Vector3(site.x, 0, site.z), 340, 0.86, 0.24));
  labels.append(el);
  labelNodes.push({ ...site, rank: 4, landmark: true, el, anchor: new T.Vector3() });
}
const labelsByRank = labelNodes.slice().sort((a, b) => b.rank - a.rank || a.name.localeCompare(b.name, 'zh'));
function chainRiver(parts) {
  const pool = parts.map(part => part.points.map(point => [point[0], point[1]]));
  const used = new Set();
  let best = 0;
  for (let i = 1; i < pool.length; i++) if (pool[i].length > pool[best].length) best = i;
  used.add(best);
  const out = pool[best].map(point => [point[0], point[1]]);
  while (used.size < pool.length) {
    const head = out[0], tail = out[out.length - 1];
    let pick = -1, place = 'tail', flip = false, dist = 80;
    for (let i = 0; i < pool.length; i++) {
      if (used.has(i)) continue;
      const first = pool[i][0], last = pool[i][pool[i].length - 1];
      const choices = [
        [Math.hypot(tail[0] - first[0], tail[1] - first[1]), 'tail', false],
        [Math.hypot(tail[0] - last[0], tail[1] - last[1]), 'tail', true],
        [Math.hypot(head[0] - last[0], head[1] - last[1]), 'head', false],
        [Math.hypot(head[0] - first[0], head[1] - first[1]), 'head', true],
      ];
      for (const [gap, nextPlace, reverse] of choices) {
        if (gap < dist) { dist = gap; pick = i; place = nextPlace; flip = reverse; }
      }
    }
    if (pick < 0) break;
    used.add(pick);
    const seq = (flip ? pool[pick].slice().reverse() : pool[pick]).map(point => [point[0], point[1]]);
    if (place === 'tail') out.push(...seq);
    else out.unshift(...seq);
  }
  return out;
}
function standsInView(radius) {
  const step = 42;
  const aimX = controls.target.x, aimZ = controls.target.z;
  const values = [];
  const radius2 = radius * radius;
  const lowAt = new Map();
  function mix(n) {
    let x = Math.imul(n ^ 0x27d4eb2d, 1597334673) >>> 0;
    x = Math.imul(x ^ (x >>> 16), 3812015801) >>> 0;
    return x >>> 0;
  }
  function ground(x, z) {
    const y = terrainAt(x, z);
    return y > -500 ? y : null;
  }
  function valley(x, z) {
    const key = (Math.round(x / 140)) + ',' + (Math.round(z / 140));
    const cached = lowAt.get(key);
    if (cached != null) return cached;
    let low = ground(x, z);
    for (let i = 0; i < 8; i++) {
      const angle = i * Math.PI / 4;
      const y = ground(x + Math.cos(angle) * 700, z + Math.sin(angle) * 700);
      if (y != null) low = low == null ? y : Math.min(low, y);
    }
    lowAt.set(key, low == null ? 0 : low);
    return low == null ? 0 : low;
  }
  const minCol = Math.floor((aimX - radius) / step);
  const maxCol = Math.ceil((aimX + radius) / step);
  const minRow = Math.floor((aimZ - radius) / step);
  const maxRow = Math.ceil((aimZ + radius) / step);
  for (let row = minRow; row <= maxRow; row++) {
    for (let col = minCol; col <= maxCol; col++) {
      const h = mix(row * 4099 + col * 131 + 17);
      const x = col * step + (h % step);
      const z = row * step + ((h >>> 8) % step);
      const dx = x - aimX, dz = z - aimZ;
      if (dx * dx + dz * dz > radius2) continue;
      const north = -z;
      if (x < -32768 || x > 32767 || north < -32768 || north > 32767) continue;
      const y = ground(x, z);
      if (y == null) continue;
      const rise = y - valley(x, z);
      if (y < 280 && rise < 32) continue;
      const wood = Math.max(0.45, Math.min(1, rise / 280));
      const mountain = Math.min(1, Math.max(0, (y - 220) / 220));
      values.push(Math.round(x), Math.round(north), Math.round(wood * 150), Math.round(mountain * 100));
    }
  }
  return Int16Array.from(values);
}
function leafTexture(encoded, size, repeat) {
  const packed = Uint8Array.from(atob(encoded), char => char.charCodeAt(0));
  const data = gunzipSync(packed);
  const texture = new T.DataTexture(data, size, size, T.RGBAFormat);
  texture.unpackAlignment = 1;
  texture.colorSpace = T.NoColorSpace;
  texture.minFilter = T.LinearMipmapLinearFilter;
  texture.magFilter = T.LinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  if (repeat) texture.wrapS = texture.wrapT = T.RepeatWrapping;
  texture.needsUpdate = true;
  return texture;
}
function countyBoats() {
  const named = water.filter(record => record.points && record.points.length > 1 && /祊河/.test(record.name || ''));
  const rivers = water.filter(record => record.points && record.points.length > 1 && record.kind === 'river');
  const samples = named.length ? chainRiver(named) : (rivers.slice().sort((a, b) => b.points.length - a.points.length)[0]?.points || []);
  if (samples.length < 2) return null;
  const flat = [];
  const left = [], right = [];
  for (let i = 0; i < samples.length; i++) {
    const point = samples[i];
    flat.push(point[0], point[1]);
    const prev = samples[Math.max(0, i - 1)], next = samples[Math.min(samples.length - 1, i + 1)];
    let dx = next[0] - prev[0], dz = next[1] - prev[1];
    const len = Math.hypot(dx, dz) || 1;
    dx /= len; dz /= len;
    left.push([point[0] - dz * 40, point[1] + dx * 40]);
    right.push([point[0] + dz * 40, point[1] - dx * 40]);
  }
  const corridor = [];
  for (const point of left) corridor.push(point[0], point[1]);
  for (let i = right.length - 1; i >= 0; i--) corridor.push(right[i][0], right[i][1]);
  return riverTraffic({
    water: [{ name: '祊河', rings: [corridor] }],
    routes: [{ name: '祊河', kind: 'river', points: flat }],
  }, { pattern: /祊河/, fallback: false, reach: 80000, height: (x, z) => terrainAt(x, z) });
}
boats = countyBoats();
if (boats?.group) scene.add(boats.group);
if (cancelled()) return abort();
let canopyTex = null;
let twigTex = null;
const forestAnchor = new T.Vector3(Infinity, 0, 0);
let forestRadius = 0;
function releaseForest() {
  const group = treeGroup.getObjectByName('混交山林与后海园林');
  if (group) {
    treeGroup.remove(group);
    const geometries = new Set();
    const mats = new Set();
    group.traverse(obj => {
      if (obj.geometry) geometries.add(obj.geometry);
      if (obj.material) mats.add(obj.material);
    });
    for (const geometry of geometries) geometry.dispose();
    for (const material of mats) material.dispose();
  }
  forest = null;
}
function refreshViewForest() {
  if (camera.position.y > 5400) {
    if (forest) releaseForest();
    forestAnchor.set(Infinity, 0, 0);
    return;
  }
  const distance = Math.max(40, camera.position.distanceTo(controls.target));
  const radius = Math.max(1800, Math.min(4800, distance * 2.8));
  const dx = controls.target.x - forestAnchor.x, dz = controls.target.z - forestAnchor.z;
  if (forest && dx * dx + dz * dz < radius * 0.42 * radius * 0.42 && Math.abs(radius - forestRadius) < 480) return;
  if (!canopyTex) {
    canopyTex = leafTexture(canopyEncoded, 384, true);
    twigTex = leafTexture(twigEncoded, 256, false);
  }
  releaseForest();
  forestAnchor.set(controls.target.x, 0, controls.target.z);
  forestRadius = radius;
  forest = installTrees(T, {
    layers: { trees: treeGroup },
    asset: { trees: [] },
    localTrees: { group: new T.Group() },
    regionTrees: { group: new T.Group() },
    heightAt: terrainAt,
  }, standsInView(radius), () => 0, canopyTex, twigTex);
}
lod = createCountyLod({
  index, scene, camera, terrainAt, jsonPayload, cache, laneMaterial: materials.lane, markMaterial: materials.mark, roadWidth,
  terrainGroup, baseMeshes, setStatus, metricsEl, retryEl, onRecover: describeView, host: buildingGroup, treeGroup, waterBodies: water, roadLines: roads,
});

compassBtn = document.createElement('button');
compassBtn.type = 'button';
compassBtn.id = 'fx-compass';
compassBtn.className = 'fx-compass';
compassBtn.title = '正北';
compassBtn.setAttribute('aria-label', '正北');
compassRose = document.createElement('span');
compassRose.className = 'fx-compass-rose';
compassRose.innerHTML = '<svg viewBox="0 0 72 72" aria-hidden="true"><circle cx="36" cy="36" r="34" fill="#fbfcf8" stroke="#d7e2da" stroke-width="1"/><path d="M36 22 39.2 36 36 32.4Z" fill="#d6453d"/><path d="M36 22 32.8 36 36 32.4Z" fill="#a3332e"/><path d="M36 50 32.8 36 36 39.6Z" fill="#d5dfd8"/><path d="M36 50 39.2 36 36 39.6Z" fill="#8ea196"/><circle cx="36" cy="36" r="2.2" fill="#17352c"/><text x="36" y="16" text-anchor="middle" fill="#d6453d" font-size="14" font-weight="700" font-family="Microsoft YaHei,SimSun,sans-serif">北</text><text x="62" y="41" text-anchor="middle" fill="#17352c" font-size="13" font-weight="700" font-family="Microsoft YaHei,SimSun,sans-serif">东</text><text x="36" y="66" text-anchor="middle" fill="#17352c" font-size="13" font-weight="700" font-family="Microsoft YaHei,SimSun,sans-serif">南</text><text x="10" y="41" text-anchor="middle" fill="#17352c" font-size="13" font-weight="700" font-family="Microsoft YaHei,SimSun,sans-serif">西</text></svg>';
compassBtn.append(compassRose);
(view.parentElement || document.body).append(compassBtn);
compassBtn.addEventListener('click', faceNorth);
function resize() {
  const w = Math.max(2, view.clientWidth), h = Math.max(2, view.clientHeight);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h, false);
  controls.maxDistance = Math.max(fitDistance() * 1.6, OVERVIEW_FLOOR);
}
function blockMenu(event) { event.preventDefault(); }
function releasePointer() { controls.state = -1; }
addEventListener('resize', resize);
renderer.domElement.addEventListener('contextmenu', blockMenu);
window.addEventListener('pointerup', releasePointer);
window.addEventListener('pointercancel', releasePointer);
controls.addEventListener('start', cancelNorthTurn);
resize();
showSeat();
const updateShadows = installSunShadows(T, renderer, scene, sun, {
  layers: { terrain: terrainGroup, roads: roadGroup, buildings: buildingGroup, landmarks: landmarkGroup, trees: treeGroup },
});

function keepTargetOnGround() {
  const y = terrainAt(controls.target.x, controls.target.z);
  const lift = controls.target.y - y;
  if (Math.abs(lift) < 0.05) return;
  controls.target.y = y;
  camera.position.y -= lift;
}
let lodCamera = new T.Vector3();
let raf = 0;
let active = false;
function frame() {
  if (disposed) return;
  raf = requestAnimationFrame(frame);
  if (!active) return;
  if (northJob) stepNorth(performance.now());
  else controls.update();
  keepTargetOnGround();
  const range = Math.max(40, camera.position.distanceTo(controls.target));
  const near = Math.max(0.6, range * 0.02);
  const far = range * 60;
  if (near > camera.near * 1.15 || near < camera.near * 0.85 || far > camera.far * 1.15 || far < camera.far * 0.85) {
    camera.near = near;
    camera.far = far;
    camera.updateProjectionMatrix();
  }
  const seconds = performance.now() * 0.001;
  materials.water.uniforms.time.value = seconds;
  sky.update(camera, 'county');
  updateShadows(camera, controls.target, 'county', 'day', false, { buildings: true, vegetation: true }, 'material', true);
  flocks.update(seconds, camera, false, true);
  if (boats) boats.update(seconds);
  night.setTime(seconds);
  refreshViewForest();
  if (forest) forest.update(camera);
  lod.update();
  if (camera.position.distanceTo(lodCamera) > 250) {
    lodCamera.copy(camera.position);
    refreshTerrain(false);
  }
  renderer.render(scene, camera);
  const distance = camera.position.distanceTo(controls.target);
  const viewW = view.clientWidth, viewH = view.clientHeight;
  const placed = [];
  const nearR = roadNearRadius(distance);
  const nearR2 = nearR * nearR;
  const farCull = Math.max(nearR * 2.4, distance * 2.6);
  const farCull2 = farCull * farCull;
  const aimX = controls.target.x, aimZ = controls.target.z;
  for (const place of labelsByRank) {
    if (!place.el.hidden) place.el.hidden = true;
  }
  for (const place of labelsByRank) {
    const dx = place.x - aimX, dz = place.z - aimZ;
    const d2 = dx * dx + dz * dz;
    const near = d2 <= nearR2;
    const namedSeat = place.name && place.name.includes('费城');
    if (!place.landmark && !namedSeat) {
      if (!near && place.rank < 2) continue;
      if (!near && distance > 28000 && place.rank < 3) continue;
      if (d2 > farCull2 && place.rank < 3) continue;
    }
    place.anchor.set(place.x, terrainAt(place.x, place.z) + (place.landmark ? 46 : 24), place.z);
    place.anchor.project(camera);
    if (place.anchor.z < -1 || place.anchor.z > 1) continue;
    const x = (place.anchor.x * 0.5 + 0.5) * viewW;
    const y = (0.5 - place.anchor.y * 0.5) * viewH;
    const gap = near ? (place.rank >= 3 ? 46 : place.rank >= 2 ? 28 : 18) : (place.rank >= 3 ? 70 : 130);
    if (placed.some(item => Math.hypot(item.x - x, item.y - y) < gap)) continue;
    placed.push({ x, y, r: gap * 0.45 });
    place.el.hidden = false;
    place.el.style.transform = 'translate(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px) translate(-50%,-120%)';
  }
  paintRoadNames(viewW, viewH, placed, distance);
  paintCompass();
}
function setActive(value) {
  if (disposed) return;
  active = !!value;
  cancelAnimationFrame(raf);
  if (active) raf = requestAnimationFrame(frame);
}
function dispose() {
  if (disposed) return null;
  releaseForest();
  disposed = true;
  active = false;
  cancelAnimationFrame(raf);
  if (lod) lod.stop();
  if (lod) lod.dispose();
  flocks?.dispose();
  night?.setNight(false);
  lod = null;
  removeEventListener('resize', resize);
  renderer.domElement.removeEventListener('contextmenu', blockMenu);
  window.removeEventListener('pointerup', releasePointer);
  window.removeEventListener('pointercancel', releasePointer);
  options.whole?.removeEventListener('click', showCounty);
  options.seat?.removeEventListener('click', showSeat);
  compassBtn?.removeEventListener('click', faceNorth);
  controls.removeEventListener('start', cancelNorthTurn);
  compassBtn?.remove();
  compassBtn = null;
  compassRose = null;
  northJob = null;
  controls.dispose();
  const geometries = new Set();
  const mats = new Set();
  scene.traverse(obj => {
    if (obj.geometry) geometries.add(obj.geometry);
    if (obj.material) for (const material of [].concat(obj.material)) mats.add(material);
  });
  for (const geometry of geometries) geometry.dispose();
  for (const material of mats) material.dispose();
  landmarkEnv?.dispose();
  const nextCanvas = canvas.cloneNode(true);
  canvas.replaceWith(nextCanvas);
  renderer.dispose();
  labels.replaceChildren();
  if (metricsEl) metricsEl.textContent = '';
  cache.bytes = 0;
  window.__fxLod = { decoded: 0, gpu: 0, gpuPeak: 0, near: 0, mid: 0, far: 0, pending: 0, tasks: 0, evicted: 0, failed: [] };
  return null;
}
function abort() { dispose(); return null; }
if (cancelled()) return abort();
return {
  setActive, dispose, showCounty, showSeat,
  resources() {
    if (disposed) return { decoded: 0, gpu: 0, tasks: 0 };
    return { decoded: cache.bytes, gpu: window.__fxLod?.gpu || 0, tasks: active ? 1 : 0 };
  },
};
}
