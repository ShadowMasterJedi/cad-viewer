import * as THREE from 'three';

export function buildMeshFromOcct(geometryMesh) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(geometryMesh.attributes.position.array, 3)
  );
  if (geometryMesh.attributes.normal) {
    geometry.setAttribute(
      'normal',
      new THREE.Float32BufferAttribute(geometryMesh.attributes.normal.array, 3)
    );
  }
  geometry.name = geometryMesh.name;

  const index = Uint32Array.from(geometryMesh.index.array);
  geometry.setIndex(new THREE.BufferAttribute(index, 1));
  geometry.computeBoundingBox();

  const color = geometryMesh.color
    ? new THREE.Color(geometryMesh.color[0], geometryMesh.color[1], geometryMesh.color[2])
    : new THREE.Color(0x7a8fa8);

  const material = new THREE.MeshPhongMaterial({
    color,
    specular: 0x111111,
    shininess: 30,
    side: THREE.DoubleSide,
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = geometryMesh.name;
  return mesh;
}

export async function buildGroupFromStepResult(result, onProgress) {
  const group = new THREE.Group();
  const total = result.meshes.length;

  for (let i = 0; i < total; i++) {
    const mesh = buildMeshFromOcct(result.meshes[i]);
    group.add(mesh);
    onProgress?.(i + 1, total);
    if (i < total - 1) await yieldToBrowser();
  }

  return group;
}

export function buildMeshFromStlGeometry(geometry) {
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  const material = new THREE.MeshPhongMaterial({
    color: 0x7a8fa8,
    specular: 0x111111,
    shininess: 30,
    side: THREE.DoubleSide,
  });
  return new THREE.Mesh(geometry, material);
}

export function countTriangles(object) {
  let count = 0;
  object.traverse((child) => {
    if (!child.isMesh?.geometry) return;
    if (child.geometry.index) {
      count += child.geometry.index.count / 3;
    } else if (child.geometry.attributes?.position) {
      count += child.geometry.attributes.position.count / 3;
    }
  });
  return Math.round(count);
}

export function formatMm(value) {
  if (value >= 1000) return `${(value / 1000).toFixed(3)} m (${value.toFixed(2)} mm)`;
  if (value >= 1) return `${value.toFixed(3)} mm`;
  return `${value.toFixed(4)} mm`;
}

export function yieldToBrowser() {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}
