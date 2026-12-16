import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import * as THREE from './vendor/three.module.js';
import { muzzlePointOf, projectMuzzlePoint } from './viewmodel-muzzle.js';
import { EffectLibrary, EffectPlayer } from './effects.js';
import { createViewmodelSway } from './viewmodel-sway.js';
import { GunFire } from './gunfire.js';
import { GFX, installGfx } from './gfx-lab.js';
import { createLevelShading } from './level-shading.js';

// Minimal browser surface, so the real tuner handles keys and saved rows.
const keys = new Map();
const stored = new Map([['adsTune.v1', JSON.stringify({
  DP: { notch: 0.00025, eye: 0.49, flash: [0, -0.005, 0.56], sparks: [0, 0, 1.495] },
  Mp40: { eye: 0.42, flash: [0.01, 0, 0] },
})]]);
globalThis.location = { search: '?adstune=1&mute=1' };
globalThis.localStorage = {getItem: k => stored.get(k), setItem: (k,v) => stored.set(k,v)};
globalThis.window = { addEventListener: (name, fn) => keys.set(name, fn) };
// GunFire prewarms the smoke texture during construction.
globalThis.document = {
  createElement: () => ({
    style: {}, textContent: '',
    getContext: () => ({
      createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
      putImageData() {},
    }),
  }),
  body: { append() {} },
};
const { ADS, applyMuzzleTune, tunerViewCamera } = await import('./ads.js');
const press = code => keys.get('keydown')({ code, preventDefault() {}, stopImmediatePropagation() {} });
const near = new THREE.Scene(), root = new THREE.Group(), rig = new THREE.Group(), weapon = new THREE.Group();
near.add(root); root.add(rig); rig.add(weapon);
// The DP's actual e_MuzzSG44 and em_1P_MuzzSG44 authored placement/spec.
const bundle = new THREE.Group(); bundle.name = 'e_MuzzSG44'; bundle.position.set(0,0.03,-0.7); weapon.add(bundle);
const emitter = new THREE.Object3D(); emitter.name = 'em_1P_MuzzSG44';
emitter.userData.effect = { kind:'mesh', offsetInDof:0.6, size:0.35, view:'first' }; bundle.add(emitter);
const hw = { name:'DP', rig, weaponNode:weapon, group: {emitters:[{node:emitter,basePos:emitter.position.clone(),baseQuat:emitter.quaternion.clone()}]} };
const point = () => muzzlePointOf(hw,new THREE.Vector3());
const close = (a,b,msg) => assert.ok(a.distanceTo(b)<1e-9, `${msg}: ${a.toArray()} != ${b.toArray()}`);
applyMuzzleTune(hw);
close(point(),new THREE.Vector3(0,0.025,-0.74),'DP effective flash origin');
// The TT33 spells out FirstPerson. Spectator rigs have no firing group.
emitter.name = 'em_FirstPerson_MuzzHgunS';
close(muzzlePointOf({ rig }, new THREE.Vector3()), point(), 'spectator flash origin');
emitter.name = 'em_1P_MuzzSG44';
assert.equal(ADS.tune.DP.sparks,undefined);
assert.equal(ADS.tune.DP.eye,0.49); assert.equal(ADS.tune.Mp40.eye,0.42);
// Repeated application and fallback animation cannot add the offset twice.
for(let i=0;i<10;i++) applyMuzzleTune(hw);
emitter.position.z=-0.6; emitter.scale.setScalar(0.35);
close(point(),new THREE.Vector3(0,0.025,-0.74),'fallback drift ignored');

// Play the actual effect law; its first particle must start at the marker.
const libRoot = new THREE.Group(), libBundle = new THREE.Group(); libRoot.add(libBundle);
libBundle.userData.effectBundle={name:'e_MuzzSG44'};
const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.1,0.1,0.2),new THREE.MeshBasicMaterial()); libBundle.add(mesh);
mesh.material.userData = { additive: true, alphaTest: 0.3 };
const n = v => ['n',v,0,0];
mesh.userData.effectEmitter={template:'em_1P_MuzzSG44',timeToLive:n(0.1),intensity:n(10),relativePosition:{dof:n(0.6)},view:'first',addChild:true,
 particle:{kind:'mesh',template:'fx_1p_MuzzSG44',timeToLive:n(0.07),size:n(0.35),sizeModifier:[1,1,1],gravityModifier:n(0)}};
