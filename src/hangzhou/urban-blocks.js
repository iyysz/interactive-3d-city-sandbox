import * as T from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {riverScore} from './illumination.js';
import {cityScoreGLSL,cityColourGLSL} from './city-show.js';
import {cityFixturesGLSL,roofLighting,pitchedEaves} from './city-fixtures.js';

import {architecture} from './building-forms.js';
import {roofPlan,roofTriangles,facadeSetback} from './building-carpentry.js';
import {architectureGLSL,loadPanels,makeCraftTiles} from './building-day.js';
import {facadeFiltering} from '../architectural-surface.js';
import {streetElevationGLSL} from '../district-finishes.js';

// Every surface uses the source footprint in metres. A local facade coordinate
// follows each wall, so glazing follows curved pavilions and oblique streets.
export function ringsOf(record){
  return (record.rings||[]).map(flat=>{
    const ring=[];
    for(let i=0;i<flat.length;i+=2){
      const x=flat[i],z=flat[i+1],last=ring.at(-1);
      if(!last||last.x!==x||last.y!==z)ring.push(new T.Vector2(x,z));
    }
    if(ring.length>2&&ring[0].equals(ring.at(-1)))ring.pop();
    return ring;
  }).filter(r=>r.length>=3);
}

export function hash(text){
  let h=2166136261;
  for(const c of String(text))h=Math.imul(h^c.charCodeAt(0),16777619);
  return h>>>0;
}
export function inRing(x,z,ring){
  let inside=false;
  for(let i=0,j=ring.length-1;i<ring.length;j=i++){
    const a=ring[i],b=ring[j];
    if((a.y>z)!==(b.y>z)&&x<(b.x-a.x)*(z-a.y)/(b.y-a.y)+a.x)inside=!inside;
  }
  return inside;
}
export function extent(ring){
  let x0=Infinity,z0=Infinity,x1=-Infinity,z1=-Infinity;
  for(const p of ring){x0=Math.min(x0,p.x);x1=Math.max(x1,p.x);z0=Math.min(z0,p.y);z1=Math.max(z1,p.y);}
  return [x0,z0,x1,z1];
}

