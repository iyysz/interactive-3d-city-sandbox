import {readBuildingRecords} from './building-records.js';
import {facadeMaterial} from './building-material.js';

// Palette groups follow construction type. Adjacent blocks inside the same OSM
// parcel share a family, while the fenestration follows the individual record.
const palette=[
  ['#668e9d','#617e93','#73a6a4','#a79982','#788eaf','#689295'],
  ['#e3c9a4','#d8c6b7','#e3d9c3','#d5a58f','#bdcccd','#e8dfcc'],
  ['#d7c3a3','#bd8e7b','#e2d3bf','#aeb9ac','#ccae88','#c1b9ac'],
  ['#a3b3ae','#aec4cc','#ccc5b2','#80a6ac','#d1c3a9','#b9c1bb'],
  ['#ab6b50','#cb9e78','#e0cba3','#b78069','#cfab8b','#c5beb3'],
  ['#c2b5a0','#bdaf9d','#a7b7b8','#c7c1ae','#b2aea8','#bca48c'],
  ['#c4c4b8','#c9bba8','#b2bec0','#c4b1a4','#b5bdba','#d0c7b7'],
  ['#b79e85','#b88774','#c1b6a4','#b29481','#c3a58d','#b5a599'],
  ['#aeb2aa','#b6b4a6','#b1bab7','#9daeb5','#adb6af','#b9b6aa'],
  ['#a9b9ba','#b3bcb8','#c7c7bd','#a8b0b5','#bbc8c3','#b8b7ad']
];
const roofing=[
  ['#929fa1','#a9ada5','#a2aaab'],['#b2b1a2','#beb7a8','#a7b1ad'],
  ['#938b84','#a47c60','#a6ada2'],['#507e94','#99b2b5','#b5b6a7'],
  ['#a67b65','#b7a58d','#abb0a5'],['#b2aba0','#999e9b','#b8b5a9'],
  ['#abadad','#b1b3a8','#afaa9d'],['#817a72','#986f5c','#747b78'],
  ['#abb4ae','#a6a9a0','#a9aba7'],['#c2ccca','#b1c3c3','#c1c5bb']
];
const colorNames={white:'#deded6',grey:'#9b9c99',gray:'#9b9c99',silver:'#afbab9',brown:'#987f6a',blue:'#819ca8',
  red:'#bb8c78',black:'#686d6b',green:'#95aaa0',beige:'#ccbba4',cream:'#d8ccb7',yellow:'#ceb889',tan:'#b8a28a'};
const materialColors={brick:['#a16f58','#ba856a','#aa765f'],stone:['#c2b39d','#cfc5b4','#b6ada0'],
  concrete:['#b6b3a8','#c4bfb4','#aaa9a2'],wood:['#966e4d','#a47d57','#9b745a'],
  plaster:['#e0d5be','#ddc4aa','#e4dcca'],tiles:['#c1b39d','#dfd9c7','#bc9782']};

// Evening use is an estimate attached to one mapped building. A shared block
// context gives neighbouring buildings related warmth; OSM IDs keep the rooms individual.
function nightRandom(key){
  key=Math.imul(key^(key>>>16),0x21f0aaad);
  key=Math.imul(key^(key>>>15),0x735a2d97);
  return ((key^(key>>>15))>>>0)/4294967296;
}
// Minimum / maximum occupied fraction and probability of a nearly closed building.
const eveningUse=[
  [.06,.34,.31],[.11,.40,.08],[.06,.23,.23],[.03,.20,.68],[.035,.18,.64],
  [.08,.28,.21],[.035,.18,.49],[.025,.11,.56],[.015,.10,.66],[.01,.045,.78],
  [.16,.41,.02],[.18,.45,.015]
];
function nightContext(kind,seed,zone,x,north,type){
  const use=type==='hotel'||type==='hostel'?10:type==='hospital'||type==='clinic'?11:kind;
  const district=nightRandom(Math.imul(Math.floor(x/340),73291)^Math.imul(Math.floor(north/340),19819)^zone*2341);
  const [lo,hi,quietChance]=eveningUse[use],activity=nightRandom(seed^0x78b51);
  const quiet=nightRandom(seed^0x9ad3)<quietChance;
  const occupancy=(lo+(hi-lo)*(.28*district+.72*activity))*(quiet?.27:1);
  const temperature=.30*district+.70*nightRandom(seed^0xd319);
  const power=(.42+.53*nightRandom(seed^0xca2c))*(quiet?.43:1);
  return [occupancy,temperature,power].map(v=>Math.round(255*v)).concat(use);
}

