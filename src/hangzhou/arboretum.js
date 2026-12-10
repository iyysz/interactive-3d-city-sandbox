import * as T from 'three';
import {canopyStand} from '../forest-geometry.js';
import {riversideTree,needleSprig} from './riverside-trees.js';
import {canopy,twig} from '../landscape-pack.json';
import {gunzipSync} from 'three/addons/libs/fflate.module.js';
import {woodlandCanopies} from './woodland.js';
import {inRing} from './urban-blocks.js';

function leafTexture(encoded,size,repeat){
  const data=gunzipSync(Uint8Array.from(atob(encoded),c=>c.charCodeAt(0)));
  const texture=new T.DataTexture(data,size,size,T.RGBAFormat);
  if(repeat)texture.wrapS=texture.wrapT=T.RepeatWrapping;
  texture.generateMipmaps=true;texture.minFilter=T.LinearMipmapLinearFilter;texture.magFilter=T.LinearFilter;
  texture.anisotropy=4;texture.needsUpdate=true;return texture;
}

const names=['香樟','水杉','垂柳','枫香与乌桕','山地松','茶丛','湿地芦苇'];
const colors=[['#355b3d','#72934e'],['#324f36','#839454'],['#48663a','#92a95b'],
  ['#4f6239','#afa65a'],['#294d3c','#617b50'],['#3c6130','#82994c'],['#77764b','#b8ab6c']];
function stream(s){return ()=>((s=(Math.imul(s,1664525)+1013904223)>>>0)/4294967296);}

