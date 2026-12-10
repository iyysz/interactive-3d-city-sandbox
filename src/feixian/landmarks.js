// 十一处费县地标，墙面、屋顶和玻璃用杭州建筑色谱，光照用同一套日间环境。
const SITES = {
  '颜真卿公园': 'park',
  '蓝色港湾': 'harbour',
  '望沂门': 'gate',
  '中华奇石城': 'stones',
  '费县故城': 'city',
  '玉泉观': 'temple',
  '丛柏庵': 'hermitage',
  '天景湖': 'pavilion',
  '大青山突围': 'stele',
  '白石屋': 'houses',
  '塔山': 'pagoda',
};

function solid(THREE, material, w, h, d, x, y, z) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  mesh.position.set(x, y + h * 0.5, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function cypress(THREE, material, x, z, h) {
  const mesh = new THREE.Mesh(new THREE.ConeGeometry(h * 0.16, h, 7), material);
  mesh.position.set(x, h * 0.5, z);
  mesh.castShadow = true;
  return mesh;
}

function hall(THREE, mats, w, d, h, x, z) {
  const group = new THREE.Group();
  group.add(solid(THREE, mats.plaster, w, h, d, x, 0, z));
  group.add(solid(THREE, mats.tile, w + 3.2, 1.15, d + 3.2, x, h, z));
  return group;
}

function enclose(THREE, mats, w, d, h, gap) {
  const group = new THREE.Group();
  group.add(solid(THREE, mats.plaster, w, h, 1.1, 0, 0, -d * 0.5));
  group.add(solid(THREE, mats.plaster, w, h, 1.1, 0, 0, d * 0.5));
  group.add(solid(THREE, mats.plaster, 1.1, h, d, -w * 0.5, 0, 0));
  const side = (d - gap) * 0.5;
  group.add(solid(THREE, mats.plaster, 1.1, h, side, w * 0.5, 0, -(gap + side) * 0.5));
  group.add(solid(THREE, mats.plaster, 1.1, h, side, w * 0.5, 0, (gap + side) * 0.5));
  group.add(solid(THREE, mats.tile, 7.5, 0.7, 5.4, w * 0.5, h, 0));
  return group;
}

function park(THREE, mats) {
  const group = enclose(THREE, mats, 68, 48, 3.6, 8);
  group.add(hall(THREE, mats, 16, 11, 6.2, -8, -6));
  group.add(hall(THREE, mats, 9, 7, 4.4, 12, 8));
  return group;
}

function harbour(THREE, mats) {
  const group = new THREE.Group();
  group.add(solid(THREE, mats.glass, 22, 34, 16, -16, 0, 2));
  group.add(solid(THREE, mats.glassLight, 18, 20, 22, 10, 0, 8));
  group.add(solid(THREE, mats.glass, 30, 12, 14, 2, 0, -14));
  group.add(solid(THREE, mats.stone, 46, 1.2, 28, 0, 0, -2));
  return group;
}

function gate(THREE, mats) {
  const group = new THREE.Group();
  group.add(solid(THREE, mats.plaster, 6.2, 13, 7, -11, 0, 0));
  group.add(solid(THREE, mats.plaster, 6.2, 13, 7, 11, 0, 0));
  group.add(solid(THREE, mats.plaster, 28, 3.4, 7.2, 0, 13, 0));
  group.add(solid(THREE, mats.tile, 34, 1.5, 12, 0, 16.4, 0));
  group.add(solid(THREE, mats.brick, 3.2, 8, 3.2, -11, 0, 8));
  group.add(solid(THREE, mats.brick, 3.2, 8, 3.2, 11, 0, 8));
  return group;
}

function stones(THREE, mats) {
  const group = new THREE.Group();
  group.add(solid(THREE, mats.rock, 22, 11, 16, -14, 0, 6));
  group.add(solid(THREE, mats.rockDark, 12, 16, 11, 8, 0, -4));
  group.add(solid(THREE, mats.stone, 26, 7, 18, 2, 0, 12));
  group.add(solid(THREE, mats.rock, 9, 8, 9, -22, 0, -10));
  group.add(solid(THREE, mats.rockDark, 7, 6, 14, 18, 0, 8));
  group.add(hall(THREE, mats, 14, 9, 5.5, -2, -12));
  return group;
}

function city(THREE, mats) {
  const group = new THREE.Group();
  const w = 96, d = 70, h = 8;
  group.add(solid(THREE, mats.brick, w, h, 3.2, 0, 0, -d * 0.5));
  group.add(solid(THREE, mats.brick, w, h, 3.2, 0, 0, d * 0.5));
  group.add(solid(THREE, mats.brick, 3.2, h, d, -w * 0.5, 0, 0));
  group.add(solid(THREE, mats.brick, 3.2, h, 24, w * 0.5, 0, -22));
  group.add(solid(THREE, mats.brick, 3.2, h, 24, w * 0.5, 0, 22));
  for (const [x, z] of [[-w * 0.5, -d * 0.5], [w * 0.5, -d * 0.5], [-w * 0.5, d * 0.5], [w * 0.5, d * 0.5]]) {
    group.add(solid(THREE, mats.brick, 8, 12, 8, x, 0, z));
    group.add(solid(THREE, mats.roof, 10, 1.2, 10, x, 12, z));
  }
  group.add(solid(THREE, mats.roof, 12, 1.1, 8, w * 0.5, h, 0));
  return group;
}

function temple(THREE, mats) {
  const group = enclose(THREE, mats, 54, 36, 3.2, 7);
  group.add(hall(THREE, mats, 22, 12, 7.4, 0, -6));
  group.add(hall(THREE, mats, 10, 8, 5.2, -16, 8));
  group.add(hall(THREE, mats, 10, 8, 5.2, 16, 8));
  return group;
}

function hermitage(THREE, mats) {
  const group = enclose(THREE, mats, 36, 28, 2.8, 6);
  group.add(hall(THREE, mats, 14, 9, 5.6, 0, -2));
  const spots = [[-14, -8], [-14, 8], [14, -6], [14, 10], [-6, 12], [8, 12]];
  for (const [x, z] of spots) group.add(cypress(THREE, mats.pine, x, z, 9 + (Math.abs(x + z) % 4)));
  return group;
}

function pavilion(THREE, mats) {
  const group = new THREE.Group();
  group.add(solid(THREE, mats.stone, 18, 1.1, 14, 0, 0, 0));
  group.add(hall(THREE, mats, 12, 8, 5.2, 0, 0));
  group.add(solid(THREE, mats.stone, 6, 0.6, 22, 0, 0, 16));
  return group;
}

function stele(THREE, mats) {
  const group = new THREE.Group();
  group.add(solid(THREE, mats.stone, 16, 1.6, 10, 0, 0, 0));
  group.add(solid(THREE, mats.rock, 3.2, 14, 1.4, 0, 1.6, 0));
  group.add(solid(THREE, mats.rockDark, 4.4, 1.2, 2.2, 0, 15.6, 0));
  return group;
}

function houses(THREE, mats) {
  const group = new THREE.Group();
  group.add(hall(THREE, { plaster: mats.pale, tile: mats.tile }, 12, 8, 5.2, -8, 2));
  group.add(hall(THREE, { plaster: mats.pale, tile: mats.tile }, 9, 7, 4.4, 6, -4));
  group.add(hall(THREE, { plaster: mats.stone, tile: mats.roof }, 8, 6, 4, 2, 8));
  return group;
}

function pagoda(THREE, mats) {
  const group = new THREE.Group();
  const floors = 7;
  for (let i = 0; i < floors; i++) {
    const w = 16 - i * 1.55;
    const y = i * 4.15;
    group.add(solid(THREE, mats.plaster, w * 0.68, 3.35, w * 0.68, 0, y, 0));
    group.add(solid(THREE, mats.tile, w, 0.72, w, 0, y + 3.35, 0));
  }
  group.add(solid(THREE, mats.stone, 18, 1.2, 18, 0, 0, 0));
  return group;
}

const build = { park, harbour, gate, stones, city, temple, hermitage, pavilion, stele, houses, pagoda };

export function placeFeixianLandmarks(THREE, parent, sites, terrainAt, envMap) {
  const finish = (color, roughness, metalness, intensity) => new THREE.MeshStandardMaterial({
    color, roughness, metalness, envMap, envMapIntensity: intensity,
  });
  const mats = {
    plaster: finish('#e2dfd0', 0.9, 0, 0.62),
    tile: finish('#555b59', 0.92, 0, 0.5),
    brick: finish('#ad7862', 0.9, 0, 0.55),
    roof: finish('#766c61', 0.9, 0, 0.5),
    glass: finish('#4e828b', 0.22, 0.08, 1.04),
    glassLight: finish('#83a7ad', 0.2, 0.06, 1.04),
    stone: finish('#c1b5a2', 0.88, 0, 0.58),
    rock: finish('#6e6452', 0.94, 0, 0.48),
    rockDark: finish('#3a342c', 0.96, 0, 0.42),
    pale: finish('#e8e4d8', 0.9, 0, 0.6),
    pine: finish('#294d3c', 0.94, 0, 0.4),
  };
  for (const site of sites) {
    const kind = SITES[site.name];
    const model = kind ? build[kind](THREE, mats) : hall(THREE, mats, 12, 8, 6, 0, 0);
    model.name = site.name;
    model.position.set(site.x, terrainAt(site.x, site.z), site.z);
    parent.add(model);
  }
}
