import {gunzipSync} from 'three/addons/libs/fflate.module.js';
import {mountHangzhou} from './scene.js';
import {mountPlan} from './plan.js';
import {regions} from './regions.js';
import {attachHorizon} from './horizon.js';
import {attachGroundDetail} from './ground-detail.js';
import {attachPreciseStreets} from './precise-streets.js';
import {showSections} from './city-show.js';
import {createShanghaiController} from '../shanghai/controller.js';
import {createFeixianController} from '../feixian/scene.js';

const $=id=>document.getElementById(id);
const hz=$('hz-experience'),sz=$('sz-experience'),chooser=$('atlas-chooser'),archive=$('hz-archive');
const params=new URLSearchParams(location.search),names={hangzhou:'杭州',shenzhen:'深圳 · 南山',shanghai:'上海 · 外滩',feixian:'临沂 · 费县'};
const shanghai=createShanghaiController();
const feixian=createFeixianController();
let scoreRunning=true,seeking=false;
function drawScore(_camera,_target,_flight,_world,seconds,playing){
  if(!Number.isFinite(seconds)||$('hz-score').hidden)return;
  scoreRunning=playing;
  const sec=Math.floor(seconds),part=showSections.find(s=>seconds<s.end)||showSections[0];
  const label=$('hz-score-title'),stamp=$('hz-score-time'),control=$('hz-score-play');
  if(label.textContent!==part.title)label.textContent=part.title;
  const time=String(sec).padStart(2,'0')+' / 48 s';if(stamp.value!==time)stamp.value=time;
  if(!seeking&&Math.abs($('hz-score-seek').valueAsNumber-seconds)>.09)$('hz-score-seek').value=String(seconds);
  const action=playing?'暂停':'播放';if(control.textContent!==action)control.textContent=action;
  control.setAttribute('aria-label',action+'灯光秀');
}
const aliases={sun:'金球 太阳 日月同辉',moon:'月亮 日月同辉',lotus:'大莲花 奥体主体育场',
  tennis:'小莲花 网球馆',gate:'世纪中心 杭州之门 双子塔',raffles:'来福士双塔 Raffles',civic:'市民中心 环廊'};
