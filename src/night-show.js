import {unzlibSync} from 'three/addons/libs/fflate.module.js';
import routes from './night-routes.json';
import {districtScoreGLSL} from './district-light-score.js';

const buildings=['spring','tencent','stadium','plaza','dji','seaarts','hex','library','qianhai'];
// Positions along each real structure determine where a light packet arrives.
// Distances in this shader repeat exactly at the end of the 48 s programme.
const architectureShader = `
const float nsTau=6.28318530718;
float nsSwell(float value){return .5+.5*cos(value);}
uniform float nsLmNight,nsLmClock,nsLmId,nsLmRole,nsLmHeight;
varying vec3 nsLmPoint;
varying vec4 nsDistrictCue;
vec3 nsLinkedFacade(){
  if(nsLmNight<.5 || nsLmRole==5. || nsLmRole==6.)return vec3(0.);
  vec3 p=nsLmPoint;
  vec3 normal=normalize(cross(dFdx(p),dFdy(p)));
  float vertical=1.-smoothstep(.4,.96,abs(normal.y));
  float h=clamp(p.y/nsLmHeight,0.,1.);
  // The mapped city wave reaches individual fittings. Glass, stone, and exposed
  // ribs each catch it at a different height, leaving unlit material in between.
  float band=.5+.5*cos(6.2831853*(1.3*h-nsLmClock/6.+.08*sin(p.x*.038)));
  float ribs=.5+.5*cos((p.x+p.z)*.16);
  float fitting=nsLmRole==4.?vertical*(.24+.71*pow(1.-h,1.8)):
    nsLmRole==3.?.74:nsLmRole==2.?.30+.65*ribs:
    nsLmRole==1.?vertical*(.10+.53*band*band):(.19+.37*vertical);
  float amount=nsLmId<2.5?.44:.98;
  vec3 hue=nsDistrictCue.x*vec3(.035,.92,1.30)+nsDistrictCue.y*vec3(1.58,.19,.29)
    +nsDistrictCue.z*vec3(.56,.29,1.19)+nsDistrictCue.w*vec3(1.69,.73,.17);
  return amount*fitting*(.45+.55*band)*hue;
}
// A narrow leading edge and a wider decaying wake travel along the same rail.
// Sub-pixel sources retain their energy when a landmark moves to its city LOD.
float nsWake(float rail,float head,float front,float tail){
  float d=fract(head-rail+.5)-.5;
  float sigma=mix(front,tail,smoothstep(-front*.35,front*.35,d));
  sigma=max(sigma,min(.07,.65*fwidth(rail)));
  float q=d/sigma;
  return exp(-q*q);
}
float nsCue(float t,float start,float end,float feather){
  return smoothstep(start-feather,start+feather,t)*(1.-smoothstep(end-feather,end+feather,t));
}
float nsAperture(float x,float duty){
  float w=max(fwidth(x)*1.2,.028),l=x-w*.5,r=x+w*.5;
  return clamp(((floor(r)-floor(l))*duty+min(fract(r),duty)-min(fract(l),duty))/w,0.,1.);
}
float nsNoiseCell(vec2 p){
  vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));q+=dot(q,q.yzx+33.33);
  return fract((q.x+q.y)*q.z);
}
vec3 nsArchitecturalLight(vec3 pigment){
  if(nsLmNight<.5)return vec3(0.);
  vec3 p=nsLmPoint;
  vec3 n=normalize(cross(dFdx(p),dFdy(p)));
  float t=nsLmClock,phase=nsTau*t/48.,z=clamp(p.y/nsLmHeight,0.,1.);
  float wall=1.-smoothstep(.45,.90,abs(n.y));
  float angle=atan(p.z,p.x);
  float across=abs(n.x)>abs(n.z)?p.z:p.x;
  vec2 grid=vec2(across/3.42,p.y/4.15);
  float mask=nsAperture(grid.x+.13,.73)*nsAperture(grid.y-.05,.52)*wall;
  float seed=nsNoiseCell(floor(grid/vec2(3.,1.))+nsLmId*13.);
  float resolved=1.-smoothstep(.35,1.7,max(fwidth(grid.x),fwidth(grid.y)));
  float groups=mix(.46,smoothstep(.44,.62,seed)*(.6+.4*seed),resolved);
  float glass=(nsLmRole==1.||nsLmRole==0.)?1.:0.;
  float metal=(nsLmRole==2.)?1.:0.;
  vec3 offices=mix(vec3(.44,.54,.55),vec3(.94,.51,.17),seed*seed)*mask*groups*glass;
  float wallWash=pow(1.-z,1.7);
  float surfaceDetail=mix(.38,1.,smoothstep(.025,.52,dot(pigment,vec3(.23,.54,.23))));
  vec3 lagoon=vec3(.022,.92,1.31),jade=vec3(.03,.69,.54);
  vec3 pearl=vec3(1.06,1.42,1.43),amber=vec3(1.8,.72,.15);
  if(nsLmId<.5){
    float az=angle/nsTau;
    float rib=nsAperture(az*56.+.12,.19),floorBand=nsAperture(p.y/4.15,.78);
    float channel=metal*1.12+glass*(.22+.48*rib+.21*floorBand);
    float score=1.-nsCue(t,14.,37.,1.7);
    // Two scalloped wavefronts ascend the 56-column tube, then strike the crown.
    // A 1.38-building path lets individual runs enter at street level and exit above the peak.
    float path=(z+.12*sin(angle*2.+z*2.2)+.055*cos(angle+5.2*z))/1.38;
    float lead=t/6.+.095;
    float wave=nsWake(path,lead,.037,.121);
    float filament=nsWake(path,lead,.012,.027);
    float second=nsWake(path+.08*sin(angle-z*3.2),lead-.23,.024,.080);
    float ribs=.40+.60*nsSwell(angle*3.-z*4.+phase);
    vec3 ascent=(lagoon*wave*1.94+pearl*filament*.85+jade*second*.94)*(.115+.885*score);
    // Return passage. A separate warm pulse moves down the structure later in the score.
    float falling=nsWake((1.-z+.09*sin(angle+z*4.))/1.38,t/8.+.04,.035,.125);
    float finale=nsCue(t,36.5,46.8,1.4);
    vec3 trail=amber*falling*finale*2.1;
    float tip=smoothstep(.81,.996,z);
    float crownArrival=nsWake(.715,lead,.028,.088);
    return offices*.24+metal*vec3(.042,.075,.086)+
      channel*((ascent+trail)*(.61+.39*ribs)+pearl*tip*crownArrival*score*1.08);
  }
  if(nsLmId<1.5){
    float tier=p.y<62.?0.:p.y<138.?1.:2.;
    // The lower and middle bridges run mostly north–south. The upper gallery turns
    // east–west. Relay direction reverses at the middle crossing.
    float along=tier>1.5?(p.x+59.)/131.:(p.z+88.)/141.;
    if(tier==1.)along=1.-along;
    float rail=(tier+.07+.83*clamp(along,0.,1.))/3.;
    float head=(t-25.)/12.;
    float pass=nsWake(rail,head,.026,.113);
    float spark=nsWake(rail,head,.013,.032);
    float cue=nsCue(t,24.6,38.4,1.4);
    float bridges=nsLmRole==3.?1.:nsLmRole==8.?.37:0.;
    if(nsLmRole==0.)bridges=smoothstep(.022,.12,pigment.r-pigment.b);
    float grille=.24+.78*nsAperture(p.y/1.39,.27)+.57*nsAperture(across/4.6,.13);
    vec3 heat=mix(vec3(1.95,.40,.085),vec3(2.27,1.0,.35),tier*.5);
    vec3 chase=heat*pass*1.62+pearl*spark*.67;
    return offices*.29+bridges*grille*(vec3(.15,.054,.016)+chase*(.29+.71*cue))
      +metal*vec3(.033,.049,.057);
  }
  if(nsLmId<2.5){
    float shell=(nsLmRole==2.||nsLmRole==0.)?1.:0.;
    // Two packets pass each other along the pearl lattice. The sweep on the lower
    // perimeter reaches each bay before the corresponding high bay in the roof.
    vec2 plan=p.xz/vec2(248.,116.);
    float around=atan(plan.y,plan.x)/nsTau;
    float rail=around+.097*z+.021*sin(p.x*.021);
    float lap=(t-11.)/8.;
    float silk=nsWake(rail,lap,.039,.152);
    float tip=nsWake(rail,lap,.018,.042);
    float reverse=nsWake(-rail,lap+.37,.029,.103);
    float focus=nsCue(t,10.9,26.2,1.7);
    float reunion=nsCue(t,39.1,45.,1.2);
    // A coral ribbon gives the stadium its own colour when it takes over from
    // the tower. A lavender echo moves against it and returns at the finale.
    vec3 mainWave=vec3(1.95,.18,.28)*silk*1.62+vec3(1.55,.86,.61)*tip*.69;
    vec3 counterWave=vec3(.52,.36,1.16)*reverse*1.20;
    float perforation=mix(.52,1.,surfaceDetail);
    float grounds=nsLmRole==6.?1.:0.;
    return shell*perforation*(vec3(.034,.051,.057)+mainWave*(.10+.90*focus)+counterWave*(.11+.54*focus+.71*reunion))
      +offices*.16+grounds*pigment*.22;
  }
  if(nsLmId<3.5){
    // Gallery windows radiate from beneath stone volumes; the planted roof stays dark.
    float stone=(nsLmRole==4.||nsLmRole==0.)?1.:0.;
    float terrace=nsWake((p.x*.69+p.z*.72)/280.,t/24.,.065,.17);
    float grazing=.24+.38*pow(nsSwell(p.x*.047+p.z*.024),2.)+.38*terrace;
    return glass*vec3(1.30,.62,.29)*(.18+.36*mask+.20*terrace)
      +stone*vec3(.94,.55,.35)*(.035+.34*wallWash*grazing)*surfaceDetail;
  }
  if(nsLmId<4.5){
    // DJI's actual exoskeleton and thin bridge are picked out in cool white.
    float structural=nsLmRole==2.?1.:nsLmRole==0.?nsAperture((across*.94+p.y)*.053,.11)*wall:0.;
    float bridge=nsLmRole==3.?1.:0.;
    float truss=nsWake((abs(p.x)*.40+p.y)/269.,t/12.+.64,.035,.11);
    float crossing=nsWake((p.x+46.)/142.,t/12.+.16,.035,.13);
    return offices*.26+structural*(vec3(.066,.12,.16)+vec3(.32,.64,.78)*truss)
      +bridge*(vec3(.097,.23,.28)+pearl*crossing*.70);
  }
  if(nsLmId<5.5){
    // Soft theatre light under the cantilevers; the waterfront stair catches a cooler wash.
    float soffit=nsLmRole==3.?1.:0.,white=nsLmRole==2.?1.:0.;
    float lantern=nsWake((p.x*.66-p.z*.75)/190.,t/24.,.07,.16);
    return glass*vec3(1.18,.58,.23)*(.15+.32*mask)+soffit*vec3(1.26,.52,.19)*(.30+.46*lantern)
      +white*vec3(.28,.55,.68)*(.07+.15*(1.-z))+(nsLmRole==4.?1.:0.)*vec3(.16,.27,.35)*wallWash*.24;
  }
  if(nsLmId<6.5){
    float stone=nsLmRole==4.||nsLmRole==0.?1.:0.;
    float washes=.40+.60*pow(nsSwell(across*.49+.1*nsSwell(phase)),3.);
    return glass*vec3(1.44,.69,.30)*(.19+.25*mask)+stone*vec3(.91,.64,.38)*(.07+.42*washes*(1.-.74*z))*surfaceDetail;
  }
  if(nsLmId<7.5){
    float ribs=nsLmRole==2.?1.:0.;
    float reading=nsWake((p.x*.44+p.z*.90)/540.,t/24.,.07,.16);
    return glass*vec3(1.36,.77,.37)*(.10+.44*mask)+ribs*vec3(.31,.62,.73)*(.13+.53*reading);
  }
  float eave=nsLmRole==2.?1.:0.,louver=nsLmRole==3.||nsLmRole==0.?1.:0.;
  float row=nsWake((p.x*.70-p.z*.72)/209.,t/24.,.06,.14);
  return glass*vec3(1.48,.75,.31)*(.20+.24*mask)+eave*vec3(1.05,.75,.43)*.24+
    louver*mix(vec3(.59,.33,.17),vec3(1.06,.93,.56),row)*(.20+.27*row)*surfaceDetail;
}
`;

