const fs = require('node:fs');
const path = require('node:path');
const zlib=require('node:zlib');

const dir = path.resolve(__dirname,"../src");
const project = path.dirname(dir);
const modules = path.join(project, 'node_modules');
const esbuild = require('esbuild');

async function build() {
  const readJson=file=>JSON.parse(fs.readFileSync(file,'utf8'));
  const index=readJson(path.join(dir,'landmark-index.json'));
  const ground=readJson(path.join(dir,'landmark-ground.json'));
  if(!index.length || new Set(index.map(m=>m.id)).size!==index.length)throw new Error('地标索引为空或包含重复建筑');
  const media=[];
  function embed(id,data){
    media.push('<script type="application/octet-stream" id="'+id+'">'+data+'</script>');
  }
  const glbDir=path.join(dir,'assets','landmarks');
  const materialLabels=readJson(path.join(glbDir,'material-labels.json'));
  for(const m of index){
    if(!/^[a-z]+$/.test(m.id)||!Array.isArray(m.center)||m.center.length!==3||!(m.radius>0))throw new Error('地标元数据错误 '+m.id);
    const entry=ground.sites[m.id];
    if(!entry||!Number.isFinite(entry.y))throw new Error('缺少落位标高 '+m.id);
    m.base=entry.y;
    m.materialLabels=materialLabels[m.id];
    if(m.materialLabels?.length!==4)throw new Error('缺少材质板象限说明 '+m.id);
    const photo=path.join(project,'references','shenzhen',m.id,'photo.json');
    if(fs.existsSync(photo))m.photo=readJson(photo);
    if(!m.photo&&m.id==='qianhai'){
      m.creditNote='建筑外观按场馆、幕墙工程与公开实景核对。对照左栏使用建模底图。';
      m.referenceUrl='https://www.qhicc.com.cn/VenueIntroduction';
    }
    const glb=fs.readFileSync(path.join(glbDir,m.id+'.glb'));
    if(glb.toString('ascii',0,4)!=='glTF'||glb.readUInt32LE(8)!==glb.length)throw new Error('GLB文件无效 '+m.id);
    embed('landmark-model-'+m.id,zlib.gzipSync(glb,{level:7}).toString('base64'));
    embed('landmark-far-'+m.id,zlib.gzipSync(fs.readFileSync(path.join(glbDir,m.id+'-far.glb')),{level:7}).toString('base64'));
    for(const kind of ['angles','compare','clay','materials','night']){
      const jpg=fs.readFileSync(path.join(glbDir,m.id+'-'+kind+'.jpg'));
      if(jpg.readUInt16BE(0)!==0xffd8)throw new Error('地标参考图无效 '+m.id);
      embed('landmark-'+kind+'-'+m.id,jpg.toString('base64'));
    }
  }
  const safeJson=data=>JSON.stringify(data).replace(/</g,'\\u003c');
  media.unshift('<script id="landmark-index" type="application/json">'+safeJson(index)+'</script>');
  media.unshift('<script id="landmark-exclusions" type="application/json">'+safeJson(ground.excludeBuildingIds||[])+'</script>');
  const result = await esbuild.build({
    entryPoints:[path.join(dir,'main.js')],bundle:true,write:false,
    minify:true,format:'iife',legalComments:'inline',charset:'utf8',
    nodePaths:[modules],target:['chrome109','edge109','firefox116','safari16.4'],
  });
  const script = result.outputFiles[0].text.replace(/<\/script/gi,'<\\/script');
  const hz=path.join(dir,'hangzhou'), models=path.join(hz,'landmarks');
  const hzSites=require('../src/hangzhou/read-sites.cjs')(models);
  const geography=fs.readFileSync(path.join(hz,'geography.json'));
  embed('hz-ortho',fs.readFileSync(path.join(hz,'ground-ortho.jpg')).toString('base64'));
  embed('hz-horizon-photo',fs.readFileSync(path.join(hz,'horizon-ortho.jpg')).toString('base64'));
  embed('hz-horizon-relief',fs.readFileSync(path.join(hz,'horizon-relief.json.gz')).toString('base64'));
  embed('hz-street-glb',zlib.gzipSync(fs.readFileSync(path.join(hz,'precise-streets.glb'))).toString('base64'));
  embed('hz-street-index',fs.readFileSync(path.join(hz,'precise-streets.json')).toString('base64'));
  for(const [key,file] of Object.entries({materials:'ground-materials.jpg',parcels:'ground-parcels.png',relief:'ground-relief.png',canopy:'hillside-canopy.png',roads:'ground-roads.json.gz',tea:'tea-contours.json.gz'}))
    embed('hz-ground-'+key,fs.readFileSync(path.join(hz,file)).toString('base64'));
  embed('hz-trees',fs.readFileSync(path.join(hz,'plantings.bin.gz')).toString('base64'));
  embed('hz-park-growth',fs.readFileSync(path.join(hz,'park-growth.bin.gz')).toString('base64'));
  for(const [key,file] of [['species','garden-species.glb'],['fixtures','garden-fixtures.glb']]){
    const source=fs.readFileSync(path.join(models,file));
    const webMesh=key==='fixtures'?require('../src/hangzhou/pack-garden.cjs')(source):source;
    embed('hz-park-'+key,zlib.gzipSync(webMesh,{level:7}).toString('base64'));
  }
  embed('hz-waves',fs.readFileSync(path.join(hz,'water-surfaces.json.gz')).toString('base64'));
  embed('hz-places',zlib.gzipSync(fs.readFileSync(path.join(project,'data','hangzhou-places.json')),{level:7}).toString('base64'));
  const hzIds=new Set(hzSites.map(s=>s.id));
  if(hzIds.size!==hzSites.length||['sun','moon','civic','raffles','lotus','tennis','gate'].some(id=>!hzIds.has(id)))throw Error('杭州地标索引不完整或编号重复');
  for(const site of hzSites){
    const photoDir=path.join(project,'references','hangzhou',site.id);
    site.photo=readJson(path.join(photoDir,'photo.json'));
    embed('hz-photo-'+site.id,fs.readFileSync(path.join(photoDir,'photo.jpg')).toString('base64'));
    const glb=fs.readFileSync(path.join(models,site.glb));
    if(glb.toString('ascii',0,4)!=='glTF'||glb.readUInt32LE(8)!==glb.length||![site.x,site.z].every(Number.isFinite))throw Error('杭州模型或坐标无效 '+site.id);
    embed('hz-model-'+site.id,zlib.gzipSync(glb,{level:8}).toString('base64'));
    site.archiveMedia=[];
    for(const mediaKind of ['views','materials','thumb']){
      let f=path.join(models,site.id+'-'+mediaKind+'.jpg');
      if(!fs.existsSync(f)&&site.heritage&&mediaKind==='thumb')f=path.join(photoDir,'photo.jpg');
      const jpg=fs.readFileSync(f);
      if(jpg.readUInt16BE(0)!==0xffd8)throw Error('杭州参考图无效 '+f);
      embed('hz-'+mediaKind+'-'+site.id,jpg.toString('base64'));
      if(mediaKind!=='thumb')site.archiveMedia.push(mediaKind);
    }
    if(site.heritage)
      embed('hz-elevations-'+site.id,fs.readFileSync(path.join(photoDir,'elevations.jpg')).toString('base64'));
  }
  embed('hz-geography',zlib.gzipSync(geography,{level:8}).toString('base64'));
  const hzBundle=await esbuild.build({entryPoints:[path.join(hz,'atlas.js')],bundle:true,write:false,minify:true,
    charset:'utf8',format:'iife',legalComments:'inline',nodePaths:[modules],target:['chrome109','edge109','firefox116','safari16.4']});
  const atlasJs=hzBundle.outputFiles[0].text.replace(/<\/script/gi,'<\\/script');
  const city=JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(dir,'assets','city.json.gz'))));
  const {lanes,piers}=JSON.parse(fs.readFileSync(path.join(project,'data','houhai-streets.json')));
  city.streetDetails={lanes,piers};delete city.tower;
  city.batches=city.batches.filter(p=>p.kind!=='districtBuildings'&&p.kind!=='hoBuildings');
  const zipped=zlib.gzipSync(Buffer.from(JSON.stringify(city)),{level:9}).toString('base64');
  const license = fs.readFileSync(path.join(modules,'three/LICENSE'),'utf8');
  const shanghaiData=require('../src/shanghai/pack.cjs')(embed,safeJson);
  const feixianDir=path.join(project,'data','feixian');
  const feixianIndex=JSON.parse(fs.readFileSync(path.join(feixianDir,'index.json'),'utf8'));
  let feixianData='<script type="application/json" id="fx-index">'+JSON.stringify(feixianIndex).replace(/</g,'\\u003c')+'</script>\n';
  const embedFeixian=(id)=>{
    feixianData+='<script type="application/octet-stream" id="'+id+'">'+fs.readFileSync(path.join(feixianDir,'payloads',id+'.gz')).toString('base64')+'</script>\n';
  };
  if(feixianIndex.terrain?.overview)embedFeixian(feixianIndex.terrain.overview.layer.id);
  for(const tile of feixianIndex.tiles)for(const layer of Object.values(tile.layers))embedFeixian(layer.id);
  const block = '<script type="application/octet-stream" id="city-data">'+zipped+'</script>\n'
    + media.join('\n')+'\n'
    + '<script type="text/plain" id="three-license">'+license+'</script>\n'
    + '<script type="application/json" id="hz-manifest">'+safeJson(hzSites)+'</script>\n'+shanghaiData+feixianData
    + '<script>'+atlasJs+'</script>\n<script>'+script+'</script>';
  const shell=fs.readFileSync(path.join(dir,'shell.html'),'utf8')
    .replace('<!-- CITY_NAVIGATION -->',()=>fs.readFileSync(path.join(hz,'atlas.html'),'utf8')+fs.readFileSync(path.join(dir,'shanghai/atlas.html'),'utf8')+fs.readFileSync(path.join(dir,'feixian/atlas.html'),'utf8'))
    .replace('</head>',()=>'<style>'+fs.readFileSync(path.join(hz,'atlas.css'),'utf8')+fs.readFileSync(path.join(dir,'shanghai/atlas.css'),'utf8')+fs.readFileSync(path.join(dir,'feixian/atlas.css'),'utf8')+'</style></head>');
  if(!shell.includes('<!-- APP_SCRIPT -->'))throw new Error('Missing shell insertion point');
  const outputDir=path.join(project,'dist');
  fs.mkdirSync(outputDir,{recursive:true});
  const out=path.join(outputDir,'city-sandbox.html');
  const temp=out+'.new';
  fs.writeFileSync(temp,shell.replace('<!-- APP_SCRIPT -->',()=>block),'utf8');
  fs.renameSync(temp,out);
  console.log(out,fs.statSync(out).size);
}
build().catch(error=>{console.error(error);process.exitCode=1;});

