import * as THREE from 'three';
import { keyholeGeometry } from '../KeyholeMount.js';

function validate(geometry) {
  const p = geometry.getAttribute('position');
  const edges = new Map();

  let degenerate = 0;
  let volume = 0;

  const vertex = i =>
    new THREE.Vector3().fromBufferAttribute(p, i);

  const key = v =>
    [v.x, v.y, v.z]
      .map(n => Math.round(n * 1e6))
      .join(',');

  function edge(a, b) {
    const ka = key(a);
    const kb = key(b);
    const forward = ka < kb;
    const id = forward ? `${ka}|${kb}` : `${kb}|${ka}`;

    const e = edges.get(id) || { count: 0, winding: 0 };
    e.count++;
    e.winding += forward ? 1 : -1;
    edges.set(id, e);
  }

  for (let i = 0; i < p.count; i += 3) {
    const a = vertex(i);
    const b = vertex(i + 1);
    const c = vertex(i + 2);

    const cross = b.clone().sub(a)
      .cross(c.clone().sub(a));

    if (cross.lengthSq() < 1e-16)
      degenerate++;

    volume += a.dot(b.clone().cross(c)) / 6;

    edge(a, b);
    edge(b, c);
    edge(c, a);
  }

  let open = 0;
  let nonManifold = 0;
  let badWinding = 0;

  for (const e of edges.values()) {
    if (e.count === 1) open++;
    if (e.count > 2) nonManifold++;
    if (e.count === 2 && e.winding !== 0)
      badWinding++;
  }

  return {
    triangles: p.count / 3,
    open,
    nonManifold,
    degenerate,
    badWinding,
    volume: Number(volume.toFixed(6)),
    pass: open === 0 &&
          nonManifold === 0 &&
          degenerate === 0 &&
          badWinding === 0 &&
          volume > 0
  };
}

let failures = 0;

for (const type of ['rectangle', 'circle']) {
  for (const size of [50, 100, 200]) {
    const mmPerUnit = size / 10;
    const depth = 7 / mmPerUnit;
    const points = [];

    if (type === 'rectangle') {
      points.push(
        new THREE.Vector2(-5, -4),
        new THREE.Vector2(5, -4),
        new THREE.Vector2(5, 4),
        new THREE.Vector2(-5, 4)
      );
    } else {
      for (let i = 0; i < 192; i++) {
        const a = i * Math.PI * 2 / 192;
        points.push(new THREE.Vector2(
          5 * Math.cos(a),
          5 * Math.sin(a)
        ));
      }
    }

    try {
      const shape = new THREE.Shape(points);
      const geometry = keyholeGeometry(
        shape, depth, mmPerUnit
      );

      const result = validate(geometry);

      console.log(`${type} ${size} mm:`, result);

      if (!result.pass) failures++;

      geometry.dispose();
    } catch (err) {
      console.error(`${type} ${size} mm:`, err.message);
      failures++;
    }
  }
}

console.log(`\nFailures: ${failures}`);
process.exitCode = failures ? 1 : 0;