function fabricationRole(id,material,far){
  if(far)return 0;
  const s=String(material.userData.fabrication||material.name).toLowerCase();
  const family=material.userData.surfaceFamily||'';
  if(id==='qianhai'&&/丝印|鱼腹/.test(s))return 3;
  if(id==='spring'&&/不锈钢|压条/.test(s))return 2;
  if(id==='tencent'&&/copper.?dark/.test(s))return 8;
  if(id==='tencent'&&(/copper/.test(s)||family==='copper-screen'))return 3;
  if(id==='dji'&&/grating/.test(s))return 3;
  if(id==='seaarts'&&/timber/.test(s))return 3;
  if(/glass|glazing|幕墙|玻璃|塔冠三角/.test(s)||/glass/.test(family)||id==='tencent'&&/teal|lit|bright|dark|shadow/.test(s))return 1;
  if(id==='stadium'&&/football turf|mown grass|running track|chalk pitch/.test(s))return 6;
  if(/lawn|grass|turf|plants|pool|paving|promenade/.test(s))return 5;
  if(/pearl|aluminium shell|flashing|露|structural steel|brise soleil|金属檐|封檐|屋面立边|pearl white/.test(s))return 2;
  if(/stone|ashlar|granite|石材|花岗|灰麻石/.test(s))return 4;
  return 7;
}

