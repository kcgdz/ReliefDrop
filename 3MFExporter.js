
import * as THREE from 'three';
import { zipSync, strToU8 } from 'three/addons/libs/fflate.module.js';

const XML_HEADER = '<?xml version="1.0" encoding="UTF-8"?>';

function escapeXML(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}


// Ensure adjacent triangles have consistent winding.
function orientTriangles(faces) {
  const edges = new Map();
  const adjacency = faces.map(() => []);

  for (let i = 0; i < faces.length; i++) {
    const face = faces[i];

    for (let j = 0; j < 3; j++) {
      const a = face[j];
      const b = face[(j + 1) % 3];
      const key = `${Math.min(a,b)},${Math.max(a,b)}`;

      if (!edges.has(key)) edges.set(key, []);

      edges.get(key).push({
        face: i,
        direction: a < b
      });
    }
  }

  for (const entries of edges.values()) {
    if (entries.length !== 2) continue;

    const [a, b] = entries;
    const flip = a.direction === b.direction;

    adjacency[a.face].push([b.face, flip]);
    adjacency[b.face].push([a.face, flip]);
  }

  const orientation = new Array(faces.length).fill(null);

  for (let start = 0; start < faces.length; start++) {
    if (orientation[start] !== null) continue;

    orientation[start] = false;
    const queue = [start];

    for (let i = 0; i < queue.length; i++) {
      const current = queue[i];

      for (const [neighbor, flip] of adjacency[current]) {
        const required = orientation[current] !== flip;

        if (orientation[neighbor] === null) {
          orientation[neighbor] = required;
          queue.push(neighbor);
        } else if (orientation[neighbor] !== required) {
          throw new Error('Conflicting mesh orientation');
        }
      }
    }

    // Preserve the orientation of the majority of faces.
    const flipped = queue.filter(i => orientation[i]).length;

    if (flipped > queue.length / 2) {
      for (const i of queue) {
        orientation[i] = !orientation[i];
      }
    }
  }

  let corrected = 0;

  for (let i = 0; i < faces.length; i++) {
    if (orientation[i]) {
      [faces[i][1], faces[i][2]] =
        [faces[i][2], faces[i][1]];
      corrected++;
    }
  }

  return corrected;
}

export class ThreeMFExporter {

  parse(root) {

    root.updateMatrixWorld(true);

    const materials = [];
    const materialMap = new Map();
    const objects = [];
    const components = [];

    let nextId = 2;

    function getMaterialIndex(color) {
      if (!materialMap.has(color)) {
        materialMap.set(color, materials.length);
        materials.push(color);
      }

      return materialMap.get(color);
    }

    root.traverseVisible(mesh => {

      if (!mesh.isMesh) return;

      const geometry = mesh.geometry;
      const position = geometry.getAttribute('position');
      const index = geometry.getIndex();

      if (!position || position.count < 3) return;

      const material = Array.isArray(mesh.material)
        ? mesh.material[0]
        : mesh.material;

      const color = material?.color
        ? '#' + material.color.getHexString().toUpperCase()
        : '#FFFFFF';

      const materialIndex = getMaterialIndex(color);

      const vertices = [];
      const triangles = [];
      const vertexMap = new Map();
      const remap = new Map();

      const point = new THREE.Vector3();

      // Convert local coordinates to millimeters in world space.
      function getVertex(sourceIndex) {

        if (remap.has(sourceIndex)) {
          return remap.get(sourceIndex);
        }

        point.fromBufferAttribute(position, sourceIndex);
        point.applyMatrix4(mesh.matrixWorld);

        if (![point.x, point.y, point.z].every(Number.isFinite)) {
          throw new Error('Invalid vertex coordinates');
        }

        // Merge coincident vertices at 0.000001 mm precision.
        const x = Number(point.x.toFixed(6));
        const y = Number(point.y.toFixed(6));
        const z = Number(point.z.toFixed(6));

        const key = `${x},${y},${z}`;

        if (!vertexMap.has(key)) {
          vertexMap.set(key, vertices.length);

          vertices.push(
            `<vertex x="${x}" y="${y}" z="${z}"/>`
          );
        }

        const vertexIndex = vertexMap.get(key);

        remap.set(sourceIndex, vertexIndex);

        return vertexIndex;
      }

      const count = index ? index.count : position.count;
      const reverseWinding = mesh.matrixWorld.determinant() < 0;

      // Support indexed and non-indexed BufferGeometry.
      for (let i = 0; i + 2 < count; i += 3) {

        const a = getVertex(index ? index.getX(i) : i);
        let b = getVertex(index ? index.getX(i + 1) : i + 1);
        let c = getVertex(index ? index.getX(i + 2) : i + 2);

        // Discard collapsed triangles.
        if (a === b || b === c || a === c) continue;

        if (reverseWinding) {
          [b, c] = [c, b];
        }

        triangles.push([a, b, c]);
      }

      if (!triangles.length) return;

      const corrected = orientTriangles(triangles);

      if (corrected) {
        console.info(
          '3MF winding correction:',
          mesh.name,
          corrected,
          'triangles reversed'
        );
      }

      const triangleXML = triangles.map(([a, b, c]) =>
        `<triangle v1="${a}" v2="${b}" v3="${c}"/>`
      );

      const objectId = nextId++;

      const name = escapeXML(
        mesh.name || `Part ${objectId - 1} ${color}`
      );

      objects.push(`
        <object id="${objectId}"
                type="model"
                name="${name}"
                pid="1"
                pindex="${materialIndex}">
          <mesh>
            <vertices>
              ${vertices.join('\n')}
            </vertices>
            <triangles>
              ${triangleXML.join('\n')}
            </triangles>
          </mesh>
        </object>
      `);

      components.push(
        `<component objectid="${objectId}"/>`
      );
    });

    if (!objects.length) {
      throw new Error('No exportable meshes found');
    }

    // One base-material resource containing all detected colors.
    const materialXML = materials.map((color, i) =>
      `<base name="Color ${i + 1} ${color}"
             displaycolor="${color}FF"/>`
    ).join('\n');

    // Assemble all parts into one printable object.
    const assemblyId = nextId++;

    const modelXML = `${XML_HEADER}
<model unit="millimeter"
       xml:lang="en-US"
       xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">

  <metadata name="Application">ReliefDrop</metadata>

  <resources>

    <basematerials id="1">
      ${materialXML}
    </basematerials>

    ${objects.join('\n')}

    <object id="${assemblyId}" type="model" name="ReliefDrop">
      <components>
        ${components.join('\n')}
      </components>
    </object>

  </resources>

  <build>
    <item objectid="${assemblyId}"/>
  </build>

</model>`;

    const contentTypes = `${XML_HEADER}
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels"
           ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="model"
           ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>
</Types>`;

    const relationships = `${XML_HEADER}
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship
    Target="/3D/3dmodel.model"
    Id="rel0"
    Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>
</Relationships>`;

    // Package the XML documents into a standard 3MF archive.
    return zipSync({
      '[Content_Types].xml': strToU8(contentTypes),
      '_rels/.rels': strToU8(relationships),
      '3D/3dmodel.model': strToU8(modelXML)
    }, { level: 6 });
  }
}
