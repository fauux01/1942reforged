import * as T from './vendor/three.module.js';
import { GLTFLoader } from './vendor/loaders/GLTFLoader.js';
import { OrbitControls } from './vendor/controls/OrbitControls.js';
import { clone } from './vendor/utils/SkeletonUtils.js';
import { stampLevelNodes } from './level-nodes.js';
import { nodeInMode } from './game-modes.js';
import { terrainEditor } from './retail-terrain.js';

const $ = id => document.getElementById(id);
const canvas = document.querySelector('canvas');
const status = message => { $('status').textContent = message; };
const option = (select, value, label) => select.add(new Option(label,value));
const json = async url => {
  const response = await fetch(url);
  if (!response.ok) throw Error('Unable to load ' + url);
  return response.json();
};
const params = new URLSearchParams(location.search);
const maps = new Map(), sources = new Map(), objects = new Map(), originals = new Map();
const history = [], pressed = new Set();
let selected, tool, doc, terrain, water, waterBase, report, map, dirty=false, skyKey, skyVersion=0;
let renderer, camera, orbit, outline;
const scene = new T.Scene(), layer = new T.Group(), ground = [];
scene.add(layer,new T.HemisphereLight(0xfff3dc,0x8b9289,1.7));
const sun = new T.DirectionalLight(0xfff2ce,2);
sun.position.set(1,2,0.7); scene.add(sun);
const loader = new GLTFLoader(), ray = new T.Raycaster();
const vec = () => new T.Vector3();
const degrees = T.MathUtils.radToDeg, radians = T.MathUtils.degToRad;
function clean(root) {
  root.traverse(o => {
    if (o.userData.collision || /collision/i.test(o.name) || o.userData.lod?.level > 0) o.visible=false;
  });
  return root;
}
function labelName(o) { return o.userData.name || o.name || 'Object'; }
function transform(o) {
  return {p:o.position.toArray(), rot:[o.rotation.x,o.rotation.y,o.rotation.z].map(degrees)};
}
function markDirty() { dirty=true; $('save').textContent='Save JSON •'; }
function checkpoint() {
  history.push(structuredClone({...doc, uploads:undefined}));
  if (history.length>40) history.shift();
  markDirty(); $('undo').disabled=false;
}
function list() {
  const sel=$('selection'), q=$('search').value.toLowerCase();
  sel.replaceChildren(); option(sel,'','Select an object…');
  for (const [id,r] of Object.entries(doc.items)) {
    if (r.name.toLowerCase().includes(q) || id===selected) option(sel,id,r.name);
  }
  sel.value=selected || '';
}
const geom = {
  spawn:new T.ConeGeometry(1.3,4,5).translate(0,2,0),
  flag:new T.BoxGeometry(3,2,.3).translate(1.5,4,0),
  pole:new T.CylinderGeometry(.15,.15,5).translate(0,2.5,0)
};
const teams=[0xe6d567,0xe36350,0x639ee4];
function marker(r) {
  const o=new T.Group(), mat=new T.MeshBasicMaterial({color:teams[r.rules.team] ?? teams[0]});
  o.add(new T.Mesh(geom[r.type],mat));
  if (r.type==='flag') o.add(new T.Mesh(geom.pole,mat));
  return o;
}
function showItem(id) {
  const r=doc.items[id];
  let o=objects.get(id);
  if (!o) {
    o=r.type==='asset' ? (originals.get(id) || clone(sources.get(r.source).root)) : marker(r);
    layer.add(o); objects.set(id,o); o.userData.editorId=id;
  }
  o.position.fromArray(r.p); o.rotation.set(...r.rot.map(radians));
  if (r.rules) o.children[0].material.color.setHex(teams[r.rules.team] ?? teams[0]);
  o.updateMatrixWorld(true);
}
function detach(id) {
  const o=objects.get(id);
  if (o) { o.removeFromParent(); if (o.children[0]?.geometry===geom.flag || o.children[0]?.geometry===geom.spawn) o.children[0].material.dispose(); }
  objects.delete(id);
}
function field(parent,title,value,choices,change) {
  const label=document.createElement('label'), input=document.createElement(choices?'select':'input');
  label.textContent=title;
  if (choices) for (const [k,v] of choices) option(input,k,v);
  else { input.type='number'; input.step='any'; }
  input.value=value;
  input.onchange=()=>{ if (!choices && (!input.value || !Number.isFinite(input.valueAsNumber))) {input.value=value;return;} change(input.value); };
  label.append(input); parent.append(label);
}
function select(id) {
  selected=id || null; list();
  $('inspector').hidden=!id;
  if (outline) {outline.removeFromParent();outline.geometry.dispose();outline.material.dispose();outline=null;}
  for (const key of ['coords','angles','fields']) $(key).replaceChildren();
  if (!id) return;
  const r=doc.items[id];
  outline=new T.BoxHelper(objects.get(id),0xffda69); scene.add(outline);
  for (const [key,parent,labels] of [['p','coords',['X','Y','Z']],['rot','angles',['Pitch X°','Yaw Y°','Roll Z°']]]) {
    labels.forEach((title,i)=>field($(parent),title,+r[key][i].toFixed(3),null,v=>{
      checkpoint();r[key][i]=Number(v);showItem(id);outline.update();
    }));
  }
  if (!r.rules) return;
  const edit=(key,title,choices,convert=Number)=>field($('fields'),title,r.rules[key],choices,v=>{
    checkpoint();r.rules[key]=convert(v);showItem(id);
  });
  edit('team','Team',[[0,'Neutral'],[1,'Axis'],[2,'Allies']]);
  if (r.type==='spawn') {
    edit('audience','Who can spawn',[['both','Players and bots'],['player','Players'],['bot','Bots']],String);
    edit('group','Spawn group');
  } else {
    edit('spawnGroupId','Linked spawn group');
    edit('radius','Capture radius (m)');edit('timeToGetControl','Capture time (s)');edit('timeToLoseControl','Neutralize time (s)');
    edit('unableToChangeTeam','Ownership',[[false,'Capturable'],[true,'Locked']],v=>v==='true');
  }
}
function arm(name) {
  tool=name;canvas.focus();
  status(name ? 'Click terrain · '+name+'   |   Esc to cancel' : 'Select an object or choose a placement tool');
}
function frame() {
  if (!selected) return;
  const b=new T.Box3().setFromObject(objects.get(selected)), c=b.getCenter(vec()), d=Math.max(8,b.getSize(vec()).length());
  orbit.target.copy(c);camera.position.copy(c).add(new T.Vector3(d*.7,d*.5,d*.7));orbit.update();
}
function applyAtmosphere() {
  const e=doc.env, preset=e.weather, fogColor=new T.Color().fromArray(report.fogColor || [.65,.7,.75]);
  scene.fog=preset==='Clear'?null:new T.Fog(preset==='Retail'?fogColor:preset==='Mist'?0xc2c9c4:0x8997a0,
    preset==='Retail'?report.fogStart||0:10,preset==='Retail'?report.fogEnd||1600:preset==='Mist'?260:850);
  sun.intensity=preset==='Overcast'?.6:2;
  water.visible=e.wet;water.position.y=waterBase + e.sea;
  if (skyKey!==e.sky) {
    skyKey=e.sky; const version=++skyVersion;
    (async()=>{
      const row=maps.get(e.sky), data=row===map?report:await json(row.report);
      const cube=data.skybox?.length===6 ? await new T.CubeTextureLoader().loadAsync(data.skybox.map(p=>row.dir+p)):null;
      if(version!==skyVersion){cube?.dispose();return;}
      scene.background?.dispose?.(); if(cube) cube.colorSpace=T.SRGBColorSpace;
      scene.background=cube||fogColor;
    })().catch(err=>{if(version===skyVersion){skyKey=null;status('Skybox could not load · '+err.message);}});
  }
  for (const k of ['sky','weather','sea','detail']) $(k).value=e[k];
  $('wet').checked=e.wet;
}
function refresh() {
  for (const id of [...objects.keys()]) detach(id);
  for (const id of Object.keys(doc.items)) showItem(id);
  applyAtmosphere(); terrain.apply(doc.strokes,doc.env.detail);select(null);arm(null);
}
async function prepareSource(key) {
  const src=sources.get(key);
  if (!src) throw Error('Unknown asset '+key);
  if (!src.root) src.root=clean((await loader.loadAsync(src.url)).scene);
  return src;
}
async function locked(action) {
  if (!$('busy').hidden) return;
  $('busy').textContent='Loading…';$('busy').hidden=false;
  try {await action();} catch(e){status(e.message);console.error(e);} finally {$('busy').hidden=true;}
}
function addAt(point) {
  const p=point.toArray(), id=crypto.randomUUID();
  if (tool==='Raise brush'||tool==='Lower brush') {
    const r=$('radius').valueAsNumber, amount=$('height').valueAsNumber;
    if (!(r>=1 && r<=500 && amount>=.1 && amount<=100)) return status('Enter a radius of 1–500 m and height of 0.1–100 m');
    checkpoint();doc.strokes.push({x:point.x,z:point.z,r,h:tool==='Raise brush'?amount:-amount});
    terrain.apply(doc.strokes,doc.env.detail);return;
  }
  if(tool==='Move selection' && !selected) return arm(null);
  checkpoint();
  if(tool==='Move selection'){doc.items[selected].p=p;showItem(selected);select(selected);}
  else {
    let r;
    if(tool==='Place spawn') r={name:'Spawn '+id.slice(0,6),type:'spawn',rules:{audience:'both',team:1,group:1}};
    else if(tool==='Place flag') r={name:'Flag '+id.slice(0,6),type:'flag',rules:{team:0,radius:10,timeToGetControl:10,timeToLoseControl:10,spawnGroupId:1,unableToChangeTeam:false}};
    else {const source=$('asset').value;r={type:'asset',source,name:sources.get(source).name};}
    doc.items[id]={...r,p,rot:[0,0,0]};showItem(id); select(id);
  }
  arm(null);
}
function cameraControls() {
  let start;
  canvas.addEventListener('pointerdown',e=>{canvas.focus();if(e.button===0) start=[e.clientX,e.clientY];});
  canvas.addEventListener('pointerup',e=>{
    if(!start || e.button!==0)return;
    const distance=Math.hypot(start[0]-e.clientX,start[1]-e.clientY);start=null;
    if(distance>4)return;
    const b=canvas.getBoundingClientRect();
    ray.setFromCamera(new T.Vector2((e.clientX-b.left)/b.width*2-1,1-(e.clientY-b.top)/b.height*2),camera);
    if(tool){const hit=ray.intersectObjects(ground,true)[0];if(hit)addAt(hit.point);return;}
    for(const hit of ray.intersectObjects([...objects.values(),...ground],true)){
      let o=hit.object, visible=true,id;
      while(o){visible=visible&&o.visible;if(o.userData.editorId)id=o.userData.editorId;o=o.parent;}
      if(visible){select(id);return;}
    }
    select(null);
  });
  canvas.onpointercancel=()=>{start=null;};
  canvas.onkeydown=e=>{if(['KeyW','KeyA','KeyS','KeyD','KeyQ','KeyE','ShiftLeft','ShiftRight'].includes(e.code)){pressed.add(e.code);e.preventDefault();}};
  window.addEventListener('keyup',e=>pressed.delete(e.code));canvas.onblur=()=>pressed.clear();
  window.addEventListener('keydown',e=>{if(e.key==='Escape')arm(null);});
  let last=performance.now();
  renderer.setAnimationLoop(now=>{
    const dt=Math.min(.08,(now-last)/1000);last=now;
    if(pressed.size){
      const forward=camera.getWorldDirection(vec()),right=vec().crossVectors(forward,camera.up).normalize();
      const axis=(a,b)=>Number(pressed.has(a))-Number(pressed.has(b));
      const v=forward.multiplyScalar(axis('KeyW','KeyS')).addScaledVector(right,axis('KeyD','KeyA'));
      v.y+=axis('KeyE','KeyQ');
      v.normalize().multiplyScalar(dt*(pressed.has('ShiftLeft')||pressed.has('ShiftRight')?260:40));
      camera.position.add(v);orbit.target.add(v);
    }
    orbit.update();renderer.render(scene,camera);
  });
}
function register(key,name,root,url) {
  if(sources.has(key)) return;
  sources.set(key,{name,root,url});option($('asset'),key,name);
}
// Only self-contained GLBs may be carried inside a project. Reject external
// resource references before the loader can issue requests on their behalf.
async function uploadedRoot(data) {
  if(typeof data!=='string' || !/^data:[^,]*;base64,[A-Za-z0-9+/=]+$/.test(data))throw Error('Invalid embedded GLB');
  const bytes=Uint8Array.from(atob(data.slice(data.indexOf(',')+1)),c=>c.charCodeAt(0));
  const v=new DataView(bytes.buffer);
  if(v.byteLength<20||v.getUint32(0,true)!==0x46546c67||v.getUint32(4,true)!==2||v.getUint32(8,true)!==v.byteLength||v.getUint32(16,true)!==0x4e4f534a)throw Error('Choose a glTF 2 binary (.glb)');
  const gltf=JSON.parse(new TextDecoder().decode(new Uint8Array(bytes.buffer,20,v.getUint32(12,true))));
  if([...(gltf.buffers||[]),...(gltf.images||[])].some(row=>row.uri && !row.uri.startsWith('data:'))) throw Error('Pack the textures and buffers into the GLB before importing');
  return clean((await loader.parseAsync(bytes.buffer,'')).scene);
}
function validate(d){
  if(d?.version!==1||d.map!==doc.map||d.mode!==doc.mode)throw Error('Choose the project’s map and mode first · '+String(d?.map)+' / '+String(d?.mode));
  const plain=o=>o && typeof o==='object' && !Array.isArray(o);
  const vector=v=>Array.isArray(v)&&v.length===3&&v.every(Number.isFinite);
  const e=d.env;
  if(!plain(e)||!maps.has(e.sky)||!['Clear','Retail','Mist','Overcast'].includes(e.weather)||!Number.isFinite(e.sea)||typeof e.wet!=='boolean'||![1,2,4].includes(e.detail)||!plain(d.items)||!plain(d.uploads)||!Array.isArray(d.strokes))throw Error('Invalid map project');
  for(const s of d.strokes)if(!s||![s.x,s.z,s.r,s.h].every(Number.isFinite)||s.r<=0)throw Error('Invalid terrain brush');
  for(const [id,r] of Object.entries(d.items)){
    if(!/^[\w:-]+$/.test(id)||id in Object.prototype||!r||typeof r.name!=='string'||!vector(r.p)||!vector(r.rot))throw Error('Invalid object transform');
    if(r.type==='asset'){
      if(typeof r.source!=='string'||(r.source.startsWith('upload:')?!Object.hasOwn(d.uploads,r.source):!sources.has(r.source)))throw Error('Unknown project asset');
      if(originals.has(id)&&r.source!==id)throw Error('Invalid retail object reference');
    } else if(!['spawn','flag'].includes(r.type)||!plain(r.rules)||![0,1,2].includes(r.rules.team)||originals.has(id))throw Error('Invalid spawn or flag');
  }
}
function wire(){
  $('map').onchange=()=>{const u=new URL(location.href);u.searchParams.set('map',$('map').value);u.searchParams.delete('mode');location.assign(u);$('map').value=doc.map;};
  $('mode').onchange=()=>{const u=new URL(location.href);u.searchParams.set('mode',$('mode').value);location.assign(u);$('mode').value=doc.mode;};
  $('selection').onchange=e=>select(e.target.value);$('search').oninput=list;$('focus').onclick=frame;
  $('place').onclick=()=>locked(async()=>{await prepareSource($('asset').value);arm('Place asset');});
  $('asset').onchange=()=>arm(null);
  for(const [id,name] of [['spawn','Place spawn'],['flag','Place flag'],['move','Move selection'],['raise','Raise brush'],['lower','Lower brush']])$(id).onclick=()=>arm(name);
  $('remove').onclick=()=>{if(!selected)return;checkpoint();delete doc.items[selected];detach(selected);select(null);arm(null);};
  for(const k of ['sky','weather','sea','wet','detail'])$(k).onchange=()=>{
    const val=k==='wet'?$(k).checked:k==='sea'?$(k).valueAsNumber:k==='detail'?Number($(k).value):$(k).value;
    if(typeof val==='number'&&!Number.isFinite(val))return;
    checkpoint();doc.env[k]=val;applyAtmosphere();if(k==='detail')terrain.apply(doc.strokes,val);
  };
  $('undo').disabled=true;
  $('undo').onclick=()=>{if(!history.length)return;doc={...history.pop(),uploads:doc.uploads};refresh();markDirty();$('undo').disabled=!history.length;};
  $('upload').onclick=()=>$('glbFile').click();
  $('glbFile').onchange=e=>locked(async()=>{
    const f=e.target.files[0];e.target.value='';if(!f)return;
    const data=await new Promise((ok,fail)=>{const reader=new FileReader();reader.onload=()=>ok(reader.result);reader.onerror=()=>fail(reader.error);reader.readAsDataURL(f);});
    const root=await uploadedRoot(data),key='upload:'+crypto.randomUUID();
    doc.uploads[key]={name:f.name,data};register(key,f.name,root);markDirty();$('asset').value=key;arm('Place asset');
  });
  $('save').onclick=()=>{
    const url=URL.createObjectURL(new Blob([JSON.stringify(doc)],{type:'application/json'})), a=document.createElement('a');
    a.href=url;a.download=map.name+'-'+doc.mode+'.map.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),10000);
    dirty=false;$('save').textContent='Save JSON';status('Exported '+a.download);
  };
  $('open').onclick=()=>$('jsonFile').click();
  $('jsonFile').onchange=e=>locked(async()=>{
    const f=e.target.files[0];e.target.value='';if(!f)return;
    const next=JSON.parse(await f.text());validate(next);
    const uploaded=new Map();
    for(const [key,val] of Object.entries(next.uploads)){
      if(!/^upload:[\w-]+$/.test(key)||typeof val?.name!=='string')throw Error('Invalid uploaded asset');
      uploaded.set(key,await uploadedRoot(val.data));
    }
    for(const r of Object.values(next.items))if(r.type==='asset'&&!uploaded.has(r.source))await prepareSource(r.source);
    if(dirty&&!confirm('Replace your unsaved edits with this project?'))return;
    for(const key of [...sources.keys()])if(key.startsWith('upload:')){sources.delete(key);Array.from($('asset').options).find(o=>o.value===key)?.remove();}
    for(const [key,root] of uploaded)register(key,next.uploads[key].name,root);
    doc=next;refresh();history.length=0;$('undo').disabled=true;dirty=false;$('save').textContent='Save JSON';status('Opened '+f.name);
  });
  window.addEventListener('beforeunload',e=>{if(dirty){e.preventDefault();e.returnValue='';}});
}
async function boot(){
  for(const [mod,base] of [['Retail','maps/'],['Road to Rome','maps/mods/xpack1/'],['Secret Weapons','maps/mods/xpack2/']]){
    for(const row of await json(base+'maps.json')){
      const key=base+row.glb, name=row.name.replaceAll('_',' ');
      maps.set(key,{...row,base,dir:key.slice(0,key.lastIndexOf('/')+1),report:base+row.report});
      option($('map'),key,mod+' · '+name);option($('sky'),key,name);
    }
  }
  const key=maps.has(params.get('map'))?params.get('map'):'maps/berlin/scene.glb';
  map=maps.get(key);$('map').value=key;
  renderer=new T.WebGLRenderer({canvas,antialias:true});renderer.setPixelRatio(Math.min(devicePixelRatio,1.5));
  camera=new T.PerspectiveCamera(58,1,.3,16000);orbit=new OrbitControls(camera,canvas);orbit.maxDistance=8000;
  new ResizeObserver(()=>{const w=canvas.clientWidth,h=canvas.clientHeight;if(!h||!w)return;renderer.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix();}).observe($('view'));
  const [gltf,metadata]=await Promise.all([loader.loadAsync(key),json(map.report)]);report=metadata;
  const modes=Object.keys(report.modes||{});if(!modes.length)modes.push(report.gameplayMode||'Conquest');
  const mode=modes.includes(params.get('mode'))?params.get('mode'):modes.includes(report.gameplayMode)?report.gameplayMode:modes[0];
  for(const m of modes)option($('mode'),m,m);$('mode').value=mode;
  doc={version:1,map:key,mode,items:{},uploads:{},strokes:[],env:{sky:key,weather:'Retail',wet:false,sea:report.waterLevel??0,detail:1}};
  stampLevelNodes(gltf);
  const templates=new Set();
  for(const o of [...gltf.scene.children]){
    if(!nodeInMode(o,mode))continue;
    const kind=o.userData.kind;
    if(kind==='terrain'){ground.push(o);scene.add(o);continue;}
    if(kind==='water'){water=o;scene.add(o);doc.env.wet=true;continue;}
    if(kind==='spawners'){for(const child of o.children)if(nodeInMode(child,mode))addRetail(child);continue;}
    if(kind||!o.userData.templateKind)continue;
    addRetail(o);
  }
  function addRetail(o){
    clean(o);
    const index=o.levelNode;
    if(index===undefined)return;
    const id='retail:'+index, name=labelName(o), template=o.userData.geometry||name.replace(/_\d+$/,'');
    originals.set(id,o);const root=clone(o);
    sources.set(id,{name,root});
    if(!templates.has(template)){templates.add(template);option($('asset'),id,'Map · '+template);}
    doc.items[id]={type:'asset',source:id,name,...transform(o)};
  }
  if(!water){
    water=new T.Mesh(new T.PlaneGeometry(report.worldSize,report.worldSize),new T.MeshStandardMaterial({color:0x4e899e,transparent:true,opacity:.65,side:T.DoubleSide}));
    water.rotation.x=-Math.PI/2;water.position.set(report.worldSize/2,0,-report.worldSize/2);scene.add(water);waterBase=0;
  }else waterBase=water.position.y-doc.env.sea;
  const rules=report.modes?.[mode]||report;
  for(const [type,rows] of [['flag',rules.controlPoints],['spawn',rules.soldierSpawns]]){
    (rows||[]).forEach((row,i)=>{
      const data={...row};delete data.position;delete data.rotation;
      if(type==='spawn'){data.audience='both';data.team??=0;}
      doc.items[type+':'+i]={type,name:row.displayName||row.name,p:[...row.position],rot:[row.rotation?.[1]||0,row.rotation?.[0]||0,row.rotation?.[2]||0],rules:data};
    });
  }
  const modelBase=map.base.replace('maps/','models/');
  for(const row of await json(modelBase+'models.json'))if(row.glb)register('model:'+row.glb,row.name,null,modelBase+row.glb);
  terrain=terrainEditor(ground);for(const id of Object.keys(doc.items))showItem(id);
  const anchor=rules.controlPoints?.[0]?.position||report.camera||[report.worldSize/2,0,-report.worldSize/2];
  orbit.target.fromArray(anchor);camera.position.copy(orbit.target).add(new T.Vector3(32,30,32));
  applyAtmosphere();select(null);wire();cameraControls();$('busy').hidden=true;arm(null);canvas.focus();
}
boot().catch(e=>{console.error(e);$('busy').textContent='Could not open this map · '+e.message;const a=document.createElement('a');a.href='retail-editor.html';a.textContent='Open Berlin';$('busy').append(a);});