const world = new THREE.Scene(), camera = new THREE.PerspectiveCamera(70,16/9,0.1,2000);
world.add(camera); world.updateMatrixWorld(true);
const player = new EffectPlayer({scene:world,camera,library:new EffectLibrary(libRoot)});
player.play('e_MuzzSG44',{attach:{object:bundle},view:'first',silent:true}); player.advance(0);
assert.equal(player.particles.length,1);
close(new THREE.Vector3(...player.particles[0].position),point(),'live flash particle shares origin');
// Unlit mesh flashes must bypass the global sunlight/shadow fog hook just
// as additive sprites do. Preserve alpha clipping, blending and fog itself.
GFX.on = true; installGfx();
assert.ok(THREE.ShaderChunk.fog_fragment.includes('!defined( BF_GFX_EMIT )'));
const flashMaterial = player.particles[0].mesh.material;
assert.equal(flashMaterial.defines?.BF_GFX_EMIT,1,'live muzzle must bypass sun shadows');
assert.equal(flashMaterial.alphaTest,0.3);
assert.equal(flashMaterial.blending,THREE.AdditiveBlending);
assert.equal(flashMaterial.depthWrite,false);
assert.equal(flashMaterial.fog,true,'retain distance fog');
assert.equal(mesh.material.defines?.BF_GFX_EMIT,undefined,'do not mutate shared template');
player.advance(1);
player.play('e_MuzzSG44',{attach:{object:bundle},view:'first',silent:true}); player.advance(0);
assert.equal(player.particles[0].mesh.material,flashMaterial,'pool keeps exemption');

