import * as T from 'three';
import {bundFront} from './bund-fronts.js';
import {magnoliaTower} from './magnolia-tower.js';
import {scoreGLSL} from './places.js';
import {facadeFiltering,facadeSurfaces} from '../architectural-surface.js';
import {districtFinish,mappedFinish,streetElevationGLSL} from '../district-finishes.js';
import {roofLighting} from '../hangzhou/city-fixtures.js';
import {fixtureGLSL} from './bund-show.js';

export function rings(flatRings){
  return (flatRings||[]).map(flat=>{
    const pts=[];
    for(let i=0;i+1<flat.length;i+=2){
      if(!pts.length||pts.at(-1).x!==flat[i]||pts.at(-1).y!==flat[i+1])pts.push(new T.Vector2(flat[i],flat[i+1]));
    }
    if(pts.length>2&&pts[0].equals(pts.at(-1)))pts.pop();
    return pts;
  }).filter(r=>r.length>=3);
}
export function hash(token){
  let a=2166136261;for(const c of String(token))a=Math.imul(a^c.charCodeAt(0),16777619);return a>>>0;
}
export function extent(flat){
  let x0=Infinity,z0=Infinity,x1=-Infinity,z1=-Infinity;
  for(let i=0;i<flat.length;i+=2){const x=flat[i],z=flat[i+1];x0=Math.min(x0,x);x1=Math.max(x1,x);z0=Math.min(z0,z);z1=Math.max(z1,z);}
  return {x0,z0,x1,z1,x:(x0+x1)/2,z:(z0+z1)/2};
}
export function contains(flat,x,z){
  let ok=false;
  for(let i=0,j=flat.length-2;i<flat.length;j=i,i+=2){
    if((flat[i+1]>z)!==(flat[j+1]>z)&&x<(flat[j]-flat[i])*(z-flat[i+1])/(flat[j+1]-flat[i+1])+flat[i])ok=!ok;
  }return ok;
}
const colourCache=new Map();
function encodedColour(value,fallback){
  const v=String(value||fallback).toLowerCase().trim().split(';')[0];
  const paint=/^#([0-9a-f]{6}|[0-9a-f]{3})$/i.test(v)||v in T.Color.NAMES?v:fallback;
  if(!colourCache.has(paint)){
    const c=new T.Color(paint);colourCache.set(paint,[c.r,c.g,c.b].map(q=>Math.round(255*q)));
  }return colourCache.get(paint);
}
function form(b,x,z,h,seed){
  const use=String(b.kind||'')+' '+(b.name||'');
  if(/warehouse|industrial|factory|hangar|shed|厂房|仓库/i.test(use))return 5;
  if(h<78&&((b.historic&&b.historic!=='no')||/外滩|洋行|邮政|总会|领事馆|公馆|银行大楼|饭店北楼/.test(use)))return 6;
  if(/office|hotel|tower|银行|金融|大厦|写字楼|酒店/i.test(use)||h>132)return 0;
  if(/school|hospital|college|museum|civic|university|station|剧院|剧场|医院|学校|交通|体育/i.test(use))return 3;
  if(/retail|mall|commercial|shopping|商场|百货/i.test(use))return h>64?0:2;
  const historicBund=x> -880&&x<280&&z>-430&&z<1440;
  if(historicBund&&h>18&&h<65)return 6;
  if(h<19&&x<150&&(/brick|terrace|house|里弄|里$|坊$/.test(use+' '+b.material)||seed%5<2))return 4;
  return h>65&&((x>360&&z<1350)||seed%5<2)?0:1;
}
function blockMaterial(uniforms){
  return new T.ShaderMaterial({uniforms,side:T.DoubleSide,
    vertexShader:`attribute vec3 finish,roofEdge;attribute vec4 fabric;attribute vec3 faceData;varying vec3 tint,info,p,n,eaves;varying vec4 style,cue;
      uniform float night,show;
      ${scoreGLSL}
      void main(){tint=finish;style=fabric;eaves=roofEdge*.0625;info=faceData;p=position;n=normal;cue=night>.5?shShow(p.xz,show):vec4(0.);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`varying vec3 tint,info,p,n,eaves;varying vec4 style,cue;
      uniform float night,show,clay;
      ${scoreGLSL}
      ${facadeFiltering}
      ${facadeSurfaces}
      ${streetElevationGLSL}
      ${fixtureGLSL}
      float rand(vec2 v){vec3 g=fract(vec3(v.xyx)*vec3(.1031,.1137,.0943));g+=dot(g,g.yzx+33.33);return fract((g.x+g.y)*g.z);}
      float band(float x,float w){float a=clamp(fwidth(x),.0001,1.0),l=x-a*.5,h=x+a*.5;
        return clamp(((floor(h)-floor(l))*w+min(fract(h),w)-min(fract(l),w))/a,0.,1.);}
      void main(){
        float f=style.x,seed=style.y,roof=info.z,height=style.z;
        float wall=1.-step(.5,roof),office=1.-step(.49,abs(f)),res=1.-step(.49,abs(f-1.));
        float retail=1.-step(.49,abs(f-2.)),red=1.-step(.49,abs(f-4.)),industry=1.-step(.49,abs(f-5.)),stone=step(5.5,f);
        float facadeU=info.x,facadeV=info.y,course=mix(3.12,3.90,office+stone)+1.5*industry;
        vec2 panes=vec2(facadeU/(mix(3.05,2.20,office)+industry*1.8+stone*.46),facadeV/course);
        float s=band(panes.x+.09,mix(.46,.91,office)+stone*.04+retail*.15);
        float a=band(panes.y+.02,mix(.55,.87,office)-stone*.04);
        float window=s*a*wall;
        vec2 pane=floor(panes+.035);
        float d=distance(cameraPosition,p),detail=1.-smoothstep(120.,1550.,d);
        float glassAz=n.x*.42+n.z*.38;
        float sky=mix(.30,.85,smoothstep(0.,height,facadeV))+.10*sin(glassAz*7.+seed*20.);
        vec3 base=tint,glaze=mix(vec3(.050,.094,.112),vec3(.246,.334,.355),sky);
        glaze=mix(glaze,vec3(.038,.046,.051)+.048*sky,.61*stone+.43*red);
        float masonry=band(facadeV/.49,.96)*band(facadeU/1.00+.5*mod(floor(facadeV/.49),2.),.975);
        base*=mix(1.,.87+.13*masonry,(stone+red)*detail);
        float lint=band(panes.y+.07,.067)*(1.-office),pilaster=(1.-band(panes.x*.333+.14,.92))*stone;
        base+= (lint*.055+pilaster*.086)*wall;
        float cornice=(1.-smoothstep(.1,.65,abs(height-facadeV-.6)))*wall*(stone+retail+res*.48);
        base+=cornice*.16;
        vec3 c=mix(base,glaze,window*.95);
        float kind=office>.5?0.:res>.5?1.:industry>.5?3.:red>.5?7.:stone>.5?2.:5.;
        vec3 skin=tint;
        float glassness=0.,aperture=0.,lift=0.,blend=0.,bay=0.,unique=0.;vec2 lattice=vec2(0.),pixel=vec2(0.);
        if(wall>.5){
          cityWallSkin(skin,glassness,vec4(kind,floor(seed*997.),course,height),vec2(style.w,0.),info.xy,p,lattice,pixel,aperture,lift,blend,bay,unique);
          c=mix(skin,c,stone*.41+red*.19+.11);
          vec3 eyeDir=reflect(normalize(p-cameraPosition),n);
          float skyLine=.24+.14*sin(eyeDir.x*22.+eyeDir.z*16.+seed*11.)+.05*cos(eyeDir.z*53.);
          float glassSky=smoothstep(-.08,.14,eyeDir.y+facadeV/max(height,16.)*.34-skyLine);
          c*=mix(1.,.47+.75*glassSky,glassness*.94);
          window=aperture;
          if(night<.5)c=streetElevation(c,tint,info.xy,height,style.w,kind,floor(seed*997.),n,p,window);
        }
        if(roof>.5){
          float rib=band(facadeU/.37,.85);c=base*(1.-.12*(red+industry)*detail*(1.-rib));
          cityRoofSkin(c,glassness,kind,1.,info.xy);
        }
        float sun=.42+.59*max(0.,dot(n,normalize(vec3(-.65,.74,.35))))+.09*max(0.,n.y);
        c*=sun*(.82+.18*smoothstep(0.,7.,facadeV+3.*roof));
        if(night>.5){
          vec2 roomsGrid=floor(lattice);float occupancy=rand(roomsGrid+floor(seed*413.));
          float distanceBlend=smoothstep(.4,1.75,max(fwidth(panes.x),fwidth(panes.y)));
          float tenancy=rand(floor(roomsGrid/vec2(3.,2.))+floor(seed*72.));
          float rooms=mix(smoothstep(.62,.92,occupancy+.32*(tenancy-.5))*(.14+.67*tenancy),.092,distanceBlend);
          vec3 lamp=mix(vec3(.65,.33,.11),vec3(.27,.42,.49),rand(floor(roomsGrid/vec2(4.,2.))+floor(seed*71.)));
          c=c*.079+vec3(.0039,.0068,.013);
          c+=window*(rooms*lamp*(.76+.19*res)+.015*vec3(.31,.44,.62));
          if(wall>.5)c+=shExterior(f,seed,info.xy,max(style.w,1.),height,p,window,show,cue);
          if(roof>.5&&roof<1.5){
            float side=min(eaves.x,min(eaves.y,eaves.z)),metres=max(length(dFdx(p.xz)),length(dFdy(p.xz)));
            float line=shFitting(side,.55,clamp(metres,.12,7.));
            float spill=.16*exp(-side/3.)+.12*smoothstep(2.4,14.,metres);
            vec3 glow=shLight(cue);
            if(stone>.5||red>.5)glow=mix(glow,vec3(1.27,.65,.27)*dot(cue,vec4(.64,.89,.63,.58)),.71);
            c+=glow*(line*.68+spill)*(.48+.51*seed)*shCircuit(f,seed,p.xz,show);
          }
          c+=stone*wall*vec3(.74,.37,.126)*(.069+.36*pilaster+.22*lint+.4*cornice);
          c+=wall*red*vec3(.18,.085,.031)*(.10+.26*lint)+roof*base*.032;
        }
        if(roof>2.5){
          float glassPart=1.-step(.48,abs(roof-4.)),trim=1.-step(.48,abs(roof-5.)),signal=step(7.5,roof);
          float copper=1.-step(.48,abs(roof-6.));
          c=tint*sun;
          vec3 viewRay=reflect(normalize(p-cameraPosition),n);
          c=mix(c,c*(.49+smoothstep(-.15,.38,viewRay.y))+.026,glassPart+.48*copper);
          if(night>.5){
            float comb=cos(p.z*.51+p.x*.24),uplight=.19+.72*pow(.5+.5*comb,3.);
            float chase=shFront(show/6.-p.z*.00086-facadeV/max(height,6.)*.49);
            vec3 wash=mix(vec3(1.40,.69,.23)*(.45+dot(cue,vec4(.61,.91,.53,.63))),shLight(cue),.19);
            c=tint*.086+wash*((.23+.74*uplight)*(.57+.62*chase)*(.44+1.85*trim+.17*copper))*(1.-glassPart);
            c+=glassPart*tint*vec3(.2,.41,.53)+vec3(1.19,.71,.32)*(glassPart*(.12+.28*uplight)+signal*.8);
          }
        }
        c=mix(c,vec3(.70,.695,.65)*sun,clay);
        float fog=1.-exp(-pow(d*.000054,1.27));
        c=mix(c,mix(vec3(.56,.68,.71),vec3(.033,.048,.074),night),clamp(fog,0.,.74));
        gl_FragColor=vec4(c,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`});
}
function tileGeometry(rows,rich){
  const pos=[],norm=[],finish=[],fabric=[],uv=[],edges=[],indices=[];
  function vert(x,y,z,nx,ny,nz,col,u,v,roof,style,eave){
    const j=pos.length/3;pos.push(x,y,z);norm.push(nx,ny,nz);finish.push(...col);fabric.push(...style);uv.push(u,v,roof);
    for(const m of eave||[800,800,800])edges.push(Math.min(65535,Math.round(m*16)));return j;
  }
  for(const row of rows){
    if(bundFront(row,vert,indices)||magnoliaTower(row,vert,indices))continue;
    const {b,x,z,base,top,h,f,seed,facade,cap}=row;
    const ro=rings(b.rings);if(!ro.length)continue;
    const shape=ro[0],points=ro.flat(),triangles=T.ShapeUtils.triangulateShape(shape,ro.slice(1));
    const style=[f,(seed%997)/997,h,0];
    const pitched=rich&&ro.length===1&&(b.roofShape==='gabled'||b.roofShape==='hipped'||(f===4&&h<18))&&shape.length===4;
    const rise=pitched?Math.min(3.2,h*.17):0,wallTop=top-rise;
    for(const [ri,ring] of ro.entries()){
      const orientation=Math.sign(T.ShapeUtils.area(ring))*(ri?-1:1);
      for(let i=0;i<ring.length;i++){
        const a=ring[i],e=ring[(i+1)%ring.length],dx=e.x-a.x,dz=e.y-a.y,len=Math.hypot(dx,dz);
        if(len<.01)continue;const nx=orientation*dz/len,nz=-orientation*dx/len,j=pos.length/3;
        style[3]=len;
        const ay=row.groundAt?row.groundAt(a.x,a.y):base,ey=row.groundAt?row.groundAt(e.x,e.y):base;
        vert(a.x,ay,a.y,nx,0,nz,facade,0,0,0,style);vert(e.x,ey,e.y,nx,0,nz,facade,len,0,0,style);
        vert(e.x,wallTop,e.y,nx,0,nz,facade,len,h-rise,0,style);vert(a.x,wallTop,a.y,nx,0,nz,facade,0,h-rise,0,style);
        indices.push(j,j+1,j+2,j,j+2,j+3);
      }
    }
    if(pitched){
      const sides=shape[0].distanceToSquared(shape[1])<shape[1].distanceToSquared(shape[2])?[0,2]:[1,3];
      const ridge=sides.map(i=>shape[i].clone().lerp(shape[(i+1)%4],.5));
      for(let i=0;i<4;i++){
        const a=shape[i],e=shape[(i+1)%4],one=ridge[a.distanceToSquared(ridge[0])<a.distanceToSquared(ridge[1])?0:1],two=ridge[e.distanceToSquared(ridge[0])<e.distanceToSquared(ridge[1])?0:1];
        const j=pos.length/3,side=sides.includes(i),c=side?facade:cap;
        for(const [q,y] of [[a,wallTop],[e,wallTop],[two,top],[one,top]])vert(q.x,y,q.y,.12,.95,.10,c,q.x,q.y,1,style);
        indices.push(j,j+1,j+2);if(one!==two)indices.push(j,j+2,j+3);
      }
    }else{
      for(const triangle of triangles)triangle.reverse();
      roofLighting(ro,points,triangles,(idx,eave)=>{
        const q=points[idx];indices.push(vert(q.x,top,q.y,0,1,0,cap,q.x,q.y,1,style,eave));
      });
      // Low parapets and plant enclosures follow each real roof's own long axis.
      // Check all corners and edge midpoints against its footprint and courtyards.
      if(rich&&Math.hypot(x,z)<5800&&h>12&&shape.length<115){
        const face=shape.reduce((best,a,i)=>{const e=shape[(i+1)%shape.length],len=a.distanceTo(e);
          return len>best.len?{a,e,len}:best;},{len:0});
        if(face.len>6){
          const axis=face.e.clone().sub(face.a).normalize(),across=new T.Vector2(-axis.y,axis.x);
          const inside=p=>contains(b.rings[0],p.x,p.y)&&!b.rings.slice(1).some(r=>contains(r,p.x,p.y));
          const count=f===5?3:seed%6===0?2:1;
          for(let vi=0;vi<count;vi++){
            const w=Math.min(5.4,Math.max(1.35,(row.x1-row.x0)*.073)),d=Math.min(8.2,Math.max(2.2,(row.z1-row.z0)*.10));
            const mid=new T.Vector2(x,z).addScaledVector(axis,(vi-(count-1)/2)*d*2.7);
            const corners=[[-1,-1],[1,-1],[1,1],[-1,1]].map(([du,dv])=>mid.clone().addScaledVector(axis,du*d).addScaledVector(across,dv*w));
            if(!inside(mid)||corners.some((p,i)=>!inside(p)||!inside(p.clone().lerp(corners[(i+1)%4],.5))))continue;
            const up=top+(f===5?1.05:Math.min(3.2,.6+h*.019)),cover=cap.map(v=>Math.max(1,Math.round(v*.71)));
            for(let i=0;i<4;i++){
              const a=corners[i],e=corners[(i+1)%4],delta=e.clone().sub(a).normalize(),k=pos.length/3;
              for(const [p,y] of [[a,top],[e,top],[e,up],[a,up]])vert(p.x,y,p.y,delta.y,0,-delta.x,cover,p.x,p.y,2,style);
              indices.push(k,k+1,k+2,k,k+2,k+3);
            }
            const k=pos.length/3;for(const p of corners)vert(p.x,up,p.y,0,1,0,cap,p.x,p.y,2,style);
            indices.push(k,k+2,k+1,k,k+3,k+2);
          }
        }
      }
    }
  }
  const geometry=new T.BufferGeometry();
  for(const [key,arr,dim] of [['position',pos,3],['normal',norm,3],['fabric',fabric,4],['faceData',uv,3]])geometry.setAttribute(key,new T.Float32BufferAttribute(arr,dim));
  geometry.setAttribute('roofEdge',new T.Uint16BufferAttribute(edges,3));
  geometry.setAttribute('finish',new T.Uint8BufferAttribute(finish,3,true));geometry.setIndex(indices);geometry.computeBoundingSphere();return geometry;
}
export function buildCityBlocks(records,heightAt,landmarks,uniforms,observeRoof,groundAt){
  const group=new T.Group(),tiles=new Map(),lookup=new Map(),occluders=[],excluded=new Set(landmarks.flatMap(m=>m.excludeOsmIds||[]).map(String)),ids=new Set(landmarks.map(m=>m.id));
  for(const b of records){
    if(ids.has(b.landmark)||excluded.has(String(b.id))||!b.rings?.[0]?.length)continue;
    const bounds=extent(b.rings[0]),{x,z}=bounds,seed=hash(b.id),h=Math.max(1.2,+b.height||9),ground=heightAt(x,z);
    const f=form(b,x,z,h,seed),pair=districtFinish(f,x,z,seed),facade=encodedColour(b.colour||b.color||mappedFinish(b.material),pair[0]);
    let cap=encodedColour(b.roofColour,pair[1]);
    if(observeRoof&&!b.roofColour){
      const paint=new T.Color().setRGB(cap[0]/255,cap[1]/255,cap[2]/255);
      const observed=observeRoof(b,x,z,[bounds.x0,bounds.z0,bounds.x1,bounds.z1],paint);
      cap=[observed.r,observed.g,observed.b].map(v=>Math.round(v*255));
    }
    const lift=+b.base||0;
    let foundation=ground;
    if(groundAt&&typeof b.rings[0][0]==='number')for(let i=0;i+1<b.rings[0].length;i+=2)foundation=Math.max(foundation,groundAt(b.rings[0][i],b.rings[0][i+1]));
    const top=groundAt?foundation+lift+h:ground+h;
    const row={...bounds,b,base:ground+lift,top,h,f,seed,facade,cap,groundAt:groundAt?(px,pz)=>Math.min(groundAt(px,pz),top-.4):null};if(row.top<=row.base)continue;
    occluders.push(row);
    const size=800,key=Math.floor(x/size)+':'+Math.floor(z/size);let tile=tiles.get(key);
    if(!tile){tile={key,x:(Math.floor(x/size)+.5)*size,z:(Math.floor(z/size)+.5)*size,rows:[],mesh:null};tiles.set(key,tile);}
    tile.rows.push(row);
    for(let i=Math.floor(bounds.x0/120);i<=Math.floor(bounds.x1/120);i++)for(let j=Math.floor(bounds.z0/120);j<=Math.floor(bounds.z1/120);j++){
      const k=i+':'+j;if(!lookup.has(k))lookup.set(k,[]);lookup.get(k).push(row);
    }
  }
  const material=blockMaterial(uniforms),fs=new T.Frustum(),matrix=new T.Matrix4(),sphere=new T.Sphere(),center=new T.Vector3();
  const residents=new Set(),lastEye=new T.Vector3(Infinity,0,0),lastRotation=new T.Quaternion();let needs=true,aspect=0;
  function update(eye,camera,settle=false){
    if(!needs&&!settle&&aspect===camera.aspect&&lastEye.distanceToSquared(eye)<1&&lastRotation.angleTo(camera.quaternion)<.0005)return false;
    lastEye.copy(eye);lastRotation.copy(camera.quaternion);aspect=camera.aspect;
    fs.setFromProjectionMatrix(matrix.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));const wanted=[];
    for(const tile of tiles.values()){
      center.set(tile.x,80,tile.z);const dist=eye.distanceTo(center);sphere.set(center,795);
      if((dist<1700||fs.intersectsSphere(sphere))&&dist<Math.max(16200,eye.y*3.4))wanted.push({tile,dist});
    }
    wanted.sort((a,b)=>a.dist-b.dist);const live=new Set(wanted.map(e=>e.tile));
    for(const tile of residents)tile.mesh.visible=live.has(tile);
    let built=0,start=performance.now();
    for(const {tile,dist} of wanted){
      if(tile.mesh)continue;
      if(!settle&&built>0&&performance.now()-start>6)break;
      tile.mesh=new T.Mesh(tileGeometry(tile.rows,true),material);group.add(tile.mesh);residents.add(tile);built++;
    }
    if(residents.size>live.size+90){
      for(const tile of residents)if(!live.has(tile)&&residents.size>live.size+38){tile.mesh.geometry.dispose();group.remove(tile.mesh);tile.mesh=null;residents.delete(tile);}
    }
    needs=built>0;return needs;
  }
  function ceiling(x,z){
    let y=heightAt(x,z);for(const b of lookup.get(Math.floor(x/120)+':'+Math.floor(z/120))||[]){
      if(x>=b.x0&&x<=b.x1&&z>=b.z0&&z<=b.z1&&b.top>y&&contains(b.b.rings[0],x,z)&&!b.b.rings.slice(1).some(r=>contains(r,x,z)))y=b.top;
    }return y;
  }
  return {group,update,ceiling,count:occluders.length,occluders,dispose(){for(const t of residents)t.mesh.geometry.dispose();material.dispose();}};
}

