export function circlePlate(layers, margin, scale, keyring) {
  let x0 = Infinity, y0 = Infinity;
  let x1 = -Infinity, y1 = -Infinity;

  // Find the bounds of the visible artwork.
  for (const layer of layers) {
    for (const shape of layer.shapes) {
      x0 = Math.min(x0, shape.bb[0]);
      y0 = Math.min(y0, shape.bb[1]);
      x1 = Math.max(x1, shape.bb[2]);
      y1 = Math.max(y1, shape.bb[3]);
    }
  }

  if (!Number.isFinite(x0)) return [];

  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;

  // Find the radius required to enclose the actual artwork,
  // rather than the corners of its bounding rectangle.
  let radius = 0;

  for (const layer of layers) {
    for (const shape of layer.shapes) {
      for (const [x, y] of shape.outer) {
        radius = Math.max(radius, Math.hypot(x - cx, y - cy));
      }
    }
  }

  radius = Math.max(radius + margin, 1);

  // Compensate for polygon approximation.
  radius /= Math.cos(Math.PI / 192);

  const outer = [];
  const holes = [];

  function arc(x, y, r, start, end, segments) {
    for (let i = 0; i <= segments; i++) {
      const a = start + (end - start) * i / segments;
      outer.push([
        x + Math.cos(a) * r,
        y + Math.sin(a) * r
      ]);
    }
  }

  if (!keyring) {
    // Full circular backing plate.
    for (let i = 0; i < 192; i++) {
      const a = i / 192 * Math.PI * 2;
      outer.push([
        cx + Math.cos(a) * radius,
        cy + Math.sin(a) * radius
      ]);
    }
  } else {
    // Rounded integrated keyring tab.
    const holeRadius = 0.45 / scale;
    const tabRadius = holeRadius * 2.2;
    const halfWidth = Math.min(tabRadius, radius * 0.8);

    const joinAngle = Math.asin(halfWidth / radius);
    const joinY = cy - Math.cos(joinAngle) * radius;
    const tabY = cy - radius - tabRadius * 0.65;

    // Main circle, excluding the section occupied by the tab.
    arc(
      cx, cy, radius,
      -Math.PI / 2 + joinAngle,
      Math.PI * 1.5 - joinAngle,
      192
    );

    // Left transition into the tab.
    outer.push([cx - tabRadius, (joinY + tabY) / 2]);

    // Rounded top of the tab.
    arc(cx, tabY, tabRadius, Math.PI, Math.PI * 2, 48);

    // Right transition back into the main circle.
    outer.push([cx + tabRadius, (joinY + tabY) / 2]);

    // Keyring hole.
    holes.push(Array.from({ length: 64 }, (_, i) => {
      const a = i / 64 * Math.PI * 2;
      return [
        cx + Math.cos(a) * holeRadius,
        tabY + Math.sin(a) * holeRadius
      ];
    }));
  }

  return [{ outer, holes }];
}
