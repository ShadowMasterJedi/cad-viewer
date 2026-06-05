import * as THREE from 'three';
import { STLLoader } from 'three/addons/STLLoader.js';
import { formatMm } from './mesh-utils.js';

function isBinaryStl(buffer) {
  if (buffer.byteLength < 84) return false;
  const triCount = new DataView(buffer).getUint32(80, true);
  return 84 + triCount * 50 === buffer.byteLength;
}

function fitCircle2D(points) {
  if (points.length < 3) return null;

  let sumX = 0;
  let sumY = 0;
  let sumX2 = 0;
  let sumY2 = 0;
  let sumXY = 0;
  let sumRHSX = 0;
  let sumRHSY = 0;
  const n = points.length;

  for (const p of points) {
    const x = p.x;
    const y = p.y;
    const x2 = x * x;
    const y2 = y * y;
    sumX += x;
    sumY += y;
    sumX2 += x2;
    sumY2 += y2;
    sumXY += x * y;
    sumRHSX += x * (x2 + y2);
    sumRHSY += y * (x2 + y2);
  }

  const a = n * sumX2 - sumX * sumX;
  const b = n * sumXY - sumX * sumY;
  const c = n * sumY2 - sumY * sumY;
  const d = 0.5 * (n * sumRHSX - sumX * (sumX2 + sumY2));
  const e = 0.5 * (n * sumRHSY - sumY * (sumX2 + sumY2));
  const det = a * c - b * b;
  if (Math.abs(det) < 1e-9) return null;

  const cx = (d * c - b * e) / det;
  const cy = (a * e - b * d) / det;
  let rSum = 0;
  for (const p of points) {
    rSum += Math.hypot(p.x - cx, p.y - cy);
  }
  return { cx, cy, r: rSum / n };
}

function collectVerticesFromObject(object) {
  const vertices = [];
  object.updateMatrixWorld(true);
  const point = new THREE.Vector3();
  object.traverse((child) => {
    if (!child.isMesh?.geometry?.attributes?.position) return;
    const pos = child.geometry.attributes.position;
    child.updateWorldMatrix(true, false);
    for (let i = 0; i < pos.count; i++) {
      point.fromBufferAttribute(pos, i);
      point.applyMatrix4(child.matrixWorld);
      vertices.push(point.clone());
    }
  });
  return vertices;
}

function boxFromVertices(vertices) {
  const box = new THREE.Box3();
  for (const v of vertices) box.expandByPoint(v);
  return box;
}

function detectOnPlaneSlice(vertices, box, thinIdx, sliceThin, sliceBand) {
  const planeAxes = [0, 1, 2].filter((i) => i !== thinIdx);
  const size = box.getSize(new THREE.Vector3());
  const refU = (box.min.getComponent(planeAxes[0]) + box.max.getComponent(planeAxes[0])) / 2;
  const refV = (box.min.getComponent(planeAxes[1]) + box.max.getComponent(planeAxes[1])) / 2;

  const projected = [];
  for (const v of vertices) {
    const t = v.getComponent(thinIdx);
    if (Math.abs(t - sliceThin) > sliceBand) continue;
    const u = v.getComponent(planeAxes[0]);
    const vv = v.getComponent(planeAxes[1]);
    projected.push({
      u,
      v: vv,
      r: Math.hypot(u - refU, v - refV),
    });
  }

  if (projected.length < 24) {
    return { found: false, reason: `For få punkter (${projected.length})` };
  }

  const sorted = [...projected].sort((a, b) => a.r - b.r);
  let maxGap = 0;
  let gapAt = 1;
  const searchLimit = Math.floor(sorted.length * 0.5);
  for (let i = 1; i < searchLimit; i++) {
    const gap = sorted[i].r - sorted[i - 1].r;
    if (gap > maxGap) {
      maxGap = gap;
      gapAt = i;
    }
  }

  if (maxGap < 0.08) {
    return { found: false, reason: `Ingen hul-kant (gap ${maxGap.toFixed(2)} mm)` };
  }

  const holeR = (sorted[gapAt].r + sorted[gapAt - 1].r) / 2;
  const band = Math.max(holeR * 0.3, 0.15);
  const inner = projected.filter((p) => Math.abs(p.r - holeR) <= band);
  if (inner.length < 8) {
    return { found: false, reason: 'For få indre kantpunkter' };
  }

  const circle = fitCircle2D(inner.map((p) => ({ x: p.u, y: p.v })));
  if (!circle || circle.r < 0.1) {
    return { found: false, reason: 'Cirkel-fit fejlede' };
  }

  const tolerance = Math.max(circle.r * 0.25, 0.15);
  let inliers = 0;
  for (const p of projected) {
    if (Math.abs(Math.hypot(p.u - circle.cx, p.v - circle.cy) - circle.r) <= tolerance) {
      inliers++;
    }
  }
  const confidence = inliers / projected.length;
  if (confidence < 0.008) {
    return { found: false, reason: `Lav konfidens (${(confidence * 100).toFixed(1)}%)` };
  }

  const holeCenter = new THREE.Vector3();
  holeCenter.setComponent(planeAxes[0], circle.cx);
  holeCenter.setComponent(planeAxes[1], circle.cy);
  holeCenter.setComponent(thinIdx, sliceThin);

  const bboxCenter = box.getCenter(new THREE.Vector3());
  const offsetFromBbox = new THREE.Vector3().subVectors(holeCenter, bboxCenter);

  return {
    found: true,
    center: holeCenter,
    radius: circle.r,
    confidence,
    inliers,
    slicePoints: projected.length,
    plane: ['x', 'y', 'z'][thinIdx],
    offsetFromBbox: {
      x: offsetFromBbox.x,
      y: offsetFromBbox.y,
      z: offsetFromBbox.z,
      length: offsetFromBbox.length(),
    },
    gap: maxGap,
  };
}