const kindNames={motion:'场景动态',labels:'地标标注',buildings:'街区建筑',landmarks:'地标模型',trees:'植被',birds:'飞鸟',roads:'交通',water:'水系',terrain:'地形'};
let selectedCity,engine,opening,sites=[],currentId=null,spawningPlan=false;
let placeIndex,shownPlace=null;
const launchers=[...document.querySelectorAll('.atlas-opener')];
const previousBrand=sz.querySelector('.brand>div:last-child');
const szCity=document.createElement('button');szCity.type='button';szCity.className='atlas-switch-sz';
szCity.setAttribute('aria-haspopup','dialog');szCity.setAttribute('aria-label','切换城市，当前深圳');
previousBrand.replaceWith(szCity);szCity.append(previousBrand);launchers.push(szCity);
for(const button of launchers)button.onclick=()=>{chooser.showModal();chooser.querySelector('[aria-current="true"]')?.focus();};
for(const d of [chooser,archive]){
  d.querySelector('[data-close]').onclick=()=>d.close();
  d.addEventListener('click',e=>{if(e.target===d){const r=d.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)d.close();}});
}
const encoded=id=>$(id)?.textContent.trim();
function bytes(id){
  const s=encoded(id);if(!s)throw Error('缺少本地资源 '+id);
  return Uint8Array.fromBase64?Uint8Array.fromBase64(s):Uint8Array.from(atob(s),v=>v.charCodeAt(0));
}
function renderDirectory(){
  const query=$('hz-search').value.trim().toLowerCase();
  const rows=[];
  for(const [group,label] of [[true,'西湖与周边名胜'],[false,'钱塘江两岸']]){
    const matches=sites.filter(m=>!!m.heritage===group&&[m.name,m.area,aliases[m.id],m.aliases].join(' ').toLowerCase().includes(query));
    if(!query&&matches.length){const title=document.createElement('h3');title.textContent=label;rows.push(title);}
    for(const m of matches){
    const btn=document.createElement('button');btn.type='button';btn.dataset.hzPlace=m.id;btn.setAttribute('aria-current',String(m.id===currentId));
    const thumbnail=document.createElement('img');thumbnail.alt='';thumbnail.width=62;thumbnail.height=44;thumbnail.src='data:image/jpeg;base64,'+encoded('hz-thumb-'+m.id);
    const name=document.createElement('span');name.textContent=m.name;
    const area=document.createElement('small');area.textContent=m.area||'';name.append(area);btn.append(thumbnail,name);
    btn.onclick=()=>{engine?.focus(m.id);selectSite(m.id);if(innerWidth<680)panel('hz-index','hz-directory',false);};rows.push(btn);
    }
  }
  if(query){
    const matches=regions.filter(r=>r.name.includes(query));
    for(const r of matches){
      const btn=document.createElement('button');btn.type='button';btn.className='hz-search-place';btn.dataset.region=r.id;
      const text=document.createElement('span'),small=document.createElement('small');text.textContent=r.name;small.textContent='取景点';text.append(small);btn.append(text);
      btn.onclick=()=>{engine?.setMode(r.id);selectSite(null);panel('hz-index','hz-directory',false);};
      rows.push(btn);
    }
    if(!placeIndex)placeIndex=JSON.parse(new TextDecoder().decode(gunzipSync(bytes('hz-places'))));
    const candidates=placeIndex.filter(p=>p.name.toLowerCase().includes(query)&&!sites.some(m=>m.name===p.name))
      .sort((a,b)=>Number(b.name.toLowerCase()===query)-Number(a.name.toLowerCase()===query)||a.name.length-b.name.length);
    const seen=new Set(matches.map(r=>r.name));let count=0;
    for(const p of candidates){
      if(seen.has(p.name))continue;seen.add(p.name);if(++count>12)break;
      const btn=document.createElement('button');btn.type='button';btn.className='hz-search-place';
      const text=document.createElement('span'),small=document.createElement('small');text.textContent=p.name;small.textContent='地图地点';text.append(small);btn.append(text);
      btn.onclick=()=>{
        engine?.focusPoint(p.name,...p.xy);selectSite(null);shownPlace=p;
        $('hz-info').hidden=false;$('hz-area').textContent='地图地点';$('hz-name').textContent=p.name;
        $('hz-description').textContent='东经 '+(120.22+p.xy[0]/96265).toFixed(5)+'°，北纬 '+(30.235-p.xy[1]/110852).toFixed(5)+'°';
        $('hz-isolate').hidden=true;$('hz-file').hidden=true;
        if(innerWidth<680)panel('hz-index','hz-directory',false);
      };rows.push(btn);
    }
  }
  if(!rows.length){const empty=document.createElement('p');empty.textContent='暂无匹配地标';rows.push(empty);}
  $('hz-list').replaceChildren(...rows);
}
function selectSite(id){
  shownPlace=null;$('hz-isolate').hidden=spawningPlan;$('hz-file').hidden=false;
  $('hz-stones').hidden=spawningPlan||id!=='santan';
  currentId=id;const m=sites.find(s=>s.id===id);
  $('hz-info').hidden=!m;
  if(m){$('hz-name').textContent=m.name;$('hz-area').textContent=m.area||'';$('hz-description').textContent=m.description||'';}
  for(const b of $('hz-list').querySelectorAll('button'))b.setAttribute('aria-current',String(b.dataset.hzPlace===id));
}
function panel(btn,id,on){$(id).hidden=!on;$(btn).setAttribute('aria-expanded',String(on));}
function sync(s){
  if(!s)return;
  hz.dataset.night=String(s.night);hz.dataset.mode=s.mode;hz.dataset.style=s.style;
  $('hz-regions').value=regions.some(r=>r.id===s.mode)?s.mode:'';
  $('hz-stage').setAttribute('aria-busy',String(!!s.flying));
  for(const [id,key] of [['hz-tour','tour'],['hz-night','night']])$(id).setAttribute('aria-pressed',String(Boolean(s[key])));
  $('hz-night').querySelector('span').textContent=s.night?'日景':'全城灯光秀';$('hz-night').setAttribute('aria-label',s.night?'切换到日景':'观看全城灯光秀');
  $('hz-score').hidden=!s.night||s.style==='clay';
  hz.querySelectorAll('[data-hz-view]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.hzView===s.mode)));
  hz.querySelectorAll('[data-hz-style]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.hzStyle===s.style)));
  hz.querySelectorAll('[data-hz-layer]').forEach(b=>{const k=b.dataset.hzLayer;b.checked=!!(k in s?s[k]:s.layers?.[k]);});
  if(currentId!==(s.selected??null)||(shownPlace&&s.mode!=='place'))selectSite(s.selected??null);
  $('hz-isolate').textContent=s.mode==='single'?'回到街区':'单体环绕';
}
function drawArchive(){
  const m=sites.find(s=>s.id===currentId);if(!m)return;
  $('hz-archive-name').textContent=m.name;$('hz-archive-area').textContent=m.area||'';
  $('hz-archive-desc').textContent=m.description||'';
  const a=$('hz-archive-source');a.hidden=!m.sourceUrl;if(m.sourceUrl)a.href=m.sourceUrl;
  const media=$('hz-archive-media');media.replaceChildren();
  for(const [key,label] of [['photo','实景参考'],['elevations','Blender 模型 · 多视图'],['views','Seedream 5.5 · 建筑多视图'],['materials','Seedream 5.5 · 材质参照']]){
    const data=encoded('hz-'+key+'-'+m.id);if(!data)continue;
    const fig=document.createElement('figure'),im=document.createElement('img'),cap=document.createElement('figcaption');
    const caption=key==='photo'&&m.id==='huxinting'?'实景参考 · 湖心亭岛全景':label;
    im.alt=m.name+' · '+caption;im.src='data:image/jpeg;base64,'+data;cap.textContent=caption;
    if(key==='photo'&&m.photo){
      const credit=document.createElement('a'),license=document.createElement('a');
      credit.href=m.photo.url;credit.textContent=m.photo.author;license.href=m.photo.licenseUrl;license.textContent=m.photo.license;
      for(const link of [credit,license]){link.target='_blank';link.rel='noopener';}
      cap.append(' · ',credit,' · ',license,' · '+(m.photo.modified||'等比缩小'));
    }
    fig.append(im,cap);media.append(fig);
  }
  archive.showModal();archive.scrollTop=0;
}
async function openHangzhou(){
  $('hz-status').textContent='正在打开杭州城市沙盘…';
  await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
  const geo=JSON.parse(new TextDecoder().decode(gunzipSync(bytes('hz-geography'))));
  sites=JSON.parse(encoded('hz-manifest'));
  renderDirectory();
  const config={canvas:$('hz-canvas'),container:$('hz-stage'),geography:geo,landmarks:sites,
    onPick:selectSite,onState:sync,onFrame:drawScore};
  const notes=$('hz-data-notes');
  notes.textContent='详图区 36.5 × 23.7 公里，'+geo.buildings.length.toLocaleString('zh-CN')+' 个建筑面，'+sites.length+' 组专题地标。普通楼高综合地图标注、楼层、公开项目资料和遥感估算，缺少可靠观测处沿用估值。植被按地类布置。';
  const p=document.createElement('p');
  p.textContent='高程采用 Copernicus WorldDEM-30 © DLR e.V. 2010–2014、© Airbus Defence and Space GmbH 2014–2018，由欧盟和 ESA 根据 Copernicus 计划提供。部分道路断面、溪槽宽深、普通楼立面及植物形态为景观复原。';
  notes.after(p);
  const forcedPlan=params.get('hz-renderer')==='2d';
  geo.orthophoto=new Image();geo.orthophoto.src='data:image/jpeg;base64,'+encoded('hz-ortho');await geo.orthophoto.decode();
  try{
    if(forcedPlan)throw Error('选用平面地图');
    await attachHorizon(geo,bytes('hz-horizon-relief'),encoded('hz-horizon-photo'));
    await attachGroundDetail(geo,key=>encoded('hz-ground-'+key));
    await attachPreciseStreets(geo,gunzipSync(bytes('hz-street-glb')),JSON.parse(new TextDecoder().decode(bytes('hz-street-index'))));
    geo.plantings=gunzipSync(bytes('hz-trees'));
    geo.parkGrowth=gunzipSync(bytes('hz-park-growth'));
    geo.parkSpecies=gunzipSync(bytes('hz-park-species')).buffer;
    geo.parkFixtures=gunzipSync(bytes('hz-park-fixtures')).buffer;
    geo.waterMeshes=JSON.parse(new TextDecoder().decode(gunzipSync(bytes('hz-waves'))));
    const models=sites.map(m=>({...m,glb:gunzipSync(bytes('hz-model-'+m.id)).slice().buffer}));
    engine=await mountHangzhou({...config,landmarks:models});
    hz.dataset.renderer='webgl';
  }catch(e){
    if(!forcedPlan)console.warn('杭州图形场景不可用，切换至离线平面地图',e);
    const old=config.canvas,newCanvas=old.cloneNode(false);old.replaceWith(newCanvas);spawningPlan=true;
    engine=mountPlan({...config,canvas:newCanvas});
    hz.dataset.renderer='2d';$('hz-isolate').hidden=true;
    hz.querySelector('[data-hz-layer="terrain"]').closest('label').hidden=true;
    notes.prepend('当前使用离线平面地图。');
  }
  $('hz-status').textContent='';hz.dataset.ready='true';
  engine.setActive(selectedCity==='hangzhou');sync(engine.state());
}
function startHangzhou(){
  if(!opening)opening=openHangzhou().catch(error=>{
    console.error(error);opening=null;$('hz-status').textContent='杭州数据载入失败，点击重试';$('hz-status').style.pointerEvents='auto';$('hz-status').onclick=()=>{if(!opening)startHangzhou();};
  });
  return opening;
}
function currentFromUrl(){
  const id=location.hash.slice(1);if(Object.hasOwn(names,id))return id;
  const queryCity=params.get('city');if(Object.hasOwn(names,queryCity))return queryCity;
  if(decodeURIComponent(location.pathname.split('/').pop()||'').startsWith('费县'))return 'feixian';
  if(decodeURIComponent(location.pathname.split('/').pop()||'').startsWith('上海'))return 'shanghai';
  if(decodeURIComponent(location.pathname.split('/').pop()||'').startsWith('杭州'))return 'hangzhou';
  if(decodeURIComponent(location.pathname.split('/').pop()||'').startsWith('深圳'))return 'shenzhen';
  if(params.size&&!params.has('hz-renderer'))return 'shenzhen';
  try{const saved=localStorage.getItem('city-sandbox.place');if(Object.hasOwn(names,saved))return saved;}catch{}
  return 'shenzhen';
}
function activate(city){
  if(city===selectedCity)return;
  selectedCity=city;const showHz=city==='hangzhou';document.documentElement.dataset.city=city;
  sz.hidden=city!=='shenzhen';hz.hidden=!showHz;shanghai.activate(city==='shanghai');feixian.activate(city==='feixian');document.title=names[city]+'城市沙盘';
  for(const b of chooser.querySelectorAll('[data-to-city]'))b.setAttribute('aria-current',String(b.dataset.toCity===city));
  if(archive.open)archive.close();if(chooser.open)chooser.close();
  if(engine)engine.setActive(showHz);
  if(showHz)startHangzhou();
  window.dispatchEvent(new CustomEvent('atlas:city',{detail:{city}}));
}
for(const b of chooser.querySelectorAll('[data-to-city]'))b.onclick=()=>{
  const city=b.dataset.toCity;
  chooser.close();
  try{localStorage.setItem('city-sandbox.place',city);}catch{}
  if(location.hash.slice(1)!==city)location.hash=city;
  activate(city);
  (city==='shenzhen'?szCity:document.querySelector('#'+(city==='hangzhou'?'hz':city==='feixian'?'fx':'sh')+'-experience .atlas-opener'))?.focus({preventScroll:true});
};
window.addEventListener('hashchange',()=>activate(currentFromUrl()));
for(const [key,name] of Object.entries(kindNames)){
  const label=document.createElement('label'),box=document.createElement('input');box.type='checkbox';box.checked=true;box.dataset.hzLayer=key;
  box.onchange=()=>{if(key==='motion')engine?.setMotion(box.checked);else if(key==='labels')engine?.setLabels(box.checked);else engine?.setLayer(key,box.checked);};
  label.append(name,box);$('hz-switches').append(label);
}
function hideInfo(){selectSite(null);$('hz-info').hidden=true;}
$('hz-file').onclick=drawArchive;
$('hz-search').oninput=renderDirectory;
$('hz-search').onkeydown=e=>{if(e.key==='Enter')$('hz-list').querySelector('button')?.click();};
$('hz-index').onclick=()=>{panel('hz-index','hz-directory',$('hz-directory').hidden);if(!$('hz-directory').hidden){panel('hz-layers','hz-settings',false);$('hz-search').focus();}};
$('hz-layers').onclick=()=>{panel('hz-layers','hz-settings',$('hz-settings').hidden);if(!$('hz-settings').hidden&&innerWidth<680)panel('hz-index','hz-directory',false);};
$('hz-close-settings').onclick=()=>panel('hz-layers','hz-settings',false);
$('hz-close-info').onclick=()=>{$('hz-info').hidden=true;};
$('hz-back').onclick=()=>{engine?.overview();hideInfo();};
$('hz-tour').onclick=()=>{if(engine)engine.setTour(!engine.state().tour);};
$('hz-night').onclick=()=>{if(engine)engine.setNight(!engine.state().night);};
$('hz-score-play').onclick=()=>engine?.playShow(!scoreRunning);
$('hz-score-seek').onpointerdown=()=>{seeking=true;};
window.addEventListener('pointerup',()=>{seeking=false;});
$('hz-score-seek').oninput=e=>engine?.seekShow(e.target.valueAsNumber);
$('hz-isolate').onclick=()=>{if(engine?.state().mode==='single')engine.focus(currentId);else if(!spawningPlan)engine?.setMode('single');};
$('hz-stones').onclick=()=>{if(currentId==='santan')engine?.focus(currentId,{group:true});};
hz.querySelectorAll('[data-hz-view]').forEach(b=>b.onclick=()=>{engine?.setMode(b.dataset.hzView);hideInfo();});
const districtCameras=['wulinblocks','gongshublocks','eastblocks','xiashablocks','qilin','zunbao'];
const landscapeCameras=['westlake','birdwater','lakeshore','longjing','nangaofeng','jiuxi','baoshi','tea','wetland','canal','xiasha'];
for(const [label,places] of [
  ['城区天际线与街坊',districtCameras.map(id=>regions.find(r=>r.id===id))],
  ['湖山与滨水',landscapeCameras.map(id=>regions.find(r=>r.id===id))],
  ['其他取景',regions.filter(r=>!districtCameras.includes(r.id)&&!landscapeCameras.includes(r.id))]
]){
  const group=document.createElement('optgroup');group.label=label;
  for(const place of places)group.append(new Option(place.name,place.id));
  $('hz-regions').append(group);
}
$('hz-regions').onchange=e=>{if(e.target.value){engine?.setMode(e.target.value);hideInfo();}};
hz.querySelectorAll('[data-hz-style]').forEach(b=>b.onclick=()=>engine?.setStyle(b.dataset.hzStyle));
$('hz-in').onclick=()=>engine?.zoom(1.3);$('hz-out').onclick=()=>engine?.zoom(1/1.3);
function immerse(on){hz.classList.toggle('hz-immersive',on);$('hz-restore').hidden=!on;}
$('hz-hide').onclick=()=>immerse(true);$('hz-restore').onclick=()=>immerse(false);
document.addEventListener('keydown',e=>{
  if(selectedCity!=='hangzhou'||archive.open||chooser.open)return;
  if(e.key==='Escape'){immerse(false);panel('hz-layers','hz-settings',false);panel('hz-index','hz-directory',false);}
  if(e.key==='/'&&!['INPUT','TEXTAREA'].includes(e.target.tagName)){e.preventDefault();immerse(false);panel('hz-index','hz-directory',true);$('hz-search').focus();}
});
const initialCity=currentFromUrl();
if(!location.hash){try{history.replaceState(history.state,'','#'+initialCity);}catch{}}
activate(initialCity);
