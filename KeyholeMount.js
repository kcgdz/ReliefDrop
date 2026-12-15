import * as THREE from 'three';

export const MIN_KEYHOLE_DEPTH_MM = 7;

export function keyholeGeometry(shape, depth, mmPerUnit) {
  const u = 1 / mmPerUnit;

  if (depth * mmPerUnit < MIN_KEYHOLE_DEPTH_MM - 0.00001)
    throw new Error('Keyhole requires at least 7 mm base thickness');

  const outer = shape.extractPoints(64).shape;

  // Remove duplicate closing vertex, if present.
  if (outer[0].distanceTo(outer[outer.length - 1]) < 1e-9)
    outer.pop();

  const bounds = new THREE.Box2().setFromPoints(outer);
  const cx = (bounds.min.x + bounds.max.x) / 2;
  const cy = bounds.max.y - 18 * u;
  const travel = 10 * u;

  function profile(entryRadius, slotRadius) {
    const pts = [];
    const angle = Math.acos(slotRadius / entryRadius);

    // Rounded upper end of the slot.
    for (let i = 0; i <= 32; i++) {
      const a = Math.PI * i / 32;
      pts.push(new THREE.Vector2(
        cx + slotRadius * Math.cos(a),
        cy + travel + slotRadius * Math.sin(a)
      ));
    }

    // Lower screw-head entry.
    for (let i = 0; i <= 64; i++) {
      const a = Math.PI - angle +
        (Math.PI + 2 * angle) * i / 64;

      pts.push(new THREE.Vector2(
        cx + entryRadius * Math.cos(a),
        cy + entryRadius * Math.sin(a)
      ));
    }

    return pts;
  }

  const opening = profile(4.5 * u, 2.25 * u);
  const cavity = profile(5 * u, 4.95 * u);

  function inside(p, polygon) {
    let result = false;

    for (let i = 0, j = polygon.length - 1;
         i < polygon.length; j = i++) {
      const a = polygon[i], b = polygon[j];

      if ((a.y > p.y) !== (b.y > p.y) &&
          p.x < (b.x - a.x) * (p.y - a.y) /
          (b.y - a.y) + a.x)
        result = !result;
    }

    return result;
  }

  // Maintain at least 2 mm of surrounding material.
  for (const p of cavity) {
    for (let i = 0; i < 32; i++) {
      const a = i * Math.PI / 16;
      const test = new THREE.Vector2(
        p.x + 2 * u * Math.cos(a),
        p.y + 2 * u * Math.sin(a)
      );

      if (!inside(test, outer))
        throw new Error('Backing plate is too small for keyhole');
    }
  }

  const zBack = -depth;
  const zLip = zBack + 2 * u;
  const zRoof = zLip + 3 * u;
  const positions = [];

  function triangle(a, b, c, za, zb, zc) {
    positions.push(
      a.x, a.y, za,
      b.x, b.y, zb,
      c.x, c.y, zc
    );
  }

  function cap(contour, holes, z, upward) {
    const vertices = contour.concat(...holes);
    const faces = THREE.ShapeUtils.triangulateShape(
      contour, holes
    );

    for (const [i, j, k] of faces) {
      const a = vertices[i];
      const b = vertices[j];
      const c = vertices[k];

      const cross =
        (b.x - a.x) * (c.y - a.y) -
        (b.y - a.y) * (c.x - a.x);

      if ((cross > 0) === upward)
        triangle(a, b, c, z, z, z);
      else
        triangle(a, c, b, z, z, z);
    }
  }

  function wall(points, bottom, top, inward) {
    const pts = points.slice();

    if (THREE.ShapeUtils.isClockWise(pts) !== inward)
      pts.reverse();

    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];

      triangle(a, b, b, bottom, bottom, top);
      triangle(a, b, a, bottom, top, top);
    }
  }

  // Exterior of the backing plate.
  wall(outer, zBack, 0, false);
  cap(outer, [], 0, true);

  // Rear face and narrow opening.
  cap(outer, [opening], zBack, false);
  wall(opening, zBack, zLip, true);

  // Retaining lip inside the recessed cavity.
  cap(cavity, [opening], zLip, true);

  // Internal cavity walls and ceiling.
  wall(cavity, zLip, zRoof, true);
  cap(cavity, [], zRoof, false);

  const geometry = new THREE.BufferGeometry();

  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(positions, 3)
  );

  geometry.computeVertexNormals();
  geometry.computeBoundingBox();

  return geometry;
}
