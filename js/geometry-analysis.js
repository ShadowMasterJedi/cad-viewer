import * as THREE from 'three';
import { countTriangles, formatMm } from './mesh-utils.js';

export const ALIGN_MODES = {
  hole: 'hole',
  pick: 'pick',
  center: 'center',
  base: 'base',
  corner: 'corner',
  none: 'none',
};

export function flattenModel(object) {
  const root = new THREE.Group();
  root.name = 'model-root';
  object.updateMatrixWorld(true);

  object.traverse((child) => {
    if (!child.isMesh?.geometry) return;

    const geometry = child.geometry.clone();
    child.updateWorldMatrix(true, false);
    geometry.applyMatrix4(child.matrixWorld);

    const materials = Array.isArray(child.material) ? child.material : [child.material];
    const mesh = new THREE.Mesh(geometry, materials.length === 1 ? materials[0] : materials);
    mesh.name = child.name;
    root.add(mesh);
  });

  return root.children.length > 0 ? root : object;
}

export function computeBoundingBox(object) {
  object.updateMatrixWorld(true);
  const box = new THREE.Box3();
  const point = new THREE.Vector3();

  object.traverse((child) => {
    if (!child.isMesh?.geometry?.attributes?.position) return;
    const pos = child.geometry.attributes.position;
    child.updateWorldMatrix(true, false);
    for (let i = 0; i < pos.count; i++) {
      point.fromBufferAttribute(pos, i);
      point.applyMatrix4(child.matrixWorld);
      box.expandByPoint(point);
    }
  });

  return box;
}

export function distanceOriginToSurface(object) {
  let minDist = Infinity;
  const point = new THREE.Vector3();
  const origin = new THREE.Vector3(0, 0, 0);

  object.traverse((child) => {
    if (!child.isMesh?.geometry?.attributes?.position) return;
    const pos = child.geometry.attributes.position;
    child.updateWorldMatrix(true, false);
    for (let i = 0; i < pos.count; i++) {
      point.fromBufferAttribute(pos, i);
      point.applyMatrix4(child.matrixWorld);
      minDist = Math.min(minDist, point.distanceTo(origin));
    }
  });

  return minDist === Infinity ? 0 : minDist;
}

export function distancePointToSurface(object, target) {
  let minDist = Infinity;
  const point = new THREE.Vector3();

  object.traverse((child) => {
    if (!child.isMesh?.geometry?.attributes?.position) return;
    const pos = child.geometry.attributes.position;
    child.updateWorldMatrix(true, false);
    for (let i = 0; i < pos.count; i++) {
      point.fromBufferAttribute(pos, i);
      point.applyMatrix4(child.matrixWorld);
      minDist = Math.min(minDist, point.distanceTo(target));
    }
  });

  return minDist === Infinity ? 0 : minDist;
}

export function snapshotModelState(object) {
  object.position.set(0, 0, 0);
  object.rotation.set(0, 0, 0);
  object.scale.set(1, 1, 1);
  object.updateMatrixWorld(true);
  const box = computeBoundingBox(object);

  return {
    geometries: snapshotGeometries(object),
    position: object.position.clone(),
    rotation: object.rotation.clone(),
    scale: object.scale.clone(),
    originalCenter: box.getCenter(new THREE.Vector3()),
    originalMin: box.min.clone(),
    originalMax: box.max.clone(),
    holeCenter: null,
  };
}

export function snapshotGeometries(object) {
  const snapshots = new Map();
  object.traverse((child) => {
    if (!child.isMesh?.geometry?.attributes?.position) return;
    snapshots.set(child.uuid, new Float32Array(child.geometry.attributes.position.array));
  });
  return snapshots;
}

export function restoreModelState(object, state) {
  if (!state) return;
  restoreGeometries(object, state.geometries);
  object.position.copy(state.position);
  object.rotation.copy(state.rotation);
  object.scale.copy(state.scale);
  object.updateMatrixWorld(true);
}

export function restoreGeometries(object, snapshots) {
  if (!snapshots) return;
  object.traverse((child) => {
    if (!child.isMesh?.geometry) return;
    const snap = snapshots.get(child.uuid);
    if (!snap) return;
    child.geometry.attributes.position.array.set(snap);
    child.geometry.attributes.position.needsUpdate = true;
    child.geometry.computeBoundingBox();
    child.geometry.computeBoundingSphere();
  });
  object.position.set(0, 0, 0);
  object.rotation.set(0, 0, 0);
  object.scale.set(1, 1, 1);
  object.updateMatrixWorld(true);
}

export function getAlignmentOffset(box, mode, customPoint = null) {
  if (mode === ALIGN_MODES.hole && customPoint) {
    return customPoint.clone();
  }
  const center = box.getCenter(new THREE.Vector3());
  switch (mode) {
    case ALIGN_MODES.corner:
      return box.min.clone();
    case ALIGN_MODES.base:
      return new THREE.Vector3(center.x, center.y, box.min.z);
    case ALIGN_MODES.center:
      return center.clone();
    default:
      return new THREE.Vector3(0, 0, 0);
  }
}

function translateGeometry(object, delta) {
  object.traverse((child) => {
    if (!child.isMesh?.geometry) return;
    child.geometry.translate(delta.x, delta.y, delta.z);
    child.geometry.computeBoundingBox();
    child.geometry.computeBoundingSphere();
  });
}

