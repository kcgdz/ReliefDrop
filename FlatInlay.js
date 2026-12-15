import * as THREE from 'three';
import './vendor/polygon-clipping.umd.min.js';
const pc = globalThis.polygonClipping;
const EPS = 1e-7;
const closed = r => [...r.map(p => [...p]), [...r[0]]];
const polygon = s => [closed(s.outer), ...(s.holes || []).map(closed)];
const union = polys => polys.length ? pc.union(...polys) : [];
const areaRing = r => r.reduce((a,p,i) => { const q=r[(i+1)%r.length]; return a+p[0]*q[1]-q[0]*p[1]; },0)/2;
export const area = mp => mp.reduce((sum,p) => sum+Math.abs(areaRing(p[0]))-p.slice(1).reduce((a,r)=>a+Math.abs(areaRing(r)),0),0);
export function validateSettings(s) {
  const values=[s.totalThickness,s.frontDepth,...(s.doubleSided?[s.rearDepth]:[])];
  if (!values.every(v=>Number.isFinite(v)&&v>0)) throw new Error('Thickness and inlay depths must be finite positive millimeters.');
  const core=s.totalThickness-s.frontDepth-(s.doubleSided?s.rearDepth:0);
  if (core<=0.0001) throw new Error('A positive solid core is required: total thickness must exceed the combined inlay depths.');
  if (!['normal','mirror'].includes(s.rearOrientation)) throw new Error('Invalid rear orientation.');
  if (s.inlayBevel!==0) throw new Error('Flat inlay currently requires zero bevel to keep every face flush.');
  if (!Number.isFinite(s.printSize)||s.printSize<=0) throw new Error('Export size must be positive.');
  return core;
}
// Exact runs of the shared segmented label map. Every neighboring color uses the
// same pixel boundaries; independent smoothing cannot introduce cracks/overlaps.
export function labelRegions(A) {
  if (A.inlayRegions) return A.inlayRegions;
  const result=new Map();
  for (const L of A.layers) {
    const runs=[];
    for(let y=0;y<A.h;y++) {
      let x=0;
      while(x<A.w) {
        if(A.labels[y*A.w+x]!==L.id) { x++; continue; }
        const start=x++;
        while(x<A.w&&A.labels[y*A.w+x]===L.id) x++;
        runs.push([[[start,y],[x,y],[x,y+1],[start,y+1],[start,y]]]);
      }
    }
    // Bound argument count and sweep size for high-resolution artwork.
    const batches=[];
    for(let i=0;i<runs.length;i+=256) batches.push(union(runs.slice(i,i+256)));
    result.set(L.id,union(batches));
  }
  // Diagonal-only pixel contacts extrude into four faces sharing one edge.
  // Resolve each ambiguous raster corner with a shared 0.04-pixel square.
  // The winner receives that square and every other region loses it, so the
  // partition remains exact. This removes unprintable point contacts without
  // deleting fine islands or opening cracks between colors.
  const patches=[],winners=new Map();
  for(let y=1;y<A.h;y++) for(let x=1;x<A.w;x++) {
    const nw=A.labels[(y-1)*A.w+x-1],ne=A.labels[(y-1)*A.w+x];
    const sw=A.labels[y*A.w+x-1],se=A.labels[y*A.w+x];
    let winner;
    if(nw===se&&nw!==ne&&nw!==sw) winner=ne;
    else if(ne===sw&&ne!==nw&&ne!==se) winner=nw;
    else continue;
    const d=0.02,patch=[[[x-d,y-d],[x+d,y-d],[x+d,y+d],[x-d,y+d],[x-d,y-d]]];
    patches.push(patch);
    if(!winners.has(winner)) winners.set(winner,[]);
    winners.get(winner).push(patch);
  }
  if(patches.length) {
    const cuts=union(patches);
    for(const [id,mp] of result) result.set(id,union([pc.difference(mp,cuts),...(winners.get(id)||[])]));
  }
  A.inlayRegions=result;
  return result;
}
function cleanRing(r) {
  const pts=r.slice(0,-1).map(p=>new THREE.Vector2(p[0],p[1]));
  let changed=true;
  while(changed&&pts.length>3) {
    changed=false;
    for(let i=0;i<pts.length;i++) {
      const a=pts[(i+pts.length-1)%pts.length],b=pts[i],c=pts[(i+1)%pts.length];
      if(Math.abs((b.x-a.x)*(c.y-b.y)-(b.y-a.y)*(c.x-b.x))<1e-10) {pts.splice(i,1);changed=true;break;}
    }
  }
  return pts;
}
export function geometryFromFaces(surfaces,walls) {
  const positions=[];
  function tri(a,b,c,za,zb,zc) {positions.push(a.x,a.y,za,b.x,b.y,zb,c.x,c.y,zc);}
  for(const {mp,z,up} of surfaces) for(const poly of mp) {
    const rings=poly.map(cleanRing),flat=rings.flat();
    const faces=THREE.ShapeUtils.triangulateShape(rings[0],rings.slice(1));
    for(const [i,j,k] of faces) {
      const a=flat[i],b=flat[j],c=flat[k];
      if(Math.abs((b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x))<1e-9) continue;
      if(((b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x)>0)===up) tri(a,b,c,z,z,z);
      else tri(a,c,b,z,z,z);
    }
  }
  for(const {mp,lo,hi,inward=false} of walls) for(const poly of mp) poly.forEach((ring,ri)=> {
    const pts=cleanRing(ring);
    // Outer walls CCW, holes CW; cavity walls reverse this convention.
    const cw=(ri>0)!==inward;
    if(THREE.ShapeUtils.isClockWise(pts)!==cw) pts.reverse();
    for(let i=0;i<pts.length;i++) {const a=pts[i],b=pts[(i+1)%pts.length];tri(a,b,b,lo,lo,hi);tri(a,b,a,lo,hi,hi);}
  });
  // Earcut can bridge holes with a long collinear edge passing through other
  // boundary vertices. Split those T junctions before export, without moving
  // vertices or changing the surface. Match walls and floors to the same nodes.
  const planes=new Map();
  for(let i=0;i<positions.length;i+=3) {
    const [x,y,z]=positions.slice(i,i+3),key=z.toFixed(8);
    if(!planes.has(key)) planes.set(key,new Map());
    planes.get(key).set(x.toFixed(8)+','+y.toFixed(8),[x,y,z]);
  }
  const sorted=new Map([...planes].map(([z,m])=>[z,[...m.values()].sort((a,b)=>a[0]-b[0])]));
  const conformed=[];
  for(let i=0;i<positions.length;i+=9) {
    const vs=[positions.slice(i,i+3),positions.slice(i+3,i+6),positions.slice(i+6,i+9)],boundary=[];
    let split=false;
    for(let j=0;j<3;j++) {
      const a=vs[j],b=vs[(j+1)%3];boundary.push(a);
      if(Math.abs(a[2]-b[2])>1e-9) continue;
      const dx=b[0]-a[0],dy=b[1]-a[1],len=dx*dx+dy*dy;
      const candidates=sorted.get(a[2].toFixed(8));
      const minX=Math.min(a[0],b[0])-1e-6,maxX=Math.max(a[0],b[0])+1e-6;
      let lo=0,hi=candidates.length;
      while(lo<hi) {const m=(lo+hi)>>1;if(candidates[m][0]<minX)lo=m+1;else hi=m;}
      const cuts=[];
      for(let k=lo;k<candidates.length&&candidates[k][0]<=maxX;k++) {
        const p=candidates[k],t=((p[0]-a[0])*dx+(p[1]-a[1])*dy)/len;
        if(t>1e-9&&t<1-1e-9&&Math.abs((p[0]-a[0])*dy-(p[1]-a[1])*dx)<1e-6*Math.sqrt(len)) cuts.push([t,p]);
      }
      cuts.sort((a,b)=>a[0]-b[0]);for(const [,p] of cuts)boundary.push(p);
      if(cuts.length)split=true;
    }
    if(!split) conformed.push(...positions.slice(i,i+9));
    else {
      const c=[0,1,2].map(k=>(vs[0][k]+vs[1][k]+vs[2][k])/3);
      for(let j=0;j<boundary.length;j++)conformed.push(...c,...boundary[j],...boundary[(j+1)%boundary.length]);
    }
  }
  const valid=[];
  for(let i=0;i<conformed.length;i+=9) {
    const a=new THREE.Vector3(...conformed.slice(i,i+3).map(Math.fround));
    const b=new THREE.Vector3(...conformed.slice(i+3,i+6).map(Math.fround));
    const c=new THREE.Vector3(...conformed.slice(i+6,i+9).map(Math.fround));
    if(b.sub(a).cross(c.sub(a)).lengthSq()>1e-20) valid.push(...conformed.slice(i,i+9));
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(valid,3));
  g.computeVertexNormals();g.computeBoundingBox();
  return g;
}
export function validateMesh(g) {
  const p=g.getAttribute('position'),edges=new Map();let volume=0;
  const key=v=>[v.x,v.y,v.z].map(n=>Math.round(n*1e6)).join(',');
  const v=i=>new THREE.Vector3().fromBufferAttribute(p,i);
  for(let i=0;i<p.count;i+=3) {
    const a=v(i),b=v(i+1),c=v(i+2);
    if(b.clone().sub(a).cross(c.clone().sub(a)).lengthSq()<1e-20) throw new Error('Degenerate inlay triangle: '+JSON.stringify([a.toArray(),b.toArray(),c.toArray()]));
    volume+=a.dot(b.clone().cross(c))/6;
    const ks=[key(a),key(b),key(c)];
    for(let j=0;j<3;j++) {const a=ks[j],b=ks[(j+1)%3],id=a<b?a+'|'+b:b+'|'+a;const e=edges.get(id)||[0,0];e[0]++;e[1]+=a<b?1:-1;edges.set(id,e);}
  }
  if([...edges.values()].some(e=>e[0]!==2||e[1]!==0)) throw new Error('Artwork produces a non-manifold or unclosed mesh. Change resolution or enable edge cleanup.');
  if(!(volume>0)) throw new Error('Inlay mesh has invalid orientation or volume.');
  return volume;
}
export function createFlatInlay(A,plateShapes,s) {
  validateSettings(s);
  if(!plateShapes.length) throw new Error('Flat inlay requires a backing plate.');
  const raw=union(plateShapes.map(polygon));
  if(raw.length!==1) throw new Error('Flat inlay needs one connected backing plate. Increase silhouette margin or use Rectangle/Circle.');
  const all=raw.flatMap(p=>p[0]);
  const xs=all.map(p=>p[0]),ys=all.map(p=>p[1]);
  const x0=Math.min(...xs),x1=Math.max(...xs),y0=Math.min(...ys),y1=Math.max(...ys);
  const centerX=(x0+x1)/2,centerY=(y0+y1)/2;
  const pixelMM=s.printSize/Math.max(x1-x0,y1-y0);
  const convert=mp=>mp.map(poly=>poly.map(r=>r.map(([x,y])=>[(x-centerX)*pixelMM,-(y-centerY)*pixelMM])));
  const plate=convert(raw),regions=labelRegions(A),parts=[];
  const fronts=[],rears=[];
  for(const L of A.layers.filter(l=>l.visible)) {
    const front=convert(regions.get(L.id)||[]);
    if(!front.length) continue;
    const outside=pc.difference(front,plate);
    if(area(outside)>EPS) throw new Error('Artwork extends outside the backing plate. Increase margin or choose a rectangle/circle.');
    // Turning the object around Y reverses X in the rear view. Normal reverses
    // model X to cancel that viewing reversal; Mirror retains model X alignment.
    const rear=s.doubleSided?front.map(p=>p.map(r=>r.map(([x,y])=>[s.rearOrientation==='normal'?-x:x,y]))):[];
    if(rear.length&&area(pc.difference(rear,plate))>EPS) throw new Error('Rear artwork does not fit this asymmetric backing plate in Normal orientation. Increase margin, change plate shape, or use Mirror.');
    fronts.push(front); if(rear.length) rears.push(rear);
    for(const [mp,lo,hi,face] of [[front,s.totalThickness-s.frontDepth,s.totalThickness,'Front'],...(rear.length?[[rear,0,s.rearDepth,'Rear']]:[])]) {
      const geometry=geometryFromFaces([{mp,z:lo,up:false},{mp,z:hi,up:true}],[{mp,lo,hi}]);
      validateMesh(geometry);
      parts.push({geometry,color:L.color,id:L.id,name:`${face} color ${L.id+1}`});
    }
  }
  if(!fronts.length) throw new Error('No visible artwork.');
  const frontCut=union(fronts),rearCut=union(rears),T=s.totalThickness;
  const surfaces=[{mp:pc.difference(plate,frontCut),z:T,up:true},{mp:rearCut.length?pc.difference(plate,rearCut):plate,z:0,up:false},{mp:frontCut,z:T-s.frontDepth,up:true}];
  if(rearCut.length) surfaces.push({mp:rearCut,z:s.rearDepth,up:false});
  const walls=[{mp:plate,lo:0,hi:T},{mp:frontCut,lo:T-s.frontDepth,hi:T,inward:true}];
  if(rearCut.length) walls.push({mp:rearCut,lo:0,hi:s.rearDepth,inward:true});
  const geometry=geometryFromFaces(surfaces,walls);
  validateMesh(geometry);
  parts.push({geometry,color:s.plateColor,id:'plate',name:'Recessed backing and solid core'});
  return {parts,pixelMM,plateArea:area(plate)};
}