// One indexed draw per tile, assembled from sharp-sided quads and roof triangles.
// Reusing flat-face vertices saves memory without averaging roof and wall normals.
class Batch {
  constructor(THREE){
    this.T=THREE;this.p=[];this.uv=[];this.norm=[];this.meta=[];this.face=[];this.col=[];this.night=[];this.rim=[];this.indices=[];
  }
  paint(kind,seed,pitch,height,night){this.form=[kind,seed,pitch,height];this.evening=night;}
  surface(verts,uvs,indices,color,width,face,rim){
    const a=verts[0], b=verts[1], c=verts[2];
    const ab=[b[0]-a[0],b[1]-a[1],b[2]-a[2]],ac=[c[0]-a[0],c[1]-a[1],c[2]-a[2]];
    const nx=ab[1]*ac[2]-ab[2]*ac[1],ny=ab[2]*ac[0]-ab[0]*ac[2],nz=ab[0]*ac[1]-ab[1]*ac[0];
    const len=Math.hypot(nx,ny,nz);
    if(len<.0001)return;
    const first=this.p.length/3;
    const normal=[Math.round(127*nx/len),Math.round(127*ny/len),Math.round(127*nz/len)];
    const rgb=[Math.round(color.r*255),Math.round(color.g*255),Math.round(color.b*255)];
    for(let i=0;i<verts.length;i++){
      this.p.push(...verts[i]);this.uv.push(...uvs[i]);this.norm.push(...normal);
      this.meta.push(...this.form);this.face.push(width,face);this.col.push(...rgb);this.night.push(...this.evening);
      if(rim)this.rim.push(...rim[i]);else this.rim.push(65535,65535,65535);
    }
    for(const index of indices)this.indices.push(first+index);
  }
  wall(a,b,la,lb,ha,hb,color,edge,phase=0,face=0,zero=la){
    const span=Math.hypot(b[0]-a[0],b[1]-a[1]);
    this.surface([[a[0],la,a[1]],[b[0],lb,b[1]],[b[0],hb,b[1]],[a[0],ha,a[1]]],
      [[phase,la-zero],[phase+span,lb-zero],[phase+span,hb-zero],[phase,ha-zero]],[0,1,2,0,2,3],color,edge,face);
  }
  top(vertices,color,face=1){
    if(vertices.length<3)return;
    this.surface(vertices,vertices.map(v=>[v[0],v[2]]),
      vertices.length===4?[0,1,2,0,2,3]:[0,1,2],color,0,face);
  }
  litRoof(vertices,edges,color){
    // Each varying measures distance to one physical eave. The artificial
    // diagonals introduced by the OSM polygon triangulator receive no lights.
    const emit=ids=>{
      const v=ids.map(i=>vertices[i]),rim=v.map(()=>[65535,65535,65535]);
      for(let j=0;j<3;j++){
        const l=(j+1)%3,r=(j+2)%3,a=ids[l],b=ids[r],n=vertices.length;
        const edge=(a+1)%n===b?a:(b+1)%n===a?b:-1;
        if(edge<0||!edges[edge])continue;
        const dx=v[r][0]-v[l][0],dz=v[r][2]-v[l][2];
        const area=Math.abs(dx*(v[j][2]-v[l][2])-dz*(v[j][0]-v[l][0]));
        rim[l][j]=rim[r][j]=0;
        rim[j][j]=Math.min(65535,Math.round(50*area/Math.max(.0001,Math.hypot(dx,dz))));
      }
      this.surface(v,v.map(p=>[p[0],p[2]]),[0,1,2],color,0,1,rim);
    };
    emit([0,1,2]);if(vertices.length===4)emit([0,2,3]);
  }
  box(c,dir,u,v,lo,hi,wall,top,face=3){
    const dx=dir[0],dz=dir[1];
    // Clockwise in east/south, upward winding in east/up/south.
    const ring=[[-u,-v],[-u,v],[u,v],[u,-v]].map(([a,b])=>[c[0]+dx*a-dz*b,c[1]+dz*a+dx*b]);
    for(let i=0;i<4;i++)this.wall(ring[i],ring[(i+1)%4],lo,lo,hi,hi,wall,0,0,face);
    this.top(ring.map(q=>[q[0],hi,q[1]]),top,face===5?5:2);
  }
  mesh(material){
    if(!this.indices.length)return null;
    const g=new this.T.BufferGeometry();
    const attr=(array,size,type=Float32Array,normalized=false)=>new this.T.BufferAttribute(new type(array),size,normalized);
    g.setAttribute('position',attr(this.p,3));
    g.setAttribute('normal',attr(this.norm,3,Int8Array,true));
    g.setAttribute('color',attr(this.col,3,Uint8Array,true));
    g.setAttribute('buildingData',attr(this.meta,4));
    g.setAttribute('nightUse',attr(this.night,4,Uint8Array,true));
    g.setAttribute('eaveDistance',attr(this.rim,3,Uint16Array));
    g.setAttribute('faceData',attr(this.face,2));
    g.setAttribute('facadeUV',attr(this.uv,2));
    g.setIndex(attr(this.indices,1,this.p.length/3>65535?Uint32Array:Uint16Array));
    g.computeBoundingSphere();
    return new this.T.Mesh(g,material);
  }
}