export function treeMesh(species,lod,variant){
  const pos=[],rgb=[],index=[],foliar=[],uv=[];
  const rng=stream(999+species*321+variant*211);
  const bark=new T.Color(species===1?'#76553a':'#63563e'),dark=new T.Color(colors[species][0]),tip=new T.Color(colors[species][1]);
  const vec=(x,y,z)=>new T.Vector3(x,y,z);
  function vert(p,c,leaf,u=0,v=0){const i=pos.length/3;pos.push(p.x,p.y,p.z);rgb.push(c.r,c.g,c.b);foliar.push(leaf);uv.push(u,v);return i;}
  function stick(a,b,r0,r1,c,leaf=0){
    const d=b.clone().sub(a).normalize(),u=d.clone().cross(Math.abs(d.y)<.9?vec(0,1,0):vec(1,0,0)).normalize(),v=d.clone().cross(u);
    const begin=pos.length/3,n=leaf?3:5;
    for(let j=0;j<2;j++)for(let k=0;k<n;k++){
      const angle=2*Math.PI*k/n,r=j?r1:r0;vert((j?b:a).clone().addScaledVector(u,r*Math.cos(angle)).addScaledVector(v,r*Math.sin(angle)),c,leaf);
    }
    for(let i=0;i<n;i++){const a=begin+i,b=begin+(i+1)%n;index.push(a,b,a+n,b,b+n,a+n);}
  }
  function tuft(center,rx,ry,rz,rotation=0){
    const n=lod?7:11,bands=lod?3:5,start=pos.length/3;
    for(let j=0;j<=bands;j++)for(let i=0;i<n;i++){
      const a=rotation+i*2*Math.PI/n+(j%2)*.15,lat=Math.PI*(j/bands-.5),cl=Math.cos(lat),sn=Math.sin(lat);
      const broad=species===0||species===3;
      const rough=1+(broad?.20:.13)*Math.cos(3*a+2*lat+variant)+.10*rng()+(broad?.105*Math.sin(5*a-3.1*lat+rotation):0);
      const c=dark.clone().lerp(tip,Math.max(0,.31+.28*sn+.13*Math.cos(a)+.15*rng()));
      const relief=broad?1.+.17*Math.cos(a*3+rotation+lat*2.6):1.;
      vert(center.clone().add(vec(rx*rough*cl*Math.cos(a),ry*sn*relief,rz*rough*cl*Math.sin(a))),c,broad?4:1);
    }
    for(let j=0;j<bands;j++)for(let i=0;i<n;i++){const a=start+j*n+i,b=start+j*n+(i+1)%n;if(j)index.push(a,a+n,b);if(j<bands-1)index.push(b,a+n,b+n);}
  }
  function leaf(a,b,width,c){const sideways=vec(width,0,width*.44),m=a.clone().lerp(b,.43),i=vert(a,c,1);
    vert(m.clone().add(sideways),c,1);vert(b,c,1);vert(m.sub(sideways),c,1);index.push(i,i+1,i+2,i,i+2,i+3);}
  const angle0=rng()*6.28;
  function branchCurve(points,radius){
    for(let i=1;i<points.length;i++)stick(points[i-1],points[i],radius*(1-.79*(i-1)/(points.length-1)),radius*(1-.79*i/(points.length-1)),bark);
  }
  function spray(path,width,turn,c,willow){
    const w=vec(Math.cos(turn),0,Math.sin(turn)),first=pos.length/3;
    for(let i=0;i<path.length;i++){
      const t=i/(path.length-1),widthAt=width*(.30+.70*Math.sin((.09+.82*t)*Math.PI)),center=path[i];
      vert(center.clone().addScaledVector(w,-widthAt),c,willow?3:2,0,1-t);
      vert(center.clone().addScaledVector(w,widthAt),c,willow?3:2,1,1-t);
      if(i){const a=first+2*i;index.push(a-2,a-1,a,a,a-1,a+1);}
    }
  }
  if(species===0||species===2||species===3){
    const willow=species===2,lean=.075+rng()*(willow?.19:.105);
    const lx=Math.cos(angle0)*lean,lz=Math.sin(angle0)*lean;
    const trunk=t=>vec(lx*(.48*t+1.4*t*t)+.055*Math.sin(t*6.1+angle0)*t,t,lz*(1.21*t-.59*t*t));
    const leader=.67+rng()*.18;
    branchCurve([trunk(0),trunk(.19),trunk(.36),trunk(.51),trunk(leader)],willow?.071:.070);
    const scaffold=willow?(lod===2?4:6):7;
    for(let i=0;i<scaffold;i++){
      const startY=.21+i*.053+.075*rng(),a=angle0+i*2.40+(rng()-.5)*.64;
      const ax=Math.cos(a),az=Math.sin(a),reach=(willow?.52:.38)+(willow?.39:.33)*rng(),shoulder=.61+.27*rng();
      const from=trunk(startY),elbow=from.clone().add(vec(ax*reach*.43,shoulder-startY-.11,az*reach*.43));
      const end=from.clone().add(vec(ax*reach,shoulder-startY,az*reach));
      branchCurve([from,from.clone().lerp(elbow,.48).add(vec(-az*.044,.025,ax*.044)),elbow,end],.033+(.62-startY)*.04);
      const children=willow?(lod===2?1:lod?2:4):(lod?2:3);
      for(let k=0;k<children;k++){
        const fan=a+(rng()-.5)*1.85,tx=Math.cos(fan),tz=Math.sin(fan),out=.035+.215*rng();
        const join=elbow.clone().lerp(end,.3+.67*rng()),top=end.clone().add(vec(tx*out,.016+.14*rng(),tz*out));
        if(!lod||k===0)stick(join,top,.019+.010*rng(),.005,bark);
        if(willow){
          const strands=lod===2?3:lod?4:7;
          for(let j=0;j<strands;j++){
            const s=fan+(rng()-.5)*2.4,sx=Math.cos(s),sz=Math.sin(s),drop=.125+.46*rng(),spill=.10+.24*rng();
            const root=join.clone().lerp(top,.30+.7*rng()).add(vec((rng()-.5)*.15,.02+.09*rng(),(rng()-.5)*.15));
            const swing=.11*(rng()-.40),crest=root.clone().add(vec(sx*spill*.54,.075+.052*rng(),sz*spill*.54));
            const mid=crest.clone().add(vec(sx*spill*.42-az*swing,-drop*.39,sz*spill*.42+ax*swing));
            const tail=mid.clone().add(vec(sx*.025+.040*ax,-drop*.61,sz*.025+.040*az));
            const shade=dark.clone().lerp(tip,.29+.64*rng());
            spray([root,crest,mid,tail],(lod===2?.237:lod?.126:.085)*(.64+.73*rng()),s+1.56+(rng()-.5)*1.25,shade,true);
            if(!lod&&j%4===0){stick(root,crest,.006,.003,shade,1);stick(crest,mid,.003,.001,shade,1);}
          }
        }else{
          const size=.20+.15*rng(),sy=(species===0?.14:.16)+.14*rng();
          tuft(top,size,sy,size*(.75+.31*rng()),fan);
          for(let j=0;j<(lod?3:9);j++){
            const side=fan+j*2.4,u=Math.cos(side),v=Math.sin(side);
            const begin=top.clone().add(vec(u*size*.73,(rng()-.5)*sy,v*size*.73));
            const tipP=begin.clone().add(vec(u*(.10+.10*rng()),.015+.12*rng(),v*(.10+.10*rng())));
            spray([begin,begin.clone().lerp(tipP,.52).add(vec(0,.035,0)),tipP],.068+.07*rng(),side+1.5,dark.clone().lerp(tip,.25+.54*rng()),false);
          }
        }
      }
    }
  }else if(species===1||species===4){
    const pine=species===4;stick(vec(0,0,0),vec(.02,1,0),.060,.01,bark);
    const tiers=pine?5:9;
    for(let j=0;j<tiers;j++){
      const u=j/tiers,y=(pine?.38:.11)+u*(pine?.56:.84),r=(pine?.88:1.05)*(1-u*.83);
      const rays=(lod?4:7)+(j%2);
      for(let i=0;i<rays;i++){
        const a=angle0+i*6.283/rays+2.398*j,reach=r*(.76+.26*rng());
        const p=vec(Math.cos(a)*reach,y+.04+(.08*rng()),Math.sin(a)*reach);
        stick(vec(.02*u,y-.035,0),p,pine?.02:.013,.005,bark);
        tuft(p.clone().multiply(vec(.76,1,.76)),reach*(pine?.46:.37),pine?.064:.060,reach*(pine?.46:.37),a);
      }
    }
    tuft(vec(.02,.956,0),.14,.06,.14);
  }else if(species===5){
    for(let i=0;i<6;i++){const a=i*2.399,r=.36+.20*rng();tuft(vec(r*Math.cos(a),.50+.13*rng(),r*Math.sin(a)),.52,.34+.12*rng(),.44,a);}
  }else{
    for(let j=0;j<(lod?11:29);j++){
      const a=angle0+j*2.399,r=.2+.75*rng(),top=vec(Math.cos(a)*r*.74,.65+.38*rng(),Math.sin(a)*r*.74);
      const base=vec(top.x*.32,0,top.z*.32);stick(base,top,.019,.006,tip,1);
      for(let k=0;k<3;k++){const start=base.clone().lerp(top,.22+.16*k);leaf(start,start.clone().add(vec(.38*Math.cos(a+k),.21,.38*Math.sin(a+k))),.05,dark.clone().lerp(tip,.65));}
      tuft(top,.065,.075,.05);
    }
  }
  const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(pos,3));g.setAttribute('color',new T.Float32BufferAttribute(rgb,3));
  g.setAttribute('foliar',new T.Float32BufferAttribute(foliar,1));g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));g.setIndex(index);g.computeVertexNormals();return g;
}