export function createLandmarkLighting(){
  const enabled={value:0},seconds={value:0},materials=new Map();
  function bind(material,id,height,far=false,site){
    if(!material?.isMeshStandardMaterial||materials.has(material))return;
    const kind=buildings.indexOf(id);if(kind<0)return;
    const oldEnv=material.envMapIntensity;
    materials.set(material,oldEnv);
    const before=material.onBeforeCompile,key=material.customProgramCacheKey();
    const role=fabricationRole(id,material,far);
    material.customProgramCacheKey=()=>key+'/night-facades-v7';
    material.onBeforeCompile=(shader,renderer)=>{
      before.call(material,shader,renderer);
      Object.assign(shader.uniforms,{nsLmNight:enabled,nsLmClock:seconds,nsLmId:{value:kind},nsLmRole:{value:role},nsLmHeight:{value:height},
        nsLmSite:{value:[site.x,site.z]}});
      shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nvarying vec3 nsLmPoint;varying vec4 nsDistrictCue;uniform vec2 nsLmSite;uniform float nsLmNight,nsLmClock;\n'+districtScoreGLSL)
        .replace('#include <begin_vertex>','#include <begin_vertex>\nnsLmPoint=position;nsDistrictCue=nsLmNight>.5?nsDistrictChannels(nsLmSite+position.xz,nsLmClock):vec4(0.);');
      shader.fragmentShader=shader.fragmentShader.replace('#include <common>','#include <common>\n'+architectureShader)
        .replace('#include <emissivemap_fragment>','#include <emissivemap_fragment>\ntotalEmissiveRadiance+=nsArchitecturalLight(diffuseColor.rgb)+nsLinkedFacade();');
    };
    if(enabled.value)material.envMapIntensity=oldEnv*.12;
    material.needsUpdate=true;
  }
  return {bind,setNight(on){enabled.value=on?1:0;for(const [m,intensity] of materials)m.envMapIntensity=on?intensity*.12:intensity;},
    setTime(t){seconds.value=((t%48)+48)%48;}};
}

