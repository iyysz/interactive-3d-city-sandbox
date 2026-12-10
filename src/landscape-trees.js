import placement from './landmark-ground.json';
import {canopyStand} from './forest-geometry.js';
const landmarkTreeExclusions=new Set(placement.excludeTreeKeys);
// Each template includes the branching structure, canopy, and its own vertex pigmentation.
// Growth form and dimensions vary deterministically by location, also when switching levels of detail.
function randomStream(value) {
  let seed=value>>>0;
  return ()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
}

export {treeGeometry} from './tree-geometry.js';
import {treeGeometry} from './tree-geometry.js';
export function forestRegistry(T,asset,stands,heightAt,reliefAt) {
  const tint=new T.Color(),dummy=new T.Object3D(),plantings=[];
  function append(x,n,y,r,h,wood,mountain,local) {
    if(landmarkTreeExclusions.has(Math.round(x*5)+','+Math.round(n*5)))return;
    const hash=((Math.imul(Math.round(x*3),73856093)^Math.imul(Math.round(n*3),19349663))>>>0);
    const rand=randomStream(hash), t=rand(),alt=y;
    let species;
    if(local){
      const grove=Math.sin(x*.016+n*.012)+Math.sin(n*.031);
      species=t<(grove>1.1?.24:.055)?3:grove<-.5?(t<.54?1:0):(t<.48?2:0);
    } else species=mountain>.45||alt>155?(t<.65?1:2):t<.49?0:t<.85?1:2;
    const variant=(hash>>>8)&1;
    dummy.rotation.set(0,rand()*Math.PI*2,0);dummy.position.set(x,y-.12,-n);
    const width=r*(species===0?1.12:species===3?.92:.99);
    dummy.scale.set(width,h,width*(.86+rand()*.28));dummy.updateMatrix();
    tint.setRGB(.80+rand()*.21,.84+rand()*.16,.72+rand()*.27);
    const surface=(u,v)=>heightAt(u,-v)+reliefAt(u,v);
    const tilt=v=>Math.max(-.72,Math.min(.72,v));
    const east=local?0:tilt((surface(x+12,n)-surface(x-12,n))/24);
    const south=local?0:tilt((surface(x,n-12)-surface(x,n+12))/24);
    plantings.push({x,n,y,east,south,cohort:species*2+variant,matrix:dummy.matrix.clone(),tint:tint.clone(),local});
  }
  for(const v of asset.trees)append(v[0]/5,v[1]/5,v[5]/10,v[2]/10,v[3]/10,1,0,true);
  for(let i=0;i<stands.length;i+=4){
    const x=stands[i],n=stands[i+1],wood=stands[i+2]/150,mountain=stands[i+3]/100;
    const rand=randomStream((Math.imul(x,19349663)^Math.imul(n,83492791))>>>0);
    const h=6+wood*(5+rand()*10), r=h*(.35+rand()*.20);
    append(x,n,heightAt(x,-n)+reliefAt(x,n)-.45,r,h,wood,mountain,false);
  }
  return plantings;
}