// The no-library path collects the baked flash; ordinary particles retain
// normal lighting. This is the actual fallback material preparation path.
const fallbackGun = new THREE.Group();fallbackGun.name='DP';
fallbackGun.userData.fireArms={roundOfFire:10,velocity:1000,muzzles:1};
const barrel = new THREE.Object3D();barrel.userData.muzzle={index:0};fallbackGun.add(barrel);
const fallbackFlash = new THREE.Mesh(new THREE.PlaneGeometry(1,1),mesh.material);
fallbackFlash.name='em_1P_MuzzSG44';fallbackFlash.userData.effect={kind:'mesh',view:'first',timeToLive:0.07,size:0.35};
const casing = new THREE.Mesh(new THREE.BoxGeometry(0.01,0.01,0.05),new THREE.MeshBasicMaterial());
casing.name='Em_shell';casing.userData.effect={kind:'mesh',timeToLive:1};
fallbackGun.add(fallbackFlash,casing);near.add(fallbackGun);
const guns = new GunFire({scene:world,camera,viewportHeight:()=>720});
const [fallbackGroup] = guns.collect(fallbackGun,{replace:true});
assert.ok(fallbackGroup);
assert.equal(fallbackFlash.material.defines?.BF_GFX_EMIT,1,'fallback muzzle must bypass sun shadows');
assert.equal(casing.material.defines?.BF_GFX_EMIT,undefined,'ordinary particles still receive shadows');
// Lit additive effects pass through level shading first (shockwaves, third-
// person flashes). The shared define must not be redeclared in their GLSL.
const litRoot = new THREE.Group(), litBundle = new THREE.Group();
litRoot.add(litBundle);litBundle.userData.effectBundle={name:'e_LitFlash'};
const litMesh = mesh.clone();litMesh.material=new THREE.MeshStandardMaterial();
litMesh.material.userData={additive:true};litBundle.add(litMesh);
const shading=createLevelShading({extras:{},levelEnvCube:null});
const litPlayer=new EffectPlayer({scene:world,camera,library:new EffectLibrary(litRoot),onMesh:m=>shading.bindDynamicShading(m)});
litPlayer.play('e_LitFlash',{position:[0,0,-1],view:'first',silent:true});litPlayer.advance(0);
const litMaterial=litPlayer.particles[0].mesh.material;
assert.equal(litMaterial.defines.BF_GFX_EMIT,1);
const shader={uniforms:{},vertexShader:THREE.ShaderLib.basic.vertexShader,fragmentShader:THREE.ShaderLib.basic.fragmentShader};
litMaterial.onBeforeCompile(shader);
assert.ok(shader.fragmentShader.includes('#define BF_GFX_SELF'));
assert.ok(!/#define\s+BF_GFX_EMIT\b/.test(shader.fragmentShader),'no conflicting inline emitter define');



// Both targets move flash, keep sights, and show the same marker between shots.
press('KeyT'); applyMuzzleTune(hw);
let marker = weapon.children.find(x=>x.name==='muzzle_tuner_origin');
assert.ok(marker && marker.visible); bundle.visible=false;
close(marker.getWorldPosition(new THREE.Vector3()),point(),'flash marker');
press('ArrowRight'); applyMuzzleTune(hw);
assert.equal(ADS.tune.DP.flash[0],0.005);
press('KeyT'); press('ArrowUp'); applyMuzzleTune(hw);
assert.equal(ADS.tune.DP.flash[1],0);
close(marker.getWorldPosition(new THREE.Vector3()),point(),'sparks marker');
assert.equal(ADS.tune.DP.eye,0.49); assert.equal(ADS.tune.DP.notch,0.00025);
assert.equal(JSON.parse(stored.get('adsTune.v1')).DP.sparks,undefined);
assert.equal(JSON.parse(stored.get('adsTune.v1')).Mp40.eye,0.42);
// Side/top views centre on the true effect origin, not the offset bundle.
const tunerCamera = new THREE.PerspectiveCamera(35,16/9,0.1,2000);
for (let i=0;i<2;i++) {
 press('KeyV'); assert.equal(tunerViewCamera(hw,tunerCamera,camera),true);
 const ndc=point().project(tunerCamera); assert.ok(Math.abs(ndc.x)<1 && Math.abs(ndc.y)<1);
}
press('KeyV');
press('KeyT'); applyMuzzleTune(hw); assert.equal(marker.parent,null);

// Unequal FOVs, zoom transitions, parented cameras, pitched rigs, sway and
// aspect ratios: compare projected x/y, not merely two helper outputs.
const parent = new THREE.Group();world.add(parent);parent.add(camera);
parent.position.set(15,7,-30);parent.rotation.set(0.1,0.8,-0.03);
const nearCamera = new THREE.PerspectiveCamera(); nearCamera.matrixAutoUpdate=false;
let cases=0;
for(const [wf,vf] of [[70,27],[55,23],[40,19],[70,70]]) for(const aspect of [16/9,4/3,9/16]) {
 camera.fov=wf;camera.aspect=aspect;camera.position.set(0,1.6,2);camera.rotation.set(-0.15,0.1,0.02);
 camera.updateProjectionMatrix();camera.updateWorldMatrix(true,false);
 root.matrixAutoUpdate=false;root.matrix.copy(camera.matrixWorld);root.updateMatrixWorld(true);
 rig.position.set(0.14,-0.12,-0.4);rig.rotation.set(-0.03,-0.02,0.05);
 nearCamera.fov=vf;nearCamera.aspect=aspect;nearCamera.updateProjectionMatrix();
 nearCamera.matrixWorld.copy(camera.matrixWorld).multiply(new THREE.Matrix4().makeRotationY(0.025));
 nearCamera.matrixWorldInverse.copy(nearCamera.matrixWorld).invert();
 const actual=new THREE.Vector3();assert.ok(projectMuzzlePoint(hw,nearCamera,camera,actual));
 const flashNdc=point().project(nearCamera), sparkNdc=actual.clone().project(camera);
 assert.ok(Math.hypot(flashNdc.x-sparkNdc.x,flashNdc.y-sparkNdc.y)<1e-9);
 assert.ok(Math.abs(actual.applyMatrix4(camera.matrixWorldInverse).z+0.9)<1e-9);
 cases++;
}
// A valid point behind the eye is rejected, never replaced by a fixed point.
rig.position.z=10;assert.equal(projectMuzzlePoint(hw,nearCamera,camera,new THREE.Vector3()),false);

// The original map function fails the same screen-space invariant, even with
// no separate spark offset. Kept as recorded regression evidence, not a gate.
if(process.env.OLD_MAP) {
 const source=fs.readFileSync(process.env.OLD_MAP,'utf8');
 const body=source.slice(source.indexOf('function handMuzzle() {'),source.indexOf("if (params.has('shots')) window.__handMuzzle"));
 rig.position.set(0.14,-0.12,-0.4);emitter.position.set(0,0,0);root.updateMatrixWorld(true);
 const ctx={THREE,camera,soldierKit:{handWeapon:hw,vmCamera:nearCamera,vmRoot:root},muzzleTuneOf:()=>({sparks:null})};
 for(const name of ['_muzzleAt','_muzzleDir','_camRight','_camUp','_vmPoint','_camAt'])ctx[name]=new THREE.Vector3();
 ctx._vmInv=new THREE.Matrix4();ctx._camQ=new THREE.Quaternion();vm.createContext(ctx);vm.runInContext(body,ctx);
 const old=new THREE.Vector3(...ctx.handMuzzle()[0]).project(camera);const flash=point().project(nearCamera);
 console.log(`Original screen-space error: ${Math.hypot(old.x-flash.x,old.y-flash.y).toFixed(6)} NDC`);
}

// Shot-time reads reuse the current sway offset without advancing its clock.
let now=0;const oldPerformance=globalThis.performance;globalThis.performance={now:()=>now};
const sway=createViewmodelSway(), c=new THREE.Matrix4(), drawn=new THREE.Matrix4(), sampled=new THREE.Matrix4();
sway.apply(c,drawn);now=16;c.makeRotationY(0.1);sway.apply(c,drawn);
sway.pose(c,sampled);assert.deepEqual(sampled.elements,drawn.elements);
now=1000;sway.pose(c,sampled);assert.deepEqual(sampled.elements,drawn.elements);
const turned=new THREE.Matrix4().makeRotationY(0.5);sway.pose(turned,sampled);
const off=new THREE.Matrix4().copy(c).invert().multiply(drawn);
assert.ok(sampled.elements.every((x,i)=>Math.abs(x-new THREE.Matrix4().multiplyMatrices(turned,off).elements[i])<1e-10));
sway.reset();sway.pose(turned,sampled);assert.deepEqual(sampled.elements,turned.elements);
now+=16;sway.apply(turned,drawn);sway.pose(turned,sampled);
assert.ok(sampled.elements.every((x,i)=>Math.abs(x-drawn.elements[i])<1e-10));
globalThis.performance=oldPerformance;
console.log(`Passed: shared DP particle/marker, legacy offsets, both tuner modes, ${cases} projections, sway sampling, sun-shadow exemption (live/fallback).`);