function detectOnPlane(vertices, box, thinIdx) {
  const size = box.getSize(new THREE.Vector3());
  const thinSize = size.getComponent(thinIdx);
  const minThin = box.min.getComponent(thinIdx);
  const maxThin = box.max.getComponent(thinIdx);
  const midThin = (minThin + maxThin) / 2;
  const sliceBand = Math.max(thinSize * 0.55, 0.35);

  const slices = [midThin];
  if (thinSize > 0.8) {
    slices.push(minThin + thinSize * 0.25, maxThin - thinSize * 0.25);
  }

  let best = null;
  let lastReason = 'Ukendt';
  for (const sliceThin of slices) {
    const result = detectOnPlaneSlice(vertices, box, thinIdx, sliceThin, sliceBand);
    if (!result.found) {
      lastReason = result.reason;
      continue;
    }
    if (!best || result.confidence > best.confidence) {
      best = result;
    }
  }

  return best ?? { found: false, reason: lastReason };
}

export function detectCircularHoleFromVertices(vertices, box, { collectDiagnostics = false } = {}) {
  const size = box.getSize(new THREE.Vector3());
  const axes = [
    { idx: 0, size: size.x, name: 'x' },
    { idx: 1, size: size.y, name: 'y' },
    { idx: 2, size: size.z, name: 'z' },
  ].sort((a, b) => a.size - b.size);

  const diagnostics = [];
  let best = null;
  for (const axis of axes) {
    const result = detectOnPlane(vertices, box, axis.idx);
    if (collectDiagnostics) {
      diagnostics.push({
        akse: axis.name,
        tynd: axis.size <= axes[1].size,
        fundet: result.found,
        grund: result.found ? `Ø${(result.radius * 2).toFixed(1)} mm` : result.reason,
      });
    }
    if (!result.found) continue;
    if (!best || result.confidence > best.confidence) {
      best = result;
    }
  }

  const final = best ?? { found: false, reason: 'Intet hul fundet på nogen akse' };
  if (collectDiagnostics) final.diagnostics = diagnostics;
  return final;
}

export function detectCircularHoleFromObject(object) {
  const vertices = collectVerticesFromObject(object);
  if (vertices.length === 0) return { found: false, reason: 'Ingen vertices' };
  const box = boxFromVertices(vertices);
  return detectCircularHoleFromVertices(vertices, box);
}

export function preanalyzeStlBuffer(buffer, fileName) {
  const log = [];
  const add = (message, data) => {
    const line = data === undefined ? message : `${message} ${JSON.stringify(data, null, 0)}`;
    log.push(line);
    console.log(`[STL PreAnalysis] ${line}`);
  };

  add('=== STL pre-analyse (før import) ===');
  add('Fil', { name: fileName, bytes: buffer.byteLength, binary: isBinaryStl(buffer) });

  const geometry = new STLLoader().parse(buffer);
  const pos = geometry.attributes.position;
  const triangleCount = pos.count / 3;

  const box = new THREE.Box3();
  const vertices = [];
  for (let i = 0; i < pos.count; i++) {
    const v = new THREE.Vector3(pos.getX(i), pos.getY(i), pos.getZ(i));
    vertices.push(v);
    box.expandByPoint(v);
  }

  const center = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());

  add('Triangler', triangleCount);
  add('Vertices', pos.count);
  add('BBox min (mm)', { x: box.min.x, y: box.min.y, z: box.min.z });
  add('BBox max (mm)', { x: box.max.x, y: box.max.y, z: box.max.z });
  add('BBox centrum (mm)', { x: center.x, y: center.y, z: center.z });
  add('BBox mål (mm)', { x: size.x, y: size.y, z: size.z });

  const hole = detectCircularHoleFromVertices(vertices, box, { collectDiagnostics: true });

  if (hole.found) {
    add('Cirkulært hul FUNDET', {
      center: { x: hole.center.x, y: hole.center.y, z: hole.center.z },
      radius_mm: hole.radius,
      konfidens: `${(hole.confidence * 100).toFixed(1)}%`,
      plan: hole.plane,
      offset_fra_bbox_centrum_mm: hole.offsetFromBbox.length,
      bbox_vs_hul: hole.offsetFromBbox,
    });
  } else {
    add('Cirkulært hul', { fundet: false, grund: hole.reason });
    if (hole.diagnostics?.length) {
      add('Hul-detektion pr. akse', hole.diagnostics);
    }
    add('Tip', 'Intet hul fundet – brug "Klik punkt → origo" og vælg "Valgt punkt i origo" i dropdown');
  }

  add('Foreslåede offsets (trækkes fra alle vertices)', {
    min_hjoerne: { x: box.min.x, y: box.min.y, z: box.min.z },
    centrum: { x: center.x, y: center.y, z: center.z },
    bund_z0: { x: center.x, y: center.y, z: box.min.z },
    hul_centrum: hole.found ? { x: hole.center.x, y: hole.center.y, z: hole.center.z } : null,
  });
  add('=== Pre-analyse færdig ===');

  return { log, box, center, size, hole, geometry, triangleCount };
}