export function createNightShow(T,layers,heightAt,countyLines){
  const lighting=createLandmarkLighting(),clock={value:0},screenHeight={value:900};
  const street=new T.Group();street.name=countyLines?'费县道路夜间照明':'南山街巷夜间照明';street.visible=false;layers.roads.add(street);
  let built=false;
  if(countyLines){buildCountyRoutes(T,street,heightAt,clock,screenHeight,countyLines);built=true;}
  return {lighting,clock,street,setTime(t){clock.value=((t%48)+48)%48;lighting.setTime(clock.value);},
    setNight(on){lighting.setNight(on);if(on&&!built){buildRoutes(T,street,heightAt,clock,screenHeight);built=true;}street.visible=on;},
    resize(){screenHeight.value=typeof window==='undefined'?900:window.innerHeight*Math.min(2,window.devicePixelRatio||1);}};
}

function buildRoutes(T,street,heightAt,clock,screenHeight){
  const bytes=unzlibSync(Uint8Array.from(atob(routes.bytes),c=>c.charCodeAt(0)));
  const raw=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const lamps=[],types=[],ribbon=[],attrs=[],tris=[],poles=[];
  const spacings=[44,37,41,44,49,24],widths=[6.4,5.9,4.7,3.6,2.6,1.25],heights=[8,7.4,6.9,6,4.7,2.5];
  for(let cursor=0;cursor<bytes.length;){
    const k=raw.getUint8(cursor),flags=raw.getUint8(cursor+1),seed=raw.getUint16(cursor+2,true),count=raw.getUint16(cursor+4,true);
    cursor+=6;
    let lastX=0,lastZ=0,run=0,next=(seed%97)/97*spacings[k];
    for(let i=0;i<count;i++){
      const x=raw.getInt16(cursor,true),z=raw.getInt16(cursor+2,true);cursor+=4;
      if(i>0){
        const len=Math.hypot(x-lastX,z-lastZ);
        if(len>.45){
          const dx=(x-lastX)/len,dz=(z-lastZ)/len,w=widths[k],deck=flags&31;
          for(;next<run+len;next+=spacings[k]){
            const u=next-run;
            const sign=(flags&32)||k<2?1:(Math.floor(next/spacings[k])%2?1:-1);
            const lx=lastX+dx*u-dz*w*sign,lz=lastZ+dz*u+dx*w*sign;
            const ground=heightAt(lx,lz)+deck,head=ground+heights[k];
            const arm=k===5?.27:Math.min(1.15,w*.22);
            const footX=lx-dz*arm*sign,footZ=lz+dx*arm*sign;
            lamps.push(lx,head,lz);types.push(k,(seed%29)/29);
            poles.push(footX,ground,footZ,footX,head+.08,footZ,footX,head+.08,footZ,lx,head,lz);
          }
          if(k<4){
            const start=attrs.length/4;
            const y0=heightAt(lastX,lastZ)+deck+.48,y1=heightAt(x,z)+deck+.48;
            for(const [mx,my,mz,length] of [[lastX,y0,lastZ,run],[x,y1,z,run+len]]){
              for(const sign of [-1,1]){
                ribbon.push(mx-dz*w*sign,my,mz+dx*w*sign);
                attrs.push(length+seed%440,sign,k,length/spacings[k]-(seed%97)/97);
              }
            }
            tris.push(start,start+1,start+2,start+1,start+3,start+2);
          }
          run+=len;
        }
      }
      lastX=x;lastZ=z;
    }
  }
  finishStreet(T,street,lamps,types,ribbon,attrs,tris,poles,clock,screenHeight);
}