function translateModelWorld(object, worldDelta) {
  const vertex = new THREE.Vector3();
  const inv = new THREE.Matrix4();

  object.updateMatrixWorld(true);
  object.traverse((child) => {
    if (!child.isMesh?.geometry?.attributes?.position) return;
    child.updateWorldMatrix(true, false);
    inv.copy(child.matrixWorld).invert();
    const pos = child.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      vertex.fromBufferAttribute(pos, i);
      vertex.applyMatrix4(child.matrixWorld);
      vertex.add(worldDelta);
      vertex.applyMatrix4(inv);
      pos.setXYZ(i, vertex.x, vertex.y, vertex.z);
    }
    pos.needsUpdate = true;
    child.geometry.computeBoundingBox();
    child.geometry.computeBoundingSphere();
  });

  object.position.set(0, 0, 0);
  object.rotation.set(0, 0, 0);
  object.scale.set(1, 1, 1);
  object.updateMatrixWorld(true);
}

export function alignPointToOrigin(object, worldPoint) {
  const pickedWorld = worldPoint.clone();
  translateModelWorld(object, pickedWorld.clone().negate());

  const finalBox = computeBoundingBox(object);
  const pickResidual = distancePointToSurface(object, new THREE.Vector3(0, 0, 0));

  return {
    originalCenter: pickedWorld.clone(),
    offset: pickedWorld.clone(),
    mode: 'pick',
    newCenter: finalBox.getCenter(new THREE.Vector3()),
    pickResidual,
    position: object.position.clone(),
    surfaceDistance: distanceOriginToSurface(object),
  };
}

export function centerAtOrigin(object, mode = ALIGN_MODES.center, customPoint = null) {
  if (mode === ALIGN_MODES.none) {
    object.position.set(0, 0, 0);
    object.updateMatrixWorld(true);
    return null;
  }

  object.position.set(0, 0, 0);
  object.rotation.set(0, 0, 0);
  object.scale.set(1, 1, 1);
  object.updateMatrixWorld(true);

  const box = computeBoundingBox(object);
  if (box.isEmpty()) return null;

  const originalCenter = box.getCenter(new THREE.Vector3());
  const offset = getAlignmentOffset(box, mode, customPoint);

  translateGeometry(object, offset.clone().negate());
  object.updateMatrixWorld(true);

  let holeResidual = null;
  if (mode === ALIGN_MODES.hole && customPoint) {
    holeResidual = customPoint.clone().add(object.position).length();
  }

  const finalBox = computeBoundingBox(object);
  const newCenter = finalBox.getCenter(new THREE.Vector3());

  return {
    originalCenter: originalCenter.clone(),
    offset: offset.clone(),
    mode,
    newCenter: newCenter.clone(),
    holeResidual,
    position: object.position.clone(),
    surfaceDistance: distanceOriginToSurface(object),
  };
}

function classifyShape(size, meshCount, fileType) {
  if (meshCount > 1) {
    return fileType === 'STEP' ? 'STEP-samling' : 'Flere dele';
  }

  const dims = [size.x, size.y, size.z].sort((a, b) => a - b);
  const [small, mid, large] = dims;
  if (large < 1e-6) return 'Ukendt';

  const thinRatio = small / large;
  const midRatio = mid / large;

  if (thinRatio < 0.12) return 'Plade';
  if (midRatio < 0.2) return 'Stang';
  if (thinRatio > 0.7 && midRatio > 0.7) return 'Blok';
  return 'Fri form';
}

export function analyzeGeometry(object, fileType) {
  const box = computeBoundingBox(object);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());

  let meshCount = 0;
  let vertexCount = 0;

  object.traverse((child) => {
    if (!child.isMesh?.geometry) return;
    meshCount++;
    vertexCount += child.geometry.attributes?.position?.count ?? 0;
  });

  const geometryType = fileType === 'STEP'
    ? (meshCount > 1 ? 'STEP-samling (B-Rep)' : 'STEP-solid (B-Rep)')
    : 'STL-trekantmesh';

  return {
    geometryType,
    shape: classifyShape(size, meshCount, fileType),
    meshCount,
    triangles: countTriangles(object),
    vertices: vertexCount,
    size: { x: size.x, y: size.y, z: size.z },
    min: { x: box.min.x, y: box.min.y, z: box.min.z },
    max: { x: box.max.x, y: box.max.y, z: box.max.z },
    center: { x: center.x, y: center.y, z: center.z },
    surfaceDistance: distanceOriginToSurface(object),
    atOrigin: center.length() < 0.05,
  };
}

export function formatVec(v) {
  const x = v.x ?? 0;
  const y = v.y ?? 0;
  const z = v.z ?? 0;
  return `(${formatMm(x)}, ${formatMm(y)}, ${formatMm(z)})`;
}

export function alignmentLabel(mode) {
  switch (mode) {
    case 'pick': return 'Valgt punkt i origo';
    case ALIGN_MODES.hole: return 'Cirkulært hul i origo';
    case ALIGN_MODES.corner: return 'Min-hjørne i origo';
    case ALIGN_MODES.base: return 'Bund på Z=0, centreret XY';
    case ALIGN_MODES.center: return 'BBox-centrum i origo';
    default: return 'Original placering';
  }
}