function canonical(id){return String(id).replace(/^way[:/]/,'w').replace(/^relation[:/]/,'r');}
function colorTag(tag){
  if(/^#[0-9a-f]{3}([0-9a-f]{3})?$/i.test(tag))return tag;
  return colorNames[(tag||'').trim().toLowerCase()];
}
function horizontal(a,b,f){return [a[0]+(b[0]-a[0])*f,a[1]+(b[1]-a[1])*f];}
export function createBuildings(THREE,parent,heightAt,options={}){
  const source=readBuildingRecords();
  const excluded=new Set(Array.from(options.excludeIds||[],canonical));
  const tiles=new Map(), dusk={value:0},nightClock={value:0};
  const material=facadeMaterial(THREE,dusk,nightClock);
  const clay=new THREE.MeshStandardMaterial({color:'#e5ded0',roughness:.97,metalness:0});
  const colors=new Map();
  function col(hex){if(!colors.has(hex))colors.set(hex,new THREE.Color(hex));return colors.get(hex);}
  const screen=col('#85928e'), metal=col('#acb2aa'), cap=col('#c1c3b8'), skylight=col('#78999c');
  let current=material;
  let count=0;
  for(const r of source.rows){
    if(excluded.has(r[0]) || options.excludeFootprint?.(r[0],r[1],-r[2]))continue;
    count++;
    const size=r[5]?540:1500;
    const cx=Math.round(r[1]/size)*size, cz=Math.round(-r[2]/size)*size;
    const key=[size,cx,cz].join(',');
    if(!tiles.has(key))tiles.set(key,{cx,cz,size,rows:[],mesh:null,detail:null,ready:false});
    tiles.get(key).rows.push(r);
  }
  function draw(r,tile,batch,detailed){
    const [id,x,north,baseDM,topDM,local,kind,seed,zone,pitchCM,coords,rings,triangles,device,sourceMat,wallTag,roofTag,typ,roofColor]=r;
    const ox=x-tile.cx,oz=-north-tile.cz;
    const rawFloor=local?0:heightAt(x,-north)-.4;
    const base=rawFloor+baseDM/10,top=rawFloor+topDM/10, height=top-base,pitch=pitchCM/100;
    const at=i=>[ox+coords[i*2]*.1,oz-coords[i*2+1]*.1];
    const colorIndex=(zone+(seed%5===0?1:0))%palette[kind].length;
    const tint=colorTag(wallTag);
    const materialSwatches=materialColors[sourceMat];
    const explicitMaterial=materialSwatches?.[seed%materialSwatches.length];
    const facadeColor=col(tint||explicitMaterial||palette[kind][colorIndex]);
    const glassTag=sourceMat==='glass'||sourceMat==='mirror'||sourceMat==='galss';
    const facadeKind=glassTag && (kind===0 || kind===5 || kind===6) ? 0:kind;
    let wall=facadeColor;
    if(glassTag&&!tint) wall=col(palette[0][colorIndex]);
    const roof=col(colorTag(roofColor)||roofing[kind][(zone+seed%4)%3]);
    batch.paint(facadeKind,seed,pitch,height,nightContext(kind,seed,zone,x,north,typ));
    const canopy=(typ==='roof'||typ==='carport') && baseDM<10 && height>2;
    const outer=rings[0];
    let gable=null;
    if(outer.length===4 && (roofTag==='gabled'||roofTag==='pitched'||(roofTag==='' && (kind===7 || (kind===2 && height<12 && seed%5===0))))){
      const v=outer.map(at);
      const lengths=v.map((a,i)=>Math.hypot(v[(i+1)%4][0]-a[0],v[(i+1)%4][1]-a[1]));
      const tangents=v.map((a,i)=>[(v[(i+1)%4][0]-a[0])/lengths[i],(v[(i+1)%4][1]-a[1])/lengths[i]]);
      if(Math.abs(tangents[0][0]*tangents[1][0]+tangents[0][1]*tangents[1][1])<.12 && Math.abs(lengths[0]-lengths[2])<1.7 && Math.abs(lengths[1]-lengths[3])<1.7){
        const s=lengths[0]<lengths[1]?0:1;
        const v0=v[s],v1=v[(s+1)%4],v2=v[(s+2)%4],v3=v[(s+3)%4];
        gable={v0,v1,v2,v3,m0:horizontal(v0,v1,.5),m1:horizontal(v2,v3,.5),drop:Math.min(height*.21,3.8,lengths[s]*.235)};
      }
    }
    const eave=gable?top-gable.drop:top;
    const foot=q=>canopy?top-Math.min(1.1,height*.12):!local && baseDM<1 ? Math.min(base-.65,heightAt(q[0]+tile.cx,q[1]+tile.cz)-.55):base;
    for(let k=0;k<rings.length;k++){
      const ring=rings[k]; let run=0;
      for(let j=0;j<ring.length;j++){
        const a=at(ring[j]),b=at(ring[(j+1)%ring.length]);
        const len=Math.hypot(b[0]-a[0],b[1]-a[1]);
        if(len<.04)continue;
        // The inset and projecting balconies both stay inside the OSM outline.
        const recessed=kind===1&&k===0&&height>12&&len>14&&len<95&&((j+seed)%3===0)&&!canopy;
        if(recessed){
          const inset=Math.min(1.05,len*.033);
          const u=horizontal(a,b,.18),v=horizontal(a,b,.82);
          const ix=(b[1]-a[1])/len*inset, iz=-(b[0]-a[0])/len*inset;
          const ur=[u[0]+ix,u[1]+iz],vr=[v[0]+ix,v[1]+iz];
          if(!detailed){
            for(const [l,h] of [[a,u],[u,ur],[ur,vr],[vr,v],[v,b]])
              batch.wall(l,h,foot(l),foot(h),eave,eave,wall,Math.hypot(l[0]-h[0],l[1]-h[1]),0,0,base);
          }else{
            const axis=[(v[0]-u[0])/(len*.64),(v[1]-u[1])/(len*.64)];
            const c=[(u[0]+v[0]+ix)*.5,(u[1]+v[1]+iz)*.5];
            for(let y=base+pitch;y<eave-.9;y+=pitch)
              batch.box(c,axis,len*.32,inset*.5,y-.20,y+.14,cap,metal,4);
          }
        }else if(!detailed){
          batch.wall(a,b,foot(a),foot(b),eave,eave,wall,len<7?0:len,len<7?run:0,canopy?2:0,base);
        }
        if(detailed && canopy && k===0 && len>3.5 && j%2===0){
          const u=horizontal(a,b,.14);
          const ix=(b[1]-a[1])/len*.70, iz=-(b[0]-a[0])/len*.70;
          batch.box([u[0]+ix,u[1]+iz],[1,0],.23,.23,base,foot(a),metal,metal,4);
        }
        run+=len;
      }
    }
    if(!detailed){
      const v3=(q,h)=>[q[0],h,q[1]];
      if(gable){
        const {v0,v1,v2,v3:w,m0,m1}=gable;
        batch.litRoof([v3(v0,eave),v3(m0,top),v3(m1,top),v3(w,eave)],[true,true,true,true],roof);
        batch.litRoof([v3(m0,top),v3(v1,eave),v3(v2,eave),v3(m1,top)],[true,true,true,true],roof);
        for(const [a,b,m] of [[v0,v1,m0],[v2,w,m1]])batch.surface([v3(a,eave),v3(b,eave),v3(m,top)],[[0,0],[1,0],[.5,1]],[0,1,2],wall,0,2);
      }else{
        const edgeId=(a,b)=>Math.min(a,b)*coords.length+Math.max(a,b);
        const outlines=new Set();
        for(const ring of rings)for(let k=0;k<ring.length;k++)outlines.add(edgeId(ring[k],ring[(k+1)%ring.length]));
        for(let i=0;i<triangles.length;i+=3){
          const ids=[triangles[i],triangles[i+1],triangles[i+2]];
          const verts=ids.map(j=>v3(at(j),top));
          batch.litRoof(verts,ids.map((a,k)=>outlines.has(edgeId(a,ids[(k+1)%3]))),roof);
          if(canopy||baseDM>10){
            const soffit=canopy?foot(at(triangles[i])):base;
            batch.top(verts.map(v=>[v[0],soffit,v[2]]).reverse(),screen,2);
          }
        }
      }
      return;
    }
    if(!device.length || gable)return;
    const [dx,dy,angle,du,dv,dh]=device;
    const c=[ox+dx*.1,oz-dy*.1],dir=[Math.cos(angle*.001),-Math.sin(angle*.001)];
    const u=du*.1,v=dv*.1,h=dh*.1;
    const sub=(a,b)=>[c[0]+a*dir[0]-b*dir[1],c[1]+a*dir[1]+b*dir[0]];
    if(kind===3){
      // Low, long daylight strips on production roofs.
      const n=u>8?3:2;
      for(let i=0;i<n;i++)batch.box(sub((i+.5)*2*u/n-u,0),dir,u/n*.84,v*.72,top,top+h,metal,skylight,5);
    }else if(kind===0 || kind===5 || kind===6){
      // Screened mechanical plant, with fan housings and separate access walkway.
      batch.box(c,dir,u,v,top,top+h,screen,cap);
      for(let i=-1;i<=1;i+=2)batch.box(sub(i*u*.42,0),dir,u*.27,v*.62,top+h,top+h+.45,screen,metal);
    }else if(kind===1 || kind===4){
      batch.box(sub(-u*.27,0),dir,u*.70,v,top,top+h,wall,cap,4);
      if(u>4)batch.box(sub(u*.63,0),dir,u*.28,v*.69,top,top+h*.48,screen,metal);
    }else if(seed%3){
      batch.box(sub(-u*.24,0),dir,u*.70,v*.76,top,top+h,wall,roof,4);
    }
  }
  const all=[...tiles.values()];
  // Blender authoring uses this same mesh builder, one OSM footprint at a time.
  // Tile batching below is reserved for the interactive renderer.
  if(options.exportFootprint){
    for(const t of all)for(const row of t.rows){
      if(!options.selectFootprint(row[1],-row[2]))continue;
      const b=new Batch(THREE);
      draw(row,t,b,false);draw(row,t,b,true);
      options.exportFootprint(row,t,b);
    }
    return;
  }
  function buildTile(t,detailed){
    const b=new Batch(THREE);
    for(const row of t.rows)draw(row,t,b,detailed);
    const m=b.mesh(current);
    if(m){
      m.position.set(t.cx,0,t.cz);m.name=detailed?'近景 · 阳台、屋顶设备与采光带':'OSM 建筑 · 立面与屋顶';
      parent.add(m);
    }
    return m;
  }
  for(const t of all)t.mesh=buildTile(t,false);
  function update(camera,target){
    if(!parent.visible)return;
    const range=camera.position.distanceTo(target);
    const reach=Math.max(4000,range*2.45);
    const pending=[];
    for(const t of all){
      const dx=Math.abs(t.cx-target.x),dz=Math.abs(t.cz-target.z);
      const inView=dx<reach+t.size*.8 && dz<reach+t.size*.8;
      if(t.mesh)t.mesh.visible=inView;
      const dist=Math.hypot(Math.max(0,Math.abs(camera.position.x-t.cx)-t.size*.65),
                            Math.max(0,Math.abs(camera.position.z-t.cz)-t.size*.65),camera.position.y*.8);
      const wanted=inView&&range<4400&&dist<(t.detail?.visible?2200:1750);
      if(wanted && !t.ready)pending.push({t,dist});
      if(t.detail)t.detail.visible=wanted;
    }
    pending.sort((a,b)=>a.dist-b.dist);
    for(const {t} of pending.slice(0,2)){t.detail=buildTile(t,true);t.ready=true;}
    return pending.length>2;
  }
  function setStyle(style){
    current=style==='clay'?clay:material;
    for(const t of all)for(const m of [t.mesh,t.detail])if(m)m.material=current;
  }
  function setTheme(theme){dusk.value=theme==='night'?2:['dusk','twilight'].includes(theme)?1:0;}
  parent.userData.buildingStats={...source.stats,displayedFootprints:count,excluded:source.rows.length-count};
  return {update,setStyle,setTheme,setNightTime(t){nightClock.value=t;},stats:parent.userData.buildingStats};
}

function footprintKind(kind){
  const k=String(kind||'');
  if(/office|commercial|retail|hotel/.test(k))return 0;
  if(/industrial|warehouse|factory/.test(k))return 3;
  if(/school|university|hospital|civic|public/.test(k))return 4;
  if(/house|detached|semidetached|terrace|bungalow|yes|hut|cabin/.test(k))return 7;
  return 1;
}
function footprintSeed(id){
  let a=2166136261;
  for(const c of String(id))a=Math.imul(a^c.charCodeAt(0),16777619);
  return a>>>0;
}

// Same wall, window and roof batch as the Nanshan district buildings.
export function facadeMesh(THREE,records,heightAt,material,origin=[0,0]){
  const batch=new Batch(THREE);
  const swatch=new Map();
  const col=hex=>{if(!swatch.has(hex))swatch.set(hex,new THREE.Color(hex));return swatch.get(hex);};
  const ox=origin[0],oz=origin[1];
  const local=p=>[p[0]-ox,p[1]-oz];
  for(const building of records){
    const rings=(building.rings||[]).map(ring=>ring.map(local)).filter(ring=>ring.length>=3);
    if(!rings.length)continue;
    const outer=rings[0].map(p=>new THREE.Vector2(p[0],p[1]));
    const holes=rings.slice(1).map(ring=>ring.map(p=>new THREE.Vector2(p[0],p[1])));
    let tris=[];
    try{tris=THREE.ShapeUtils.triangulateShape(outer,holes);}catch{continue;}
    const flat=[outer,...holes].flat();
    let foundation=-Infinity;
    for(const p of outer)foundation=Math.max(foundation,heightAt(p.x+ox,p.y+oz));
    if(!Number.isFinite(foundation))continue;
    const height=Math.max(4,Number(building.height)||8);
    const top=foundation+height;
    const seed=footprintSeed(building.id);
    const kind=footprintKind(building.kind);
    const wall=col(palette[kind][seed%palette[kind].length]);
    const roof=col(roofing[kind][seed%3]);
    batch.paint(kind,seed%997,3.2,height,nightContext(kind,seed,seed%9,rings[0][0][0],rings[0][0][1],'yes'));
    const outline=new Set();
    const edgeKey=(p,q)=>{
      const a=Math.round(p[0]*10)+','+Math.round(p[1]*10),b=Math.round(q[0]*10)+','+Math.round(q[1]*10);
      return a<b?a+'|'+b:b+'|'+a;
    };
    for(const ring of rings)for(let i=0;i<ring.length;i++)outline.add(edgeKey(ring[i],ring[(i+1)%ring.length]));
    let gable=null;
    const quad=rings[0];
    if(quad.length===4 && (kind===7 || (kind===2 && height<12 && seed%5===0))){
      const lengths=quad.map((a,i)=>Math.hypot(quad[(i+1)%4][0]-a[0],quad[(i+1)%4][1]-a[1]));
      const tangents=quad.map((a,i)=>[(quad[(i+1)%4][0]-a[0])/lengths[i],(quad[(i+1)%4][1]-a[1])/lengths[i]]);
      if(Math.abs(tangents[0][0]*tangents[1][0]+tangents[0][1]*tangents[1][1])<.12 && Math.abs(lengths[0]-lengths[2])<1.7 && Math.abs(lengths[1]-lengths[3])<1.7){
        const s=lengths[0]<lengths[1]?0:1;
        const v0=quad[s],v1=quad[(s+1)%4],v2=quad[(s+2)%4],v3=quad[(s+3)%4];
        gable={v0,v1,v2,v3,m0:horizontal(v0,v1,.5),m1:horizontal(v2,v3,.5),drop:Math.min(height*.21,3.8,lengths[s]*.235)};
      }
    }
    const eave=gable?top-gable.drop:top;
    const foot=p=>Math.min(foundation,heightAt(p[0]+ox,p[1]+oz));
    for(let k=0;k<rings.length;k++){
      const ring=rings[k];
      let run=0;
      for(let j=0;j<ring.length;j++){
        const a=ring[j],b=ring[(j+1)%ring.length];
        const len=Math.hypot(b[0]-a[0],b[1]-a[1]);
        if(len<.04)continue;
        const recessed=kind===1&&k===0&&height>12&&len>14&&len<95&&((j+seed)%3===0);
        if(recessed){
          const inset=Math.min(1.05,len*.033);
          const u=horizontal(a,b,.18),v=horizontal(a,b,.82);
          const ix=(b[1]-a[1])/len*inset,iz=-(b[0]-a[0])/len*inset;
          const ur=[u[0]+ix,u[1]+iz],vr=[v[0]+ix,v[1]+iz];
          for(const [l,h] of [[a,u],[u,ur],[ur,vr],[vr,v],[v,b]])
            batch.wall(l,h,foot(l),foot(h),eave,eave,wall,Math.hypot(l[0]-h[0],l[1]-h[1]),0,0,foundation);
        }else batch.wall(a,b,foot(a),foot(b),eave,eave,wall,len<7?0:len,len<7?run:0,0,foundation);
        run+=len;
      }
    }
    const up=(q,h)=>[q[0],h,q[1]];
    if(gable){
      const {v0,v1,v2,v3,m0,m1}=gable;
      batch.litRoof([up(v0,eave),up(m0,top),up(m1,top),up(v3,eave)],[true,true,true,true],roof);
      batch.litRoof([up(m0,top),up(v1,eave),up(v2,eave),up(m1,top)],[true,true,true,true],roof);
      for(const [a,b,m] of [[v0,v1,m0],[v2,v3,m1]])batch.surface([up(a,eave),up(b,eave),up(m,top)],[[0,0],[1,0],[.5,1]],[0,1,2],wall,0,2);
    }else for(const tri of tris){
      const verts=tri.map(i=>{const p=flat[i];return [p.x,top,p.y];});
      if(verts.length!==3)continue;
      const pts=tri.map(i=>[flat[i].x,flat[i].y]);
      batch.litRoof(verts,[0,1,2].map(i=>outline.has(edgeKey(pts[i],pts[(i+1)%3]))),roof);
    }
  }
  const mesh=batch.mesh(material);
  if(mesh)mesh.position.set(ox,0,oz);
  return mesh;
}