const lampRank={motorway:0,trunk:0,motorway_link:1,trunk_link:1,primary:1,primary_link:2,secondary:2,secondary_link:3,tertiary:3,tertiary_link:4,unclassified:4,residential:4,living_street:5};
function buildCountyRoutes(T,street,heightAt,clock,screenHeight,lines){
  const lamps=[],types=[],ribbon=[],attrs=[],tris=[],poles=[];
  const spacings=[44,37,41,44,49,24],widths=[6.4,5.9,4.7,3.6,2.6,1.25],heights=[8,7.4,6.9,6,4.7,2.5];
  for(const line of lines){
    if(lamps.length/3>=6000)break;
    const pts=line.points;
    if(!pts||pts.length<2)continue;
    const k=lampRank[line.kind]??4;
    const seed=(Math.imul(Math.round(pts[0][0]),1597334677)^Math.imul(Math.round(pts[0][1]),3812015801))>>>0;
    let run=0,next=(seed%97)/97*spacings[k];
    for(let i=1;i<pts.length;i++){
      const lastX=pts[i-1][0],lastZ=pts[i-1][1],x=pts[i][0],z=pts[i][1];
      const len=Math.hypot(x-lastX,z-lastZ);
      if(len<=.45)continue;
      const dx=(x-lastX)/len,dz=(z-lastZ)/len,w=widths[k];
      for(;next<run+len&&lamps.length/3<6000;next+=spacings[k]){
        const u=next-run,sign=k<2?1:(Math.floor(next/spacings[k])%2?1:-1);
        const lx=lastX+dx*u-dz*w*sign,lz=lastZ+dz*u+dx*w*sign;
        const ground=heightAt(lx,lz),head=ground+heights[k];
        const arm=k===5?.27:Math.min(1.15,w*.22);
        const footX=lx-dz*arm*sign,footZ=lz+dx*arm*sign;
        lamps.push(lx,head,lz);types.push(k,(seed%29)/29);
        poles.push(footX,ground,footZ,footX,head+.08,footZ,footX,head+.08,footZ,lx,head,lz);
      }
      if(k<4){
        const start=attrs.length/4;
        const y0=heightAt(lastX,lastZ)+.48,y1=heightAt(x,z)+.48;
        for(const [mx,my,mz,length] of [[lastX,y0,lastZ,run],[x,y1,z,run+len]]){
          for(const side of [-1,1]){
            ribbon.push(mx-dz*w*side,my,mz+dx*w*side);
            attrs.push(length+seed%440,side,k,length/spacings[k]-(seed%97)/97);
          }
        }
        tris.push(start,start+1,start+2,start+1,start+3,start+2);
      }
      run+=len;
    }
  }
  finishStreet(T,street,lamps,types,ribbon,attrs,tris,poles,clock,screenHeight);
  street.userData.coverage={ways:lines.length,km:0,luminaires:lamps.length/3};
}