export function installTrees(T,{layers,asset,localTrees,regionTrees,heightAt},stands,reliefAt,atlas,twig) {
  localTrees.group.visible=false;regionTrees.group.visible=false;
  const plantings=forestRegistry(T,asset,stands,heightAt,reliefAt);
  const counts=Array(8).fill(0); for(const t of plantings)counts[t.cohort]++;
  const material=new T.MeshStandardMaterial({vertexColors:true,roughness:.94,side:T.DoubleSide});
  material.customProgramCacheKey=()=> 'nanshan-foliage-3';
  material.onBeforeCompile=shader=>{
    shader.uniforms.treeFoliage={value:atlas};
    shader.uniforms.treeSprig={value:twig};
    shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nattribute float foliar;varying float treeLeaf;varying vec3 treePoint;varying vec2 leafUV;')
      .replace('#include <project_vertex>','leafUV=uv;treeLeaf=foliar;treePoint=(modelMatrix*instanceMatrix*vec4(transformed,1.)).xyz;\n#include <project_vertex>');
    shader.fragmentShader=shader.fragmentShader.replace('#include <common>','#include <common>\nuniform sampler2D treeFoliage;uniform sampler2D treeSprig;varying vec3 treePoint;varying float treeLeaf;varying vec2 leafUV;')
      .replace('#include <color_fragment>',`#include <color_fragment>
      vec2 surface=treePoint.xz+vec2(treePoint.y*.57,treePoint.y*.72);
      vec3 coat=texture2D(treeFoliage,surface/19.7).rgb;
      vec3 twig=texture2D(treeFoliage,(surface.yx+vec2(.3,-.6)*treePoint.y)/53.).rgb;
      diffuseColor.rgb*=mix(vec3(1.),vec3(.45+.80*coat.r+.23*twig.r,.48+.74*coat.r+.23*twig.r,.50+.73*coat.r+.21*twig.r),treeLeaf);
      diffuseColor.rgb+=min(treeLeaf,1.)*vec3(.018,.028,.006)*coat.g;
      if(treeLeaf>1.5){vec4 twigColor=texture2D(treeSprig,leafUV);if(twigColor.a<.36)discard;
        diffuseColor.rgb*=mix(vec3(.85),twigColor.rgb+.26,.62);}`);
  };
  const forest=new T.Group();forest.name='混交山林与后海园林';layers.trees.add(forest);
  const meshes=[];
  for(let l=0;l<3;l++)for(let g=0;g<8;g++){
    const mesh=new T.InstancedMesh(treeGeometry(T,g>>1,l,g&1),material,counts[g]);
    mesh.frustumCulled=false;mesh.count=0;mesh.visible=false;
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);meshes.push(mesh);forest.add(mesh);
  }
  const clusters=[];
  for(let g=0;g<8;g++){
    const m=new T.InstancedMesh(canopyStand(T,g),material,counts[g]);m.frustumCulled=false;m.count=0;m.visible=false;
    m.instanceMatrix.setUsage(T.DynamicDrawUsage);forest.add(m);clusters.push(m);
  }
  const allMeshes=[...meshes,...clusters];
  const last=new T.Vector3(Infinity,0,0),lastAim=new T.Vector3(0,0,0),aim=new T.Vector3(),crownMatrix=new T.Matrix4();
  const widen=new T.Matrix4().makeScale(2.55,1.,2.30);
  function update(camera) {
    localTrees.group.visible=false;regionTrees.group.visible=false;
    if(!layers.trees.visible)return;
    const cam=camera.position, screen=typeof window==='undefined'?900:window.innerHeight;
    const scale=Math.max(.64,Math.min(1.25,screen/850));
    const beyond=cam.y>5100*scale;
    if(!forest.visible && beyond)return;
    forest.visible=!beyond;
    if(beyond){last.x=Infinity;return;}
    camera.getWorldDirection(aim);
    if(last.distanceToSquared(cam)<Math.pow(Math.max(9,cam.y*.014),2)&&lastAim.dot(aim)>.997)return;
    last.copy(cam);lastAim.copy(aim);
    for(const m of allMeshes)m.count=0;
    for(const tree of plantings){
      const dx=cam.x-tree.x,dz=cam.z+tree.n,dy=cam.y-tree.y;
      const d=(dx*dx+dz*dz+dy*dy)/(scale*scale);
      if(d>26000000)continue;
      if(d>45000 && -dx*aim.x-dy*aim.y-dz*aim.z<Math.sqrt(d)*.38*scale)continue;
      if(!tree.local && d>36000){
        const cluster=clusters[tree.cohort],index=cluster.count++;
        crownMatrix.multiplyMatrices(tree.matrix,widen);
        const m=crownMatrix.elements;
        m[1]+=tree.east*m[0]+tree.south*m[2];m[9]+=tree.east*m[8]+tree.south*m[10];
        cluster.setMatrixAt(index,crownMatrix);cluster.setColorAt(index,tree.tint);
        continue;
      }
      const lod=d<31000?0:d<320000?1:2,mesh=meshes[lod*8+tree.cohort],j=mesh.count++;
      mesh.setMatrixAt(j,tree.matrix);mesh.setColorAt(j,tree.tint);
    }
    for(const mesh of allMeshes){
      mesh.visible=mesh.count>0;if(!mesh.visible)continue;
      mesh.instanceMatrix.needsUpdate=true;mesh.instanceColor.needsUpdate=true;
    }
  }
  return {update,treeCount:plantings.length};
}
