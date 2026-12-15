# Multicolor printing and mounting

## Assembled 3MF export

The 3MF exporter creates one build item with a component for each visible mesh. Base materials are shared by color, including matching front/rear inlays. World-space transforms are baked into millimeter coordinates, coincident vertices are welded, reflected winding is corrected, and inconsistent adjacent triangle winding is repaired. Existing STL, GLB, OBJ and PNG exports remain available. STL does not retain color assignments.

The model is intended to import as one multipart multicolor object. Assign filaments in the slicer; the entire assembly can be flipped for a build-plate finish. Slicer-specific behavior and physical print strength still need verification.

## Circular plates and keyrings

Circle outlines enclose the actual artwork, rather than its bounding rectangle, with the selected margin. The keyring option adds a rounded integrated tab with a through-hole. Rectangle and silhouette options remain available. Existing scene-unit geometry controls, including margins and raised-mode thicknesses, scale with export size.

## Recessed wall mount

In Raised Logo mode, choose a rectangular or circular backing and enable Recessed wall mount. The rear contains a screw-head entry, a narrow retaining opening and a recessed cavity. A minimum 7 mm backing thickness and sufficient surrounding material are required. Invalid combinations block export. This option is mutually exclusive with the keyring and unavailable in Flat Inlay mode.

## Flat multicolor inlay

Choose Logo — Flat Inlay. The default backing is a rectangle. Total thickness defaults to 3 mm and front depth to 1 mm. Double-sided printing is off by default. Enabling it reveals rear depth (1 mm) and orientation (Normal).

- Normal reflects only the rear artwork in model X. Turning the object around its vertical Y axis shows readable artwork on both faces.
- Mirror retains identical front/rear XY positions, so artwork appears reversed when viewed from the rear.
- The front is unchanged by rear orientation. The backing and attachment features are not mirrored.
- Front and rear preview buttons inspect both faces.

Single-sided core thickness is total minus front depth. Double-sided core is total minus front depth minus rear depth. Thicknesses are explicit millimeters and do not scale with overall export size. A positive core is required (with a 0.0001 mm numerical safety floor). Nonfinite or nonpositive dimensions, intersecting depth intervals and out-of-bound artwork are rejected. Asymmetric rear placement is reported rather than clipped. Disconnected silhouette backings require a larger margin or another shape.

Colors occupy actual backing recesses. Coplanar face surfaces, recess walls/floors and the structural core form closed meshes; the implementation does not overlap color solids with an uncut solid plate. Shared segmented pixel boundaries preserve the color partition. A 0.04-pixel shared patch resolves ambiguous diagonal-only pixel contacts that would otherwise extrude into non-manifold edges. Hole bridges and collinear triangulation junctions are conformed before mesh validation.

Inlay bevel is currently fixed at zero. Resolution and edge cleanup control inlay detail; independent contour smoothing, simplification, minimum-area filtering and individual raised-layer heights do not change inlay regions. Low-resolution artwork can have visible pixel stair steps. Shape margins must contain the unsmoothed partition. High-resolution double-sided exports can occupy the browser main thread for several seconds.

## Validation

Run npm ci and npm test with Node.js 22+ and Python 3. The pinned development dependency matches the browser's existing Three.js 0.160.0 CDN modules; no build is required to host the app.

Synthetic fixtures cover adjacent colors, asymmetric lettering, an enclosed ring, a disconnected one-pixel detail, single-sided and both rear orientations, independent depths, invalid core settings, changed export size and asymmetric containment rejection. Generated 3MF archives are parsed independently in Python to verify millimeter units, one build item, part counts, closed consistently oriented edges and positive volumes. Volume partition checks compare the complete model against backing area times total thickness. Existing rectangular/circular keyhole tests cover 50, 100 and 200 mm export sizes.

Generated files are ignored under tests/output. No third-party logos or deployment-specific details are included in the public fixtures.