function finishStreet(T,street,lamps,types,ribbon,attrs,tris,poles,clock,screenHeight){
  const uprights=new T.BufferGeometry();uprights.setAttribute('position',new T.Float32BufferAttribute(poles,3));
  const fixtures=new T.LineSegments(uprights,new T.ShaderMaterial({
    transparent:true,depthWrite:false,toneMapped:false,
    vertexShader:`varying float fade;void main(){vec4 mv=modelViewMatrix*vec4(position,1.);gl_Position=projectionMatrix*mv;
      fade=1.-smoothstep(95.,570.,-mv.z);}`,
    fragmentShader:`varying float fade;void main(){if(fade<.012)discard;gl_FragColor=vec4(.25,.29,.31,.39*fade);}`
  }));
  fixtures.name='夜间路灯杆与挑臂';fixtures.raycast=()=>{};street.add(fixtures);
  const glow=new T.BufferGeometry();glow.setAttribute('position',new T.Float32BufferAttribute(lamps,3));glow.setAttribute('lampData',new T.Float32BufferAttribute(types,2));
  const lights=new T.Points(glow,new T.ShaderMaterial({
    uniforms:{nsScreen:screenHeight},transparent:true,blending:T.AdditiveBlending,depthWrite:false,toneMapped:false,
    vertexShader:`attribute vec2 lampData; uniform float nsScreen;varying vec3 glowColor;varying float fade;
      void main(){vec4 mv=modelViewMatrix*vec4(position,1.);gl_Position=projectionMatrix*mv;
        float depth=max(1.,-mv.z);float meters=lampData.x>4.5?3.5:5.8;
        float scale=meters*.5*nsScreen*projectionMatrix[1][1]/depth;
        gl_PointSize=clamp(scale+1.35,1.0,27.);fade=clamp(scale*.94,.14,1.);
        glowColor=mix(vec3(.99,.57,.25),vec3(.96,.83,.58),lampData.y);
        if(lampData.x>4.5)glowColor=mix(vec3(.98,.66,.31),vec3(.64,.88,.89),lampData.y*.65);
      }`,
    fragmentShader:`varying vec3 glowColor;varying float fade;void main(){float r=length(gl_PointCoord-.5)*2.;if(r>=1.)discard;
      float a=exp(-r*r*23.)*.92+pow(1.-r,2.)*.21;
      gl_FragColor=vec4(glowColor,a*fade);}`
  }));
  lights.name='按 OSM 道路与滨水步道布置的灯点';lights.raycast=()=>{};street.add(lights);
  const geometry=new T.BufferGeometry();geometry.setAttribute('position',new T.Float32BufferAttribute(ribbon,3));geometry.setAttribute('routeData',new T.Float32BufferAttribute(attrs,4));geometry.setIndex(tris);
  const traffic=new T.Mesh(geometry,new T.ShaderMaterial({
    uniforms:{time:clock},side:T.DoubleSide,transparent:true,depthWrite:false,blending:T.AdditiveBlending,toneMapped:false,
    vertexShader:`attribute vec4 routeData;varying vec4 route;varying float range;void main(){route=routeData;vec4 v=modelViewMatrix*vec4(position,1.);range=-v.z;gl_Position=projectionMatrix*v;}`,
    fragmentShader:`uniform float time;varying vec4 route;varying float range;
      void main(){float lanes=abs(route.y);float edge=1.-smoothstep(.73,1.,lanes);
        float side=sign(route.y),spacing=route.z<1.5?113.:159.;
        float convoy=fract(route.x/spacing-side*time/48.*(route.z<1.5?5.:3.));
        float fw=max(fwidth(convoy),.007);float car=1.-smoothstep(.012,.038+min(fw,.034),abs(convoy-.50));
        car*=exp(-pow((lanes-.49)*5.7,2.))*(1.-smoothstep(1900.,5300.,range));
        // Light reaches the street in a series of overlapping soft pools below
        // the mapped lamp spacing. Distant pools merge before aliasing.
        float gap=abs(fract(route.w+.5)-.5);
        float pool=exp(-gap*gap*24.)*(.60+.40*lanes);
        pool=mix(pool,.27,smoothstep(.18,.55,fwidth(route.w)));
        float asphalt=edge*(.008+pool*(.084+.022*float(route.z<2.)));
        vec3 hue=side<0.?vec3(1.,.22,.075):vec3(.93,.82,.59);
        gl_FragColor=vec4(mix(vec3(.70,.48,.27),hue,car),asphalt+car*.57);
      }`
  }));
  traffic.name='主干道双向行车灯迹';traffic.raycast=()=>{};street.add(traffic);
  street.userData.coverage={ways:routes.ways,km:routes.km,luminaires:lamps.length/3};
}
