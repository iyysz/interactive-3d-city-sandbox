import * as T from 'three';
import {contains} from './blocks.js';

function vessel(type){
  const boat=new T.Group(),tour=type===0,ferry=type===1;
  const length=tour?45:ferry?26:63,beam=tour?9.5:ferry?8.7:10.8;
  const hullCol=tour?'#233b50':ferry?'#164854':'#6b352d';
  const mat=(color,metalness=0)=>new T.MeshStandardMaterial({color,roughness:.55,metalness});
  const hull=mat(hullCol,.33),wall=mat('#eee4ca'),roof=mat(tour?'#ae6343':'#397481'),glazing=mat('#315768',.52);
  const lamp=new T.MeshStandardMaterial({color:'#ffdba0',emissive:'#ffc681',emissiveIntensity:.45});
  function deck(profile,y,h,m){
    const s=new T.Shape();profile.forEach(([x,z],i)=>i?s.lineTo(x,-z):s.moveTo(x,-z));s.closePath();
    const geo=new T.ExtrudeGeometry(s,{depth:h,bevelEnabled:false});geo.rotateX(-Math.PI/2);
    const mesh=new T.Mesh(geo,m);mesh.position.y=y;boat.add(mesh);return mesh;
  }
  const hullOutline=[[0,length*.51],[-beam*.36,length*.39],[-beam*.50,length*.22],[-beam*.49,-length*.42],[-beam*.35,-length*.5],[beam*.35,-length*.5],[beam*.49,-length*.42],[beam*.5,length*.22],[beam*.36,length*.39]];
  deck(hullOutline,-.64,2.3,hull);deck(hullOutline.map(([x,z])=>[x*.99,z*.99]),1.64,.18,wall);
  function box(w,h,d,x,y,z,m){const b=new T.Mesh(new T.BoxGeometry(w,h,d),m);b.position.set(x,y,z);boat.add(b);}
  const dz=tour?length*.65:ferry?length*.71:length*.22,zc=type===2?-length*.28:-1;
  for(let j=0;j<(tour?2:1);j++){
    const w=beam*(.78-j*.16),d=dz*(1-j*.19),base=1.83+j*2.45;
    box(w,1.9,d,0,base+.97,zc,wall);box(w+.08,1.07,d+.09,0,base+1.12,zc,glazing);
    for(let z=-d*.46;z<d*.48;z+=2.6)box(w+.12,1.15,.18,0,base+1.11,zc+z,wall);
    box(w+.65,.26,d+.8,0,base+2.04,zc,roof);box(w+.59,.10,d*.98,0,base+1.92,zc,lamp);
  }
  if(type===2)for(let r=0;r<2;r++)for(let k=0;k<4;k++)box(3.45,2.44,6.17,(r-.5)*3.65,3.03,(k-1.1)*6.65,mat(k%3===0?'#8a4c40':r?'#647968':'#977e58'));
  box(.13,3,.13,0,tour?8.2:5.3,zc+dz*.31,wall);box(.28,.24,.28,0,tour?9.8:6.95,zc+dz*.31,lamp);
  const wakePath=new T.BufferGeometry(),p=[],indices=[],a=[];
  for(let j=0;j<17;j++){const f=j/16;for(const s of [-1,1]){
    const w=beam*.37+f*15;p.push(s*w,.12,-.43*length-f*55,s*(w+1.1+f*2),.12,-.43*length-f*55);a.push((1-f)*.30,0);}
    if(j<16)for(let k=0;k<4;k+=2){const i=j*4+k;indices.push(i,i+4,i+1,i+1,i+4,i+5);}
  }
  wakePath.setAttribute('position',new T.Float32BufferAttribute(p,3));wakePath.setAttribute('intensity',new T.Float32BufferAttribute(a,1));wakePath.setIndex(indices);
  const wake=new T.Mesh(wakePath,new T.ShaderMaterial({side:T.DoubleSide,transparent:true,depthWrite:false,
    vertexShader:'attribute float intensity;varying float a;void main(){a=intensity;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader:'varying float a;void main(){gl_FragColor=vec4(.69,.76,.72,a);}'}));boat.add(wake);return boat;
}

export function riverTraffic(g,options={}){
  const group=new T.Group(),craft=[];
  const pattern=options.pattern||/黄浦|Huangpu/i;
  const polygons=g.water.filter(w=>pattern.test(w.name||''));
  const wet=(p)=>polygons.some(w=>contains(w.rings[0],p.x,p.y)&&!w.rings.slice(1).some(r=>contains(r,p.x,p.y)));
  const lines=(g.routes||[]).filter(r=>pattern.test(r.name||'')&&r.kind!=='ferry');
  const northSouth=lines.map(r=>r.points).sort((a,b)=>b.length-a.length)[0];
  function track(raw,margin,maxRadius){
    const path=[];
    for(let i=2;i<raw.length;i+=2){
      const a=new T.Vector2(raw[i-2],raw[i-1]),b=new T.Vector2(raw[i],raw[i+1]),d=a.distanceTo(b),n=Math.max(1,Math.ceil(d/55));
      for(let j=0;j<n;j++)path.push(a.clone().lerp(b,j/n));
    }
    path.push(new T.Vector2(raw.at(-2),raw.at(-1)));
    let stretches=[[]];for(const p of path){if(p.length()<=maxRadius&&wet(p))stretches.at(-1).push(p);else if(stretches.at(-1).length)stretches.push([]);}
    const pts=stretches.sort((a,b)=>b.length-a.length)[0];if(pts.length<6)return null;
    const d=[0];for(let i=1;i<pts.length;i++)d.push(d.at(-1)+pts[i].distanceTo(pts[i-1]));
    const l=d.at(-1);if(l<margin*2+40)return null;
    return {length:l-2*margin,at(s,offset=0){
      const dist=margin+T.MathUtils.clamp(s,0,l-2*margin);let lo=0,hi=d.length-1;while(hi-lo>1){const m=(lo+hi)>>1;if(d[m]<dist)lo=m;else hi=m;}
      const dir=pts[hi].clone().sub(pts[lo]).normalize(),pt=pts[lo].clone().lerp(pts[hi],(dist-d[lo])/(d[hi]-d[lo]||1));
      const shift=pt.clone().addScaledVector(new T.Vector2(-dir.y,dir.x),offset);return wet(shift)?shift:pt;
    }};
  }
  const reach=options.reach??3400;
  const main=northSouth?track(northSouth,36,reach):null;
  const ferry=(g.routes||[]).filter(r=>r.kind==='ferry').map(r=>({r,d:Math.hypot(r.points[0],r.points[1])})).sort((a,b)=>a.d-b.d)[0];
  const fallback=options.fallback===false?null:[-118,536.5,800.8,841.4];
  const crossingSource=ferry?.d<1800?ferry.r.points:fallback;
  const crossing=crossingSource?track(crossingSource,32,Math.min(reach,2000)):null;
  for(const [i,lane] of [main,main,main,main,crossing].entries()){
    if(!lane)continue;const obj=vessel(i===4?1:i%2===0?0:2);group.add(obj);
    craft.push({obj,lane,phase:[.24,.48,.64,.86,.45][i],sign:i%2?-1:1,offset:i===4?0:i%2?32:-28,speed:i===4?4.4:i%2?3.8:6.1});
  }
  const heightOf=options.height||(()=>0);
  function update(t){for(const b of craft){const f=t*b.sign*b.speed/b.lane.length+b.phase*2,s=1-Math.abs(1-T.MathUtils.euclideanModulo(f,2)),s2=1-Math.abs(1-T.MathUtils.euclideanModulo(f+.001*b.sign,2));
    const p=b.lane.at(s*b.lane.length,b.offset),q=b.lane.at(s2*b.lane.length,b.offset);
    b.obj.position.set(p.x,heightOf(p.x,p.y)+.12+.075*Math.sin(t*.73+b.phase*21),p.y);b.obj.rotation.set(.006*Math.sin(t*.76+b.phase),Math.atan2(q.x-p.x,q.y-p.y),.011*Math.sin(t*.55+b.phase));
  }}
  update(0);return {group,update,count:craft.length};
}