const colors=[
  ['#637f91','#728e9a','#657b7c','#80a0a9','#4e7989','#78919d','#637e94'],
  ['#c9b6a2','#b69f95','#c7c4b7','#c5c5b0','#a89e91','#a6b6ac','#c6aa98','#9faeae'],
  ['#d0c9b8','#c9ccbe','#b9c6c4','#d2c2ac','#aebcbd'],
  ['#cac4ac','#b4babb','#b1c2c3','#b4bab2','#bbb5a7'],
  ['#bdc4b6','#c6c9bd','#d1baad','#bfc6ba','#b8c8c6'],
  ['#d3cec0','#c9c9c2','#d8cdaf','#bbbfba','#c3cacf']
].map(group=>group.map(c=>new T.Color(c)));
const roofTint=new T.Color(),white=new T.Color('#e4e6dc');
const annexIds=new Set(['w626838541','w626838543']);
const colourCache=new Map();
function paint(raw){
  if(!raw)return null;
  const value=String(raw).trim().toLowerCase().split(';')[0].trim().replace('grey','gray');
  if(!/^#(?:[a-f0-9]{3}|[a-f0-9]{6})$/.test(value)&&!(value in T.Color.NAMES))return null;
  if(!colourCache.has(value))colourCache.set(value,new T.Color(value));
  return colourCache.get(value);
}

function lightingPlan(row,type,seed,h,x,z){
  const district=(cx,cz,rx,rz)=>Math.exp(-(((x-cx)/rx)**2+((z-cz)/rz)**2));
  const north=district(-1150,-1500,2500,1810),south=district(1150,650,2900,1870),west=district(-5200,3200,2400,1660);
  const influence=Math.max(north,south*.9,west*.64);
  const hotel=/hotel|旅馆|酒店/.test(row.kind),hospital=/医院|hospital|clinic/.test(row.kind);
  const use=hotel?6:hospital?7:type;
  const chance=[.32,.40,.36,.12,.19,.22,.44,.50][use];
  const rooms=chance*(.55+((seed>>>11)%117)*.009);
  // Every mapped building has an exterior circuit. The same score reaches
  // office media walls, residential stairs/eaves, industrial clerestories and
  // the lower-power fittings of campuses and hospitals.
  const circuit=[0,1,4,3,6,5,7,6][use];
  const level=[1.72,1.27,1.48,1.03,.90,1.13,1.25,.82][use];
  const dimmer=use===1?.41+.81*((seed>>>11)%173)/172:.78+.38*((seed>>>11)%173)/172;
  const power=level*dimmer*(1.+influence*.19);
  return [use,circuit,power,rooms];
}
function finishGeo(attr){
  const geo=new T.BufferGeometry();
  for(const [key,[array,size]] of Object.entries(attr))
    geo.setAttribute(key,new T.Float32BufferAttribute(array,size));
  geo.computeBoundingSphere();return geo;
}

function facadeMaterial(uniforms){
  return new T.ShaderMaterial({uniforms:{...uniforms,showSeconds:uniforms.showSeconds||uniforms.seconds},side:T.DoubleSide,
    vertexShader:`
      ${cityScoreGLSL}
      uniform float night,showSeconds;attribute vec3 roofEdge;varying vec3 vEave;varying vec4 vCue;
      attribute vec3 archData;varying vec3 vArch;attribute vec3 facade;attribute vec3 tint;attribute vec4 pattern,lighting;
      varying vec3 vW,vN,vFacade,vTint;varying vec4 vPattern,vLight;
      void main(){vArch=archData;vEave=roofEdge;vCue=night>.5?hzScore(position.xz,showSeconds):vec4(0.);vW=position;vN=normal;vFacade=facade;vTint=tint;vPattern=pattern;vLight=lighting;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`
      ${architectureGLSL}
      varying vec3 vW,vN,vFacade,vTint;varying vec4 vPattern,vLight;
      uniform float night,seconds,clay,showSeconds;varying vec4 vCue;varying vec3 vEave;
      ${riverScore}
      ${cityColourGLSL}
      ${cityFixturesGLSL}
      float randomCell(vec2 p){return fract(sin(dot(p,vec2(19.31,41.73)))*4378.545);}
      float centerBand(float p,float width){
        float footprint=max(fwidth(p),.001),d=abs(fract(p)-.5);
        float covered=1.-smoothstep(width-.5*footprint,width+.5*footprint,d);
        return mix(covered,width*2.,smoothstep(.38,1.18,footprint));
      }
      void main(){
        vec3 n=normalize(vN);float roof=step(.5,vFacade.z),family=vPattern.x,seed=vPattern.y,h=vPattern.z;
        float isTower=1.-step(.5,family),apartment=1.-step(.4,abs(family-1.)),industrial=1.-step(.4,abs(family-3.));
        float spacing=mix(mix(3.7,3.0,apartment),mix(2.3,3.55,seed),isTower);
        float floorH=mix(mix(4.1,3.05,apartment),5.15,industrial);
        vec2 grid=vec2(vFacade.x/spacing,vFacade.y/floorH);
        float horizontal=centerBand(grid.y,mix(mix(.32,.345,apartment),.435,isTower));
        float vertical=centerBand(grid.x,mix(mix(.32,.235,apartment),.462,isTower));
        float windows=horizontal*vertical*(1.-roof);
        windows*=mix(1.,.38+.60*smoothstep(.49,.77,vFacade.y/max(h,1.)),industrial);
        float orient=clamp(.49+.65*dot(n,normalize(vec3(-.66,.70,.43))),.0,1.);
        float ao=mix(.81,1.,smoothstep(0.,14.,vFacade.y));
        float reflected=.5+.5*sin(dot(n.xz,normalize(cameraPosition.xz-vW.xz+vec2(.2)))*5.1+seed*4.);
        float glazingTint=.27+.36*reflected+.28*smoothstep(.0,.93,vFacade.y/max(h,1.))+.09*sin(vW.y*.061+seed*6.);
        vec3 glass=mix(vec3(.016,.059,.085),vec3(.215,.36,.42),glazingTint);
        float core=.5+.5*cos(floor(grid.x/3.)*3.1+seed*8.);
        vec3 day=mix(vTint*(.38+.60*orient),glass*(.52+.49*orient)*(.85+.14*core),windows)*ao;
        float lowerCourse=1.-smoothstep(.018,.11+fwidth(grid.y),fract(grid.y));
        day*=1.-lowerCourse*(.16+.19*apartment)*(1.-roof);
        float relatives=vLight.x,program=vLight.y,power=vLight.z,rooms=vLight.w;
        float ratio=clamp(vFacade.y/max(h,2.),0.,1.),face=clamp(vFacade.x/max(vPattern.w,1.),0.,1.);
        float grazing=pow(1.-abs(dot(n,normalize(cameraPosition-vW))),3.);
        float balcony=hzBand(grid.y-.015,.105)*apartment;
        float shopFront=1.-smoothstep(3.7,6.3,vFacade.y);
        float commercial=1.-step(.4,abs(family-2.));
        float school=1.-step(.4,abs(family-4.));
        float retailPane=hzBand(grid.x*.77+.10,.83)*hzBand(grid.y+.03,.83);
        float podium=(.20*apartment+.87*commercial+.34*isTower)*shopFront*(1.-roof);
        day=mix(day,glass*(.67+.22*orient),podium*retailPane*.75);
        day+=glass*.11*grazing*windows;
        day*=1.-.17*balcony;
        float annex=step(7.5,relatives);
        float pavilionPane=hzBand(vFacade.x/2.7+.05,.86)*hzBand(vFacade.y/3.8+.1,.72);
        if(annex>.5&&roof<.5){
          vec3 bronzeGlass=mix(vec3(.054,.038,.023),vec3(.215,.175,.109),glazingTint);
          day=mix(vTint*(.41+.39*orient),bronzeGlass,pavilionPane);
        }
        if(night<.5&&annex<.5)day=hzDaySkin(vTint,vW,n,vFacade,vPattern,orient);
        vec3 nocturne=day;
        if(night>.5){
          float faceId=floor(dot(n.xz,vec2(14.,19.))+.5);
          vec2 adr=vec2(floor(seed*731.)+faceId*1.3,floor(seed*451.)+faceId*.67);
          float idle=hzRand(adr+91.);float population=rooms*(.72+.36*idle);
          vec2 unit=apartment>.5?vec2(1.3+1.5*seed,1.):isTower>.5?vec2(3.+3.2*seed,1.):vec2(2.8,1.);
          if(relatives==6.)unit=vec2(1.55,1.);
          float groups=hzOccupied(grid,unit,adr,population);
          float wing=hzOccupied(grid,vec2(5.+4.*seed,5.),adr+62.,.75);
          float desk=hzOccupied(grid,vec2(1.5,1.),adr+19.,.66);
          float occupancy=groups*(.22+.78*wing)*(.20+.80*desk);
          float stair=hzBand(grid.x/(11.+seed*4.)+seed,.085);
          float curtain=hzBand(grid.x*1.03+.11,.79)*hzBand(grid.y+.11,.63);
          vec3 warm=mix(vec3(.70,.32,.105),vec3(1.08,.75,.39),seed);
          vec3 work=mix(vec3(.39,.60,.69),vec3(.98,.85,.62),.15+.62*seed);
          vec3 room=mix(work,warm,.78*apartment+.17*commercial);
          if(relatives==6.)room=mix(warm,vec3(1.18,.62,.25),.60);
          if(relatives==7.)room=mix(vec3(.39,.67,.66),work,.42);
          float exposed=windows*(.17+.83*curtain);
          float lift=(.19*apartment+.1*school)*stair*(.44+.56*hzBand(grid.y/3.,.56));
          float shopGroup=hzOccupied(vec2(grid.x,0.),vec2(4.5,1.),adr+37.,.73);
          vec3 lobby=mix(vec3(.91,.50,.21),vec3(.94,.82,.60),idle)*retailPane*podium*(.12+.46*shopGroup);
          vec3 ambient=mix(vTint*.057,vec3(.010,.029,.044)+glass*.047,windows)*(.72+.27*orient);
          ambient+=vec3(.010,.027,.041)*(.32+.68*grazing)*windows+vTint*.012*roof;
          nocturne=ambient+(room*occupancy*exposed*mix(.49,.70,apartment)+work*lift*windows*.56)*(1.-roof)+lobby;
          if(annex>.5){
            vec3 bronze=vTint*mix(.035,.078,orient)+vec3(.019,.012,.006)*grazing;
            float porch=(.22+.36*hzOccupied(grid,vec2(2.4,1.),adr,.58))*shopFront;
            nocturne=bronze+vec3(.83,.47,.19)*pavilionPane*(.022+.16*occupancy+porch)*(1.-roof);
          }
          float fixtureSeed=mod(floor(vPattern.y*997.+.5),251.);
          vec3 stage=roof>.5?hzRoofFixtures(program,vEave,vW,fixtureSeed,vCue,showSeconds):
            hzFacadeFixtures(grid,max(fwidth(grid),vec2(.01)),windows,program,h,vFacade.xy,vPattern.w,
              fixtureSeed,floorH,n.xz,vW.xz,mod(showSeconds,48.),vCue);
          if(annex>.5)stage=mix(stage,vec3(.95,.54,.19)*dot(stage,vec3(.24,.61,.15)),.84);
          nocturne+=stage*power;
        }
        vec3 color=mix(day,nocturne,night);
        color=mix(color,mix(vec3(.72,.72,.65)*(.71+.28*orient),vec3(.14,.17,.19)*(.52+.52*orient),night),clay);
        float fog=1.-exp(-distance(cameraPosition,vW)*mix(.000031,.000041,night));
        color=mix(color,mix(vec3(.42,.54,.57),vec3(.012,.025,.044),night),min(.61,fog));
        gl_FragColor=vec4(color,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`});
}

function coarseMesh(rows,material){
  const positions=[],tints=[],types=[],heights=[],indices=[],edges=[],facades=[],families=[];
  let surfaceFamily=0;
  function vertex(p,y,color,shade,struct,seed,lights,h,u,width,height,eave){
    families.push(surfaceFamily);
    facades.push(Math.min(65535,Math.round(u*8)),Math.min(65535,Math.round(width*8)),Math.min(65535,Math.round(height*8)));
    for(const d of eave||[800,800,800])edges.push(Math.min(65535,Math.round(d*16)));
    const idx=positions.length/3;
    positions.push(p.x,y,p.y);tints.push(Math.round(255*shade*color.r),Math.round(255*shade*color.g),Math.round(255*shade*color.b));
    types.push(struct,(seed%997)%251,lights[1],Math.min(255,Math.round(lights[2]*104)));
    heights.push(h);return idx;
  }
  for(const row of rows){
    const {rings,floor,roof,type,seed,plan}=row,flat=rings.flat(),wall=row.paint||colors[type][(seed>>>8)%colors[type].length];
    surfaceFamily=row.arch.skin;
    const roofInk=row.roofPaint||wall.clone().lerp(white,.22).multiplyScalar(.83);
    const height=roof-floor;
    roofLighting(rings,flat,T.ShapeUtils.triangulateShape(rings[0],rings.slice(1)),(i,eave)=>{
      indices.push(vertex(flat[i],roof,roofInk,.91,9,seed,plan,1,0,1,height,eave));
    });
    for(const [k,ring] of rings.entries()){
      const winding=(T.ShapeUtils.isClockWise(ring)?-1:1)*(k?-1:1);
      for(let i=0;i<ring.length;i++){
        const p=ring[i],q=ring[(i+1)%ring.length],dx=q.x-p.x,dz=q.y-p.y,len=Math.hypot(dx,dz);
        if(len<.08)continue;
        const orientation=T.MathUtils.clamp(.46+winding*(-dz*.64-dx*.43)/len,0,1);
        const tone=.48+.44*orientation;
        const a=vertex(p,floor-.5,wall,tone,type,seed,plan,0,0,len,height),b=vertex(q,floor-.5,wall,tone,type,seed,plan,0,len,len,height);
        const c=vertex(q,roof,wall,tone,type,seed,plan,1,len,len,height),d=vertex(p,roof,wall,tone,type,seed,plan,1,0,len,height);
        indices.push(a,b,c,a,c,d);
      }
    }
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(positions,3));g.setAttribute('tint',new T.Uint8BufferAttribute(tints,3,true));
  g.setAttribute('lighting',new T.Uint8BufferAttribute(types,4));g.setAttribute('alt',new T.Uint8BufferAttribute(heights,1));
  g.setAttribute('family',new T.Uint8BufferAttribute(families,1));
  g.setAttribute('roofEdge',new T.Uint16BufferAttribute(edges,3));g.setAttribute('faceMetrics',new T.Uint16BufferAttribute(facades,3));
  g.setIndex(indices);g.computeBoundingSphere();return new T.Mesh(g,material);
}

function coarseMaterial(uniforms){
  return new T.ShaderMaterial({uniforms:{...uniforms,showSeconds:uniforms.showSeconds||uniforms.seconds},side:T.DoubleSide,
    vertexShader:`attribute vec4 lighting;attribute vec3 tint,roofEdge,faceMetrics;attribute float alt,family;
      varying vec4 settings,cue;varying vec3 w,ink,metrics,eave;varying float h,skinFamily;
      uniform float night,showSeconds;
      ${cityScoreGLSL}
      void main(){settings=lighting;w=position;ink=tint;h=alt;skinFamily=family;metrics=faceMetrics*.125;eave=roofEdge*.0625;
        cue=night>.5?hzScore(position.xz,showSeconds):vec4(0.);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`uniform float night,seconds,clay,showSeconds;varying vec4 settings,cue;varying vec3 w,ink,metrics,eave;varying float h,skinFamily;
      ${facadeFiltering}
      ${streetElevationGLSL}
      ${riverScore}
      ${cityColourGLSL}
      ${cityFixturesGLSL}
      void main(){
        float kind=settings.x,roof=step(8.5,kind),seed=settings.y/251.;
        vec3 c=ink;
        if(roof<.5){
          float pane=hzBand((w.x+w.z)*.24,.72)*hzBand(w.y*.26+.12,.66);
        vec3 normal=normalize(cross(dFdx(w),dFdy(w)));if(!gl_FrontFacing)normal=-normal;
        vec2 local=vec2(metrics.x,h*metrics.z);
        c=mix(c,mix(ink*.32,vec3(.042,.099,.127),.53),pane*(kind<.5?.73:.43));
        if(night<.5)c=streetElevation(c,ink,local,metrics.z,metrics.y,skinFamily,settings.y,normal,w,pane);
          if(night>.5){
            float occupied=kind<.5?.36:kind<1.5?.40:kind<2.5?.45:kind<3.5?.12:.23;
            float rooms=hzOccupied(vec2((w.x+w.z)*.069,w.y*.224),vec2(kind<.5?2.9:1.35,1.),vec2(seed*99.,kind*13.),occupied);
            vec3 home=mix(vec3(.90,.47,.17),vec3(.88,.74,.47),seed);
            vec3 office=mix(vec3(.34,.58,.75),vec3(.75,.76,.68),seed);
            vec3 lamp=kind<.5?office:kind<1.5?home:kind<2.5?mix(home,office,.36):mix(office,vec3(.46,.63,.53),.42);
            c=ink*.045+vec3(.003,.009,.016)+rooms*pane*lamp*(.32+.25*seed);
            vec2 wallNormal=normalize(cross(dFdx(w),dFdy(w))).xz;
            vec2 uv=vec2(metrics.x,h*metrics.z),grid=uv/vec2(kind==1.?3.1:3.55,kind==1.?3.15:4.15);
            c+=(settings.w/104.)*hzFacadeFixtures(grid,max(fwidth(grid),vec2(.01)),pane,settings.z,
              metrics.z,uv,metrics.y,settings.y,kind==1.?3.15:4.15,wallNormal,w.xz,mod(showSeconds,48.),cue);
          }
        }else if(night>.5)c=ink*.064+vec3(.004,.009,.014)+(settings.w/104.)*hzRoofFixtures(settings.z,eave,w,settings.y,cue,showSeconds);
        c=mix(c,mix(vec3(.56,.57,.53),vec3(.085,.11,.14),night),clay);
        float haze=1.-exp(-distance(w,cameraPosition)*mix(.000043,.000052,night));
        c=mix(c,mix(vec3(.42,.54,.57),vec3(.012,.025,.044),night),min(.84,haze));
        gl_FragColor=vec4(c,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`});
}

export function detailedMesh(rows,heightAt,material){
  const positions=[],normals=[],tints=[],facades=[],patterns=[],lamps=[],edges=[],styles=[];
  for(const row of rows){
    const {record,rings,outer,cx,cz,height,floor,roof,seed,type,area,plan}=row;
    const tint=row.paint||colors[type][(seed>>>8)%colors[type].length];
    const roofColor=row.roofPaint||roofTint.copy(tint).lerp(white,.22+((seed>>>13)%19)/100).multiplyScalar(type===3?.76:.83);
    function vertex(p,y,nx,ny,nz,t,c,u,v,role,len,eave){
      edges.push(...(eave||[800,800,800]));styles.push(row.arch.id,row.arch.pitch,row.arch.skin);
      positions.push(p.x,y,p.y);normals.push(nx,ny,nz);tints.push(c.r,c.g,c.b);
      facades.push(u,v,role);patterns.push(t,(seed%997)/997,roof-floor,len);lamps.push(...plan);
    }
    function wall(ring,j,hole){
      const a=ring[j],b=ring[(j+1)%ring.length],dx=b.x-a.x,dz=b.y-a.y,len=Math.hypot(dx,dz);
      if(len<.08)return;
      const right=(T.ShapeUtils.isClockWise(ring)?-1:1)*(hole?-1:1),nx=right*dz/len,nz=-right*dx/len;
      const recess=hole?null:facadeSetback(row,a,b,nx,nz);
      const corners=recess?[a,recess.u,recess.p,recess.q,recess.v,b]:[a,b];
      function section(p,q){
        const dx=q.x-p.x,dz=q.y-p.y,width=Math.hypot(dx,dz);if(width<.015)return;
        const wallX=right*dz/width,wallZ=-right*dx/width;
        const lowA=record.base>0?floor:Math.min(floor,heightAt(p.x,p.y))-.45,lowB=record.base>0?floor:Math.min(floor,heightAt(q.x,q.y))-.45;
        const hA=row.roofForm.elevation(p),hB=row.roofForm.elevation(q);
        for(const [r,y,u] of [[p,lowA,0],[q,lowB,width],[q,hB,width],[p,lowA,0],[q,hB,width],[p,hA,0]])
          vertex(r,y,wallX,0,wallZ,type,tint,u,y-floor,0,width);
      }
      for(let i=1;i<corners.length;i++){
        const p=corners[i-1],q=corners[i],u=row.roofForm.cross(p),v=row.roofForm.cross(q);
        if(row.roofForm.rise&&u*v<-.0001){const middle=p.clone().lerp(q,u/(u-v));section(p,middle);section(middle,q);}
        else section(p,q);
      }
    }
    for(let k=0;k<rings.length;k++)for(let j=0;j<rings[k].length;j++)wall(rings[k],j,k>0);
    const flat=rings.flat(),tris=T.ShapeUtils.triangulateShape(outer,rings.slice(1));
    if(!row.roofForm.rise){
      roofLighting(rings,flat,tris,(idx,eave)=>{const p=flat[idx];vertex(p,roof,0,1,0,type,roofColor,0,height,1,1,eave);});
    }else{
      const getEaves=pitchedEaves(rings);
      roofTriangles(row,tris,points=>{
        const eaves=getEaves(points);
        const a=points.map(p=>new T.Vector3(p.x,row.roofForm.elevation(p),p.y));
        const n=a[1].clone().sub(a[0]).cross(a[2].clone().sub(a[0])).normalize();if(n.y<0)n.negate();
        for(let i=0;i<3;i++)vertex(points[i],a[i].y,n.x,n.y,n.z,type,roofColor,0,height,1,1,eaves[i]);
      });
    }
  }
  return new T.Mesh(finishGeo({position:[positions,3],normal:[normals,3],tint:[tints,3],facade:[facades,3],pattern:[patterns,4],lighting:[lamps,4],roofEdge:[edges,3],archData:[styles,3]}),material);
}

export function makeBuildings(records,heightAt,models,uniforms,observeRoof){
  const occluders=[],chunks=new Map(),tileSize=780;
  const excluded=new Set(models.flatMap(m=>m.excludeOsmIds||[]).map(String)),modelKeys=new Set(models.map(m=>m.id));
  const knownFootprints=new Set(records.map(r=>r.landmark).filter(Boolean));
  const stats={drawn:0,replaced:0,lit:0,litByUse:{}};
  for(const [recordIndex,record] of records.entries()){
    const rings=ringsOf(record);if(!rings.length)continue;
    const outer=rings[0],box=extent(outer),cx=(box[0]+box[2])*.5,cz=(box[1]+box[3])*.5;
    if(modelKeys.has(record.landmark)||excluded.has(String(record.id))||models.some(m=>{
      if(m.heritage||knownFootprints.has(m.id))return false;
      const e=m.envelope;
      if(!e||e[0]>box[2]||e[2]<box[0]||e[1]>box[3]||e[3]<box[1])return false;
      const sharedX=Math.min(e[2],box[2])-Math.max(e[0],box[0]);
      const sharedZ=Math.min(e[3],box[3])-Math.max(e[1],box[1]);
      return sharedX*sharedZ>.72*Math.min((e[2]-e[0])*(e[3]-e[1]),(box[2]-box[0])*(box[3]-box[1])) &&
        (inRing(m.x,m.z,outer)||(cx>e[0]&&cx<e[2]&&cz>e[1]&&cz<e[3]));
    })){stats.replaced++;continue;}
    const seed=hash(record.id),height=Math.max(1.1,Number(record.height)||10),base=heightAt(cx,cz);
    const floor=base+Math.max(0,Number(record.base)||0),roof=Math.max(floor+1,base+height);
    const area=Math.abs(T.ShapeUtils.area(outer)),arch=architecture(record,recordIndex,height,seed,area,cx,cz),type=arch.type;
    // The surveyed 18 m entrance buildings share the conference podium's
    // OSM champagne exterior colour. Keep both independent surveyed solids.
    const annex=annexIds.has(record.id);
    const wallPaint=paint(record.colour||record.color||(annex?'#ffdb7a':arch.wall));
    let roofPaint=paint(record.roofColour||(annex?'#ad8a51':arch.roof));
    if(observeRoof&&roofPaint&&!arch.hasRoofFinish&&!annex)roofPaint=observeRoof(record,cx,cz,box,roofPaint);
    const plan=annex?[8,4,.60,.31]:lightingPlan(record,type,seed,height,cx,cz);
    if(plan[2]>0){
      const use=['office','residential','commercial','industrial','campus','civic','hotel','hospital','annex'][plan[0]];
      stats.lit++;stats.litByUse[use]=(stats.litByUse[use]||0)+1;
    }
    const tx=Math.floor(cx/tileSize),tz=Math.floor(cz/tileSize),key=tx+':'+tz;
    let chunk=chunks.get(key);
    if(!chunk){chunk={rows:[],x:(tx+.5)*tileSize,z:(tz+.5)*tileSize};chunks.set(key,chunk);}
    const row={record,rings,outer,cx,cz,floor,roof,height,area,seed,type,arch,plan,paint:wallPaint,roofPaint};
    row.roofForm=roofPlan(row);chunk.rows.push(row);
    occluders.push({box,outer,height:roof,base,area});stats.drawn++;
  }
  const panels=loadPanels();uniforms.hzPanelSheet={value:panels};
  const mesh=new T.Group(),detailMat=facadeMaterial(uniforms),coarseMat=coarseMaterial(uniforms);
  mesh.name='杭州 OSM 建筑分区';
  const trim=makeCraftTiles([...chunks.values()].flatMap(c=>c.rows),uniforms,mesh);
  const districts=new Map();
  for(const tile of chunks.values()){
    const key=Math.floor(tile.x/(tileSize*4))+':'+Math.floor(tile.z/(tileSize*4));
    if(!districts.has(key))districts.set(key,{tiles:[]});districts.get(key).tiles.push(tile);
  }
  // One indexed buffer per district. Distant districts need one draw call;
  // close districts expose independent draw ranges for the near facade tiles.
  // The fine draw ranges reuse exactly the same vertex/index GPU storage.
  for(const district of districts.values()){
    const originals=district.tiles.map(t=>coarseMesh(t.rows,coarseMat).geometry);
    const buffer=mergeGeometries(originals);buffer.computeBoundingSphere();
    district.mesh=new T.Mesh(buffer,coarseMat);district.sphere=buffer.boundingSphere;mesh.add(district.mesh);
    let start=0;
    for(const [i,tile] of district.tiles.entries()){
      const original=originals[i],view=new T.BufferGeometry();
      for(const [name,attribute] of Object.entries(buffer.attributes))view.setAttribute(name,attribute);
      view.setIndex(buffer.index);view.setDrawRange(start,original.index.count);start+=original.index.count;
      view.boundingSphere=original.boundingSphere.clone();tile.sphere=view.boundingSphere;original.dispose();
      tile.coarse=new T.Mesh(view,coarseMat);tile.coarse.visible=false;mesh.add(tile.coarse);
      tile.detail=null;tile.used=0;tile.district=district;
    }
  }
  let lastEye=new T.Vector3(1e9,1e9,1e9),orientation=new T.Quaternion(),updates=0,pending=[];
  const resident=new Set(),frustum=new T.Frustum(),matrix=new T.Matrix4();
  stats.tiles=chunks.size;stats.districts=districts.size;stats.detailTiles=0;
  function update(eye,camera){
    if(eye.distanceToSquared(lastEye)>=55*55||Math.abs(camera.quaternion.dot(orientation))<.9988){
      lastEye.copy(eye);orientation.copy(camera.quaternion);updates++;
      frustum.setFromProjectionMatrix(matrix.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
      const candidates=[];
      for(const district of districts.values()){
        const near=eye.distanceTo(district.sphere.center)-district.sphere.radius<4650&&frustum.intersectsSphere(district.sphere);
        district.near=near;district.mesh.visible=!near;
        for(const tile of district.tiles){
          tile.coarse.visible=near;
          if(near){
            const dx=eye.x-tile.x,dz=eye.z-tile.z,dist=Math.sqrt(dx*dx+dz*dz+eye.y*eye.y);
            if(dist<(tile.detail?.visible?4500:3970)&&frustum.intersectsSphere(tile.sphere))candidates.push({tile,dist});
          }
        }
      }
      const wanted=candidates.sort((a,b)=>a.dist-b.dist).slice(0,38).map(o=>o.tile),active=new Set(wanted);
      for(const tile of resident){
        tile.detail.visible=active.has(tile);tile.coarse.visible=tile.district.near&&!tile.detail.visible;if(tile.detail.visible)tile.used=updates;
      }
      if(resident.size>52){
        const cold=[...resident].filter(t=>!active.has(t)).sort((a,b)=>a.used-b.used);
        for(const tile of cold.slice(0,resident.size-48)){mesh.remove(tile.detail);tile.detail.geometry.dispose();tile.detail=null;resident.delete(tile);}
      }
      pending=wanted.filter(t=>!t.detail);
    }
    const start=performance.now();let produced=0;
    while(pending.length&&produced<4&&(produced===0||performance.now()-start<3.4)){
      const tile=pending.shift();
      tile.detail=detailedMesh(tile.rows,heightAt,detailMat);mesh.add(tile.detail);resident.add(tile);
      tile.coarse.visible=false;tile.used=updates;produced++;
    }
    stats.detailTiles=0;for(const t of resident)if(t.detail.visible)stats.detailTiles++;
    const trimChanged=trim.update(eye,camera);return produced>0||trimChanged;
  }
  function settle(eye,camera){update(eye,camera);while(pending.length||trim.pending())update(eye,camera);}
  return {mesh,occluders,stats,update,settle,dispose(){trim.dispose();panels.dispose();detailMat.dispose();coarseMat.dispose();}};

}
export function horizonBuildingMaterial(uniforms){
  return new T.ShaderMaterial({side:T.DoubleSide,uniforms:{...uniforms,showSeconds:uniforms.showSeconds||uniforms.seconds},
    vertexShader:`attribute float tone;attribute vec3 fitting;varying vec3 w,rig;varying float surface;varying vec4 cue;
      uniform float night,showSeconds;
      ${cityScoreGLSL}
      void main(){w=position;rig=fitting;cue=night>.5?hzScore(position.xz,showSeconds):vec4(0.);surface=tone;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`varying vec3 w,rig;varying float surface;varying vec4 cue;uniform float night;
      ${cityColourGLSL}
      ${riverScore}
      void main(){
      float haze=smoothstep(2300.,19000.,distance(w,cameraPosition));
      vec3 glass=mix(vec3(.091,.151,.166),vec3(.27,.35,.37),surface);
      vec3 masonry=mix(vec3(.195,.153,.128),vec3(.48,.43,.37),surface);
      vec3 c=mix(glass,masonry,smoothstep(.31,.71,rig.z));
      if(rig.x<.5)c*=.80+.20*hzBand(w.y/(8.+rig.z*9.),.78);
      vec3 nightBase=vec3(.019,.032,.043)+vec3(.052,.055,.051)*surface;
      float districtGlow=.5+.5*sin(w.x*.055+w.z*.040);float floorStripe=.5+.5*cos(w.y*1.36);
      nightBase+=vec3(.14,.096,.050)*districtGlow*floorStripe*(1.-smoothstep(.50,.60,surface));
      if(night>.5){
        float roofline=1.-smoothstep(.35,1.8+max(.1,fwidth(w.y)),abs(w.y-rig.y));
        float service=hzBand(w.y/(12.+rig.z*9.),.085);
        float density=.15+.25*rig.z;
        nightBase+=hzDistrictColour(cue)*mix((roofline*.62+service*density),.13,rig.x);
      }
      c=mix(c,nightBase,night);
      c=mix(c,mix(vec3(.49,.58,.60),vec3(.046,.063,.086),night),.28+.63*haze);
      gl_FragColor=vec4(c,1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`});
}
export function makeHorizonBuildings(geo,heightAt,uniforms,material){
  const pos=[],tones=[],attachments=[];
  function tri(a,b,c,t,structure){
    for(const p of [a,b,c]){pos.push(...p);tones.push(t);attachments.push(...structure);}
  }
  for(const row of geo.contextBuildings||[]){
    const rings=ringsOf(row);if(!rings.length)continue;
    const r=rings[0],box=extent(r),base=heightAt((box[0]+box[2])*.5,(box[1]+box[3])*.5),h=base+(row.height||25);
    const tint=(hash(row.id)%409)/409,flat=rings.flat();
    for(const id of T.ShapeUtils.triangulateShape(r,rings.slice(1))){
      const [a,b,c]=id.map(i=>[flat[i].x,h,flat[i].y]);tri(a,b,c,.58+tint*.28,[1,h,tint]);
    }
    for(const ring of rings)for(let j=0;j<ring.length;j++){
      const a=ring[j],b=ring[(j+1)%ring.length],p=[a.x,base-1,a.y],q=[b.x,base-1,b.y],v=[a.x,h,a.y],w=[b.x,h,b.y];
      const dx=b.x-a.x,dz=b.y-a.y,l=Math.hypot(dx,dz)||1,tone=.23+.27*tint+.13*(dx*.55+dz*.65)/l;
      tri(p,q,w,tone,[0,h,tint]);tri(p,w,v,tone,[0,h,tint]);
    }
  }
  const geometry=finishGeo({position:[pos,3],tone:[tones,1],fitting:[attachments,3]});
  if(!material)material=horizonBuildingMaterial(uniforms);
  const m=new T.Mesh(geometry,material);m.name='外围真实街区 · 远景体量';return m;
}
