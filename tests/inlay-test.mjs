import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';
import * as THREE from 'three';
import {ThreeMFExporter} from '../3MFExporter.js';
import {STLExporter} from 'three/addons/exporters/STLExporter.js';
import {unzipSync,strFromU8} from 'three/addons/libs/fflate.module.js';
globalThis.polygonClipping=createRequire(import.meta.url)('../vendor/polygon-clipping.umd.min.js');
const {createFlatInlay,validateSettings,validateMesh}=await import('../FlatInlay.js');
const w=32,h=20,labels=new Int16Array(w*h).fill(-1);
// Asymmetric F-shaped lettering, enclosed ring and disconnected fine detail.
for(let y=3;y<17;y++) for(let x=3;x<7;x++) labels[y*w+x]=0;
for(let y=3;y<6;y++) for(let x=7;x<13;x++) labels[y*w+x]=0;
for(let y=9;y<11;y++) for(let x=7;x<11;x++) labels[y*w+x]=1;
for(let y=4;y<15;y++) for(let x=17;x<28;x++) if(x<19||x>25||y<6||y>12) labels[y*w+x]=2;
labels[17*w+28]=1;
// Adjacent color strips must have no gap and share the partition exactly.
for(let y=14;y<17;y++)for(let x=7;x<14;x++)labels[y*w+x]=x<10?0:1;
const A={w,h,labels,layers:[0,1,2].map(id=>({id,visible:true,color:['#FF0000','#0000FF','#FFFF00'][id]}))};
const plate=[{outer:[[-2,-2],[34,-2],[34,22],[-2,22]],holes:[]}];
const settings={totalThickness:3,frontDepth:1,rearDepth:1,doubleSided:false,rearOrientation:'normal',inlayBevel:0,printSize:72,plateColor:'#FFFFFF'};
fs.mkdirSync('tests/output',{recursive:true});
let firstFront;
for(const mode of ['single','normal','mirror']) {
 const s={...settings,doubleSided:mode!=='single',rearOrientation:mode==='mirror'?'mirror':'normal'};
 const r=createFlatInlay(A,plate,s),root=new THREE.Group();
 let volume=0;
 for(const part of r.parts) {volume+=validateMesh(part.geometry);const m=new THREE.Mesh(part.geometry,new THREE.MeshBasicMaterial({color:part.color}));m.name=part.name;root.add(m);}
 assert.ok(Math.abs(volume-r.plateArea*3)<0.001,`volume partition ${mode}: ${volume}`);
 const box=new THREE.Box3().setFromObject(root);assert.equal(box.max.z,3);assert.equal(box.min.z,0);assert.equal(box.max.x-box.min.x,72);
 const front=Array.from(r.parts[0].geometry.attributes.position.array);
 if(firstFront) assert.deepEqual(front,firstFront,'front must remain unchanged');else firstFront=front;
 if(s.doubleSided) {
  const f=r.parts.find(p=>p.name==='Front color 1').geometry.boundingBox;
  const b=r.parts.find(p=>p.name==='Rear color 1').geometry.boundingBox;
  assert.ok(Math.abs((mode==='normal'?-f.max.x:f.min.x)-b.min.x)<1e-5);
  assert.equal(b.min.z,0);assert.equal(b.max.z,1);assert.equal(f.min.z,2);assert.equal(f.max.z,3);
 }
 const bytes=new ThreeMFExporter().parse(root),zip=unzipSync(bytes),xml=strFromU8(zip['3D/3dmodel.model']);
 assert.match(xml,/unit="millimeter"/);assert.equal((xml.match(/<item /g)||[]).length,1);assert.equal((xml.match(/<component /g)||[]).length,r.parts.length);assert.equal((xml.match(/<base /g)||[]).length,4);
 let exportVolume=0;
 for(const block of xml.matchAll(/<mesh>([\s\S]*?)<\/mesh>/g)) {
   const vs=[...block[1].matchAll(/<vertex x="([^"]+)" y="([^"]+)" z="([^"]+)"\/>/g)].map(m=>m.slice(1).map(Number));
   const fs=[...block[1].matchAll(/<triangle v1="(\d+)" v2="(\d+)" v3="(\d+)"\/>/g)].map(m=>m.slice(1).map(Number));
   const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(fs.flatMap(f=>f.flatMap(i=>vs[i])),3));
   exportVolume+=validateMesh(g);
 }
 assert.ok(Math.abs(exportVolume-r.plateArea*3)<0.01,'exported XML must preserve closed volumes');
 fs.writeFileSync(`tests/output/${mode}.3mf`,bytes);
 const stl=new STLExporter().parse(root,{binary:true});fs.writeFileSync(`tests/output/${mode}.stl`,Buffer.from(stl.buffer));
 console.log('PASS',mode,r.parts.length,'parts',volume.toFixed(3),'mm3');
}
for(const patch of [{totalThickness:0},{frontDepth:-1},{rearDepth:NaN,doubleSided:true},{totalThickness:2,doubleSided:true},{inlayBevel:0.1}]) assert.throws(()=>validateSettings({...settings,...patch}));
assert.equal(validateSettings({...settings,doubleSided:true}),1);
assert.equal(validateSettings({...settings,doubleSided:false,rearDepth:999}),2);
const asymmetric=[{outer:[[0,0],[32,0],[32,20],[5,20],[5,17],[0,17]],holes:[]}];
assert.throws(()=>createFlatInlay(A,asymmetric,{...settings,doubleSided:true}),/outside|fit/);
console.log('PASS invalid dimensions, core calculation and asymmetric containment');

for(const patch of [{frontDepth:0.6},{frontDepth:1.4,rearDepth:0.4,doubleSided:true},{totalThickness:4.2,printSize:50,doubleSided:true,rearOrientation:'normal'}]) {
 const s={...settings,...patch};const r=createFlatInlay(A,plate,s);
 const volume=r.parts.reduce((a,p)=>a+validateMesh(p.geometry),0);
 assert.ok(Math.abs(volume-r.plateArea*s.totalThickness)<0.01);
}
console.log('PASS independent depths, changed total thickness and export size');
