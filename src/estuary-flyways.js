import * as T from 'three';
import {makeMember,birdPose} from './flock-motion.js';
import {renderFlocks} from './flock-renderer.js';

// Each anchor is a fixed point in the city's metre grid. The high paths sweep
// the aerial approaches; separate low birds traverse water and wooded banks.
// x, altitude, z, heading from east, half-length, turning radius, group size, flock type.
const corridors={
  shanghai:[
    [-825,348,678,54,176,86,9,'flight'],[-655,275,541,64,280,140,11,'soar'],
    [-340,18,211,-53,116,32,9,'gull'],[-354,31,-598,-67,122,37,8,'gull'],
    [-311,81,106,91,171,51,10,'gull'],[-83,38,50,5,216,48,9,'gull'],
    [-1203,124,1597,-27,186,66,8,'soar'],[-206,15,-372,-66,260,75,8,'gull'],
    [730,36,-1012,-23,318,54,12,'flight'],[674,36,1595,-19,291,62,10,'gull'],
    [-1820,529,1277,53,255,72,9,'flight'],[-3320,856,2150,59,234,81,8,'flight'],
  ],
  hangzhou:[
    [1814,725,1607,-45,183,72,10,'flight'],
    [1294,1176,2009,-32,176,75,11,'flight'],[1078,1017,1700,-39,346,129,13,'soar'],
    [-4877,1003,-1522,-108,200,98,9,'flight'],[-27,383,-284,-44,177,75,9,'flight'],
    [-8200,22,-931,-104,110,38,8,'gull'],[-8212,27,-929,162,142,42,7,'gull'],
    [-7530,24,-1046,88,158,41,10,'gull'],
    [-6052,226,-3661,23,144,63,7,'soar'],[-8453,196,-7422,61,175,54,8,'soar'],
    [-550,21,-590,42,278,87,10,'gull'],[281,22,121,26,250,97,14,'flight'],
    [-7830,33,120,18,238,96,11,'flight'],[-8000,27,-1820,98,207,56,9,'gull'],
    [-8206,31,-9415,78,129,29,7,'gull'],[-14670,36,-3610,-32,246,84,9,'flight'],
  ],
  feixian:[
    [420,48,-180,36,170,64,8,'flight'],
    [-360,22,240,-18,150,52,7,'gull'],
    [760,18,90,88,210,74,8,'gull'],
    [-640,70,-420,12,160,58,6,'soar'],
  ]
};
export function estuaryRoutes(city,ceiling=()=>0,origin=[0,0,0]){
  return corridors[city].flatMap(([x,y,z,heading,a,b,count,type],i)=>{
    x+=origin[0];z+=origin[2];y+=origin[1];
    const angle=heading*Math.PI/180,dx=Math.cos(angle),dz=Math.sin(angle);
    const points=[],cumulative=[0],circle=[],steps=144;
    for(let j=0;j<=steps;j++){
      const t=j*2*Math.PI/steps,l=a*Math.sin(t),q=b*(1-Math.cos(t));
      const px=x+dx*l-dz*q,pz=z+dz*l+dx*q;
      const top=Math.max(ceiling(px,pz),ceiling(px+22,pz),ceiling(px-22,pz),ceiling(px,pz+22),ceiling(px,pz-22));
      circle.push([px,Math.max(y+7*Math.sin(t)+4*Math.sin(2*t),top+13),pz]);
    }
    // Anticipate obstacles on both sides of each turn, preserving flight speed
    // and a gradual climb instead of jumping when a bird passes a roof edge.
    for(let pass=0;pass<2;pass++)for(const sign of [1,-1])for(let n=0;n<steps;n++){
      const j=sign===1?n:steps-1-n,k=(j+steps-sign)%steps,p=circle[j],prev=circle[k];
      p[1]=Math.max(p[1],prev[1]-.27*Math.hypot(p[0]-prev[0],p[2]-prev[2]));
    }
    circle[steps]=circle[0];
    for(let n=1;n<=steps;n++)cumulative.push(cumulative[n-1]+Math.hypot(...circle[n].map((v,k)=>v-circle[n-1][k])));
    const length=cumulative[steps],step=length/steps;
    for(let j=0,k=1;j<steps;j++){
      const dist=j*step;while(cumulative[k]<dist)k++;
      const f=(dist-cumulative[k-1])/(cumulative[k]-cumulative[k-1]);
      points.push(circle[k].map((v,axis)=>v*f+circle[k-1][axis]*(1-f)));
    }
    const center=points.reduce((sum,p)=>sum.map((v,k)=>v+p[k]/steps),[0,0,0]);
    const members=Array.from({length:count},(_,j)=>{
      const m=makeMember(j,i+31);
      if(type==='gull'){m.across*=j%4===0?1.22:.72;m.trailing*=.82;m.rise*=.70;}
      else if(type==='soar'){m.across*=1.68;m.trailing*=1.35;m.cadence*=.72;}
      m.scale*=type==='gull'?1.23:1.47;return m;
    });
    const route={points,step,length,center,radius:70+Math.max(...points.map(p=>Math.hypot(...p.map((v,k)=>v-center[k])))),
      birds:members,speed:type==='gull'?12.4:15.6,direction:1,egret:type==='gull'?0:1,start:28,phase:i*1.72};
    if(type==='soar')return [route];
    // A second smaller group approaches from the other end of the waterway.
    // It stays in world space when an observer pans or turns away.
    const trailing=Array.from({length:Math.ceil(count*.62)},(_,j)=>{
      const m=makeMember(j,i+78);m.rise+=6;m.across=m.across*.65+12;m.scale*=1.21;return m;
    });
    return [route,{...route,birds:trailing,direction:-1,start:132,speed:type==='gull'?-11.6:-13.9,phase:i+.7}];
  });
}
export function estuaryBirds(city,ceiling,origin=[0,0,0]){
  const group=new T.Group(),routes=estuaryRoutes(city,ceiling,origin);
  group.name=city==='shanghai'?'浦江与苏州河飞鸟':city==='hangzhou'?'钱塘与西湖飞鸟':'费县上空飞鸟';
  const flock=renderFlocks(T,group,routes,{range:6400,distanceGain:1.5,gainDistance:900,bankLight:.9});
  return {group,count:routes.reduce((n,r)=>n+r.birds.length,0),update(t,camera,night,enabled){
    flock.update(t,camera,'river',night?'night':'day',enabled);
  },dispose(){flock.dispose();}};
}
export function planBirds(ctx,routes,time,scale,night){
  if(scale<.04)return;
  const p=new Float64Array(7),leader=new Float64Array(7);
  ctx.save();ctx.lineCap='round';ctx.lineWidth=1.35/scale;ctx.strokeStyle=night?'#e1dfce':'#3e5155';
  const wing=Math.max(2.1,3.7/scale);
  for(const route of routes){
    if(scale<.2&&(route.center[1]>150||route.direction<0))continue;
    birdPose(route,route.birds[0],time,leader);
    const spread=Math.max(1,Math.min(5,.72/scale));
    for(const [i,bird] of route.birds.entries()){
      if(scale<.2&&i>4)break;
      birdPose(route,bird,time,p);
      p[0]=leader[0]+(p[0]-leader[0])*spread;p[2]=leader[2]+(p[2]-leader[2])*spread;
      const rx=p[5]*wing,rz=-p[3]*wing,beat=.13+.33*Math.cos(time*bird.cadence*3+bird.phase);
      ctx.beginPath();ctx.moveTo(p[0]-rx-p[3]*wing*.32,p[2]-rz-p[5]*wing*.32);
      ctx.quadraticCurveTo(p[0]-rx*.42+p[3]*wing*beat,p[2]-rz*.42+p[5]*wing*beat,p[0],p[2]);
      ctx.quadraticCurveTo(p[0]+rx*.42+p[3]*wing*beat,p[2]+rz*.42+p[5]*wing*beat,p[0]+rx-p[3]*wing*.32,p[2]+rz-p[5]*wing*.32);ctx.stroke();
    }
  }
  ctx.restore();
}