export function willowFronds(){
  const canvas=document.createElement('canvas');canvas.width=160;canvas.height=256;
  const ctx=canvas.getContext('2d'),rng=stream(7948);
  for(let i=0;i<12;i++){
    const startX=75+(rng()-.5)*55,endX=14+rng()*132,startY=rng()*32,endY=165+rng()*85;
    const bend=(rng()-.5)*27;
    const sample=t=>[startX+(endX-startX)*(1-Math.pow(1-t,1.9))+bend*Math.sin(Math.PI*t),startY+(endY-startY)*t];
    ctx.beginPath();ctx.strokeStyle='rgba(188,194,139,.94)';ctx.lineWidth=1.5;
    for(let k=0;k<=10;k++){const [x,y]=sample(k*.1);if(k)ctx.lineTo(x,y);else ctx.moveTo(x,y);}ctx.stroke();
    for(let j=0;j<15;j++){
      const t=(j+rng()*.6)/16,[x,y]=sample(t),sign=j%2===0?1:-1;
      const dx=sign*(4+rng()*11)*(1-.52*t),dy=9+rng()*13;
      const v=Math.round(136+rng()*102);ctx.fillStyle='rgb('+v+','+Math.min(255,v+11)+','+(v-18)+')';
      ctx.beginPath();ctx.moveTo(x,y);ctx.quadraticCurveTo(x+dx*.54+3,y+dy*.26,x+dx,y+dy);
      ctx.quadraticCurveTo(x+dx*.4-2.7,y+dy*.66,x,y);ctx.fill();
    }
  }
  const tex=new T.CanvasTexture(canvas);tex.colorSpace=T.SRGBColorSpace;return tex;
}
function leafyMaterial(uniforms){
  const sprig=leafTexture(twig,256,false),crown=leafTexture(canopy,384,true),willow=willowFronds(),needles=needleSprig();
  const mat=new T.MeshStandardMaterial({vertexColors:true,roughness:.94,metalness:0,side:T.DoubleSide});
  const depth=new T.MeshDepthMaterial({depthPacking:T.RGBADepthPacking,side:T.DoubleSide});
  depth.onBeforeCompile=s=>{
    s.uniforms.hzSprig={value:sprig};s.uniforms.hzWillow={value:willow};s.uniforms.hzNeedles={value:needles};
    s.vertexShader=s.vertexShader.replace('#include <common>','#include <common>\nattribute float foliar;varying vec2 hzUV;varying float hzLeaf;')
      .replace('#include <begin_vertex>','#include <begin_vertex>\nhzUV=uv;hzLeaf=foliar;');
    s.fragmentShader=s.fragmentShader.replace('#include <common>','#include <common>\nuniform sampler2D hzSprig,hzWillow,hzNeedles;varying vec2 hzUV;varying float hzLeaf;')
      .replace('#include <alphatest_fragment>','#include <alphatest_fragment>\nif(hzLeaf>4.5&&texture2D(hzNeedles,hzUV).a<.24)discard;if(hzLeaf>1.5&&hzLeaf<3.5){float a=hzLeaf>2.5?texture2D(hzWillow,hzUV).a:texture2D(hzSprig,hzUV).a;if(a<.33)discard;}');
  };
  mat.userData.silhouette=depth;
  mat.addEventListener('dispose',()=>{sprig.dispose();willow.dispose();needles.dispose();crown.dispose();depth.dispose();});
  mat.customProgramCacheKey=()=> 'hangzhou-branch-and-willow';
  mat.onBeforeCompile=s=>{
    s.uniforms.hzSprig={value:sprig};s.uniforms.hzWillow={value:willow};s.uniforms.hzNeedles={value:needles};s.uniforms.hzCrown={value:crown};s.uniforms.hzTime=uniforms.seconds;s.uniforms.hzNight=uniforms.night;
    s.vertexShader=s.vertexShader.replace('#include <common>','#include <common>\nuniform float hzTime;attribute float foliar;varying float hzLeaf;varying vec2 hzLeafUv;varying vec3 hzPoint;')
      .replace('#include <begin_vertex>',`#include <begin_vertex>
        if(foliar>2.5&&foliar<3.5){
          float tip=pow(1.-uv.y,1.45),phase=dot(instanceMatrix[3].xz,vec2(.045,.068))+dot(position.xz,vec2(2.1,1.6));
          transformed.x+=tip*(.015*sin(hzTime*.86+phase)+.006*sin(hzTime*1.38-phase*.61));
          transformed.z+=tip*.011*sin(hzTime*.74+phase*.91);
        }`)
      .replace('#include <project_vertex>','hzLeaf=foliar;hzLeafUv=uv;hzPoint=(modelMatrix*instanceMatrix*vec4(transformed,1.)).xyz;\n#include <project_vertex>');
    s.fragmentShader=s.fragmentShader.replace('#include <common>','#include <common>\nuniform sampler2D hzSprig,hzWillow,hzNeedles,hzCrown;uniform float hzNight;varying float hzLeaf;varying vec2 hzLeafUv;varying vec3 hzPoint;')
      .replace('#include <color_fragment>',`#include <color_fragment>
        float foliage=clamp(hzLeaf,0.,1.);
        vec2 surface=hzPoint.xz+hzPoint.y*vec2(.57,.72);
        vec3 coat=texture2D(hzCrown,surface/19.7).rgb;
        vec3 grain=texture2D(hzCrown,(surface.yx+vec2(.3,-.6)*hzPoint.y)/53.).rgb;
        diffuseColor.rgb*=mix(vec3(1.),vec3(.45+.80*coat.r+.23*grain.r,.48+.74*coat.r+.23*grain.r,.50+.73*coat.r+.21*grain.r),foliage);
        diffuseColor.rgb+=foliage*vec3(.018,.028,.006)*coat.g;
        if(hzLeaf>4.5){vec4 pinnae=texture2D(hzNeedles,hzLeafUv);if(pinnae.a<.24)discard;diffuseColor.rgb*=.80+.75*pinnae.rgb;}
        if(hzLeaf>1.5&&hzLeaf<3.5){vec4 leaf=hzLeaf>2.5?texture2D(hzWillow,hzLeafUv):texture2D(hzSprig,hzLeafUv);
          if(leaf.a<(hzLeaf>2.5?.19:.33))discard;diffuseColor.rgb*=.60+.53*leaf.rgb;}`)
      .replace('#include <lights_fragment_maps>','') // The landmark photography studio environment is only for architectural finishes.
      .replace('#include <opaque_fragment>',`outgoingLight*=mix(vec3(.99,1.,.94),vec3(.67,.76,.78),hzNight);
        outgoingLight+=diffuseColor.rgb*hzNight*vec3(.028,.082,.086)*max(.0,normal.y*.46+.54);
        if(hzLeaf>2.5&&hzLeaf<3.5)outgoingLight+=diffuseColor.rgb*.095*(1.-hzNight);
        #include <opaque_fragment>`);
  };
  return mat;
}
export function foliageMaterial(uniforms){return leafyMaterial(uniforms);}
export function makeTrees(geo,heightAt,uniforms,landmarks=[]){
  const group=new T.Group();group.name='杭州群落 · 湿地、湖岸、山林与茶丛';
  const buffer=geo.plantings||new Uint8Array(),view=new DataView(buffer.buffer,buffer.byteOffset,buffer.byteLength);
  const count=Math.floor(view.byteLength/8),cells=new Map(),size=370;
  // Detailed agricultural parcels have continuous, sloped hedges. Remove the
  // former scattered proxy shrubs only within a cell reached by a planted row.
  const teaBeds=new Set(),teaKey=(x,z)=>Math.floor(x/10)*65536+Math.floor(z/10);
  for(const plot of geo.groundDetail?.tea||[])for(const row of plot.rows){
    for(let j=2;j<row.length;j+=2){
      const x=plot.center[0]+row[j-2]*.1,z=plot.center[1]+row[j-1]*.1;
      const dx=(row[j]-row[j-2])*.1,dz=(row[j+1]-row[j-1])*.1,n=Math.max(1,Math.ceil(Math.hypot(dx,dz)/4));
      for(let k=0;k<=n;k++)teaBeds.add(teaKey(x+dx*k/n,z+dz*k/n));
    }
  }
  const removed=new Set(),sites=landmarks.filter(m=>m.heritage&&m.id!=='santan');
  for(let i=0;i<count;i++){const n=i*8,x=view.getInt16(n,true),z=view.getInt16(n+2,true),key=Math.floor(x/size)+','+Math.floor(z/size);
    if(sites.some(m=>{const [x0,z0,x1,z1]=m.envelope;return x>=x0&&x<=x1&&z>=z0&&z<=z1&&inRing(x,z,m.footprint);})){removed.add(i);continue;}
    if(view.getUint8(n+6)===5&&teaBeds.has(teaKey(x,z)))continue;
    if(!cells.has(key))cells.set(key,[]);cells.get(key).push(i);}
  const woody=leafyMaterial(uniforms);
  const groups=[],all=[],capacity=[105,580,2900],matrix=new T.Object3D(),tint=new T.Color();
  const forest=woodlandCanopies(geo,view,count,heightAt,group,woody,removed,uniforms);
  for(let sp=0;sp<names.length;sp++){
    groups[sp]=capacity.map((limit,lod)=>{
      const variants=sp<5?(lod===2?3:4):1;
      return Array.from({length:variants},(_,v)=>{
        let geom;
        if([0,1,3,4].includes(sp))geom=riversideTree(sp,lod,v+1);
        else if(lod===2)geom=sp===2?treeMesh(sp,2,v+1):canopyStand(T,v);
        else geom=treeMesh(sp,lod,v+1);
        const m=new T.InstancedMesh(geom,woody,Math.ceil(limit/variants*1.12));
        m.instanceMatrix.setUsage(T.DynamicDrawUsage);m.count=0;m.name=names[sp];m.frustumCulled=false;
        m.userData.farTree=lod===2;m.customDepthMaterial=woody.userData.silhouette;
        group.add(m);all.push(m);return m;
      });});
  }
  const previous=new T.Vector3(Infinity,0,0),lastDir=new T.Vector3(),dir=new T.Vector3(),yCache=new Float32Array(count).fill(NaN);
  function update(eye,camera){
    if(camera)camera.getWorldDirection(dir);
    if(previous.distanceToSquared(eye)<Math.max(9,eye.y*.016)**2&&dir.dot(lastDir)>.996)return;
    previous.copy(eye);lastDir.copy(dir);forest.update(eye,camera);
    for(const m of all)m.count=0;
    const far=camera?.aspect<.8?5900:7700,candidates=[];
    const cx=Math.floor(eye.x/size),cz=Math.floor(eye.z/size),extent=Math.ceil(far/size);
    for(let i=cx-extent;i<=cx+extent;i++)for(let j=cz-extent;j<=cz+extent;j++){
      const records=cells.get(i+','+j);if(!records)continue;
      const dx=(i+.5)*size-eye.x,dz=(j+.5)*size-eye.z,dist=Math.hypot(dx,dz);
      if(dist>far+size)continue;
      if(camera&&dist>size*2&&dir.x*dx+dir.z*dz+Math.max(0,-dir.y)*eye.y < dist*.34-size*.9)continue;
      candidates.push([dist,records]);
    }
    candidates.sort((a,b)=>a[0]-b[0]);
    for(const [,ids] of candidates)for(const id of ids){
      const n=id*8,x=view.getInt16(n,true),z=view.getInt16(n+2,true),seed=view.getUint8(n+7);
      const flat=(eye.x-x)**2+(eye.z-z)**2;
      if(flat>far*far||(flat>4700**2&&seed%6)||(flat>2800**2&&seed%3))continue;
      if(Number.isNaN(yCache[id]))yCache[id]=heightAt(x,z);const y=yCache[id],d2=flat+(y-eye.y)**2;
      if(d2>far*far||forest.replaces(id,eye))continue;
      if(d2>90000&&camera){
        const facing=(x-eye.x)*dir.x+(z-eye.z)*dir.z+(y-eye.y)*dir.y;
        if(facing<Math.sqrt(d2)*(camera.aspect>1.7?.56:.62)-25)continue;
      }
      const h=view.getUint8(n+4)*.1,crown=view.getUint8(n+5)*.1,d=Math.sqrt(d2),pixels=h*900/Math.max(8,d);
      let lod=d<90||pixels>50&&d<335?0:d<450||pixels>14&&d<1050?1:2;const sp=view.getUint8(n+6),set=groups[sp];
      let variants=set[lod],m=variants[(seed+id)%variants.length];
      while(m.count>=m.instanceMatrix.count&&lod<2){variants=set[++lod];m=variants[(seed+id)%variants.length];}
      if(m.count>=m.instanceMatrix.count)continue;
      if(lod===2&&h*1050/d<1.65)continue;
      matrix.position.set(x,y-.08,z);matrix.scale.set(crown,h,crown*(.89+.22*(seed%79)/79));matrix.rotation.y=seed/255*6.28;matrix.updateMatrix();
      let i=m.count++;m.setMatrixAt(i,matrix.matrix);
      tint.setRGB(.80+.26*(seed%23)/22,.84+.18*(seed%31)/30,.77+.20*(seed%19)/18);
      if(lod===2)tint.multiplyScalar(.90);
      m.setColorAt(i,tint);
    }
    for(const m of all){m.visible=m.count>0;m.instanceMatrix.needsUpdate=true;if(m.instanceColor)m.instanceColor.needsUpdate=true;}
  }
  return {group,count:count-removed.size,sourceCount:count,removedAtLandmarks:removed.size,update};
}
