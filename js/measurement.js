import * as THREE from 'three';
import { formatMm } from './mesh-utils.js';

const MEASURE_COLOR = 0xff6b4a;

export class MeasurementTool {
  constructor(scene, camera, domElement, onUpdate) {
    this.scene = scene;
    this.camera = camera;
    this.domElement = domElement;
    this.onUpdate = onUpdate;
    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this.active = false;
    this.points = [];
    this.targetMeshes = [];
    this.group = new THREE.Group();
    this.group.name = 'measurements';
    this.scene.add(this.group);
    this._onClick = this._onClick.bind(this);
    this._onMove = this._onMove.bind(this);
    this.hoverMarker = this._createMarker(0.5, 0xffffff, 0.6);
    this.hoverMarker.visible = false;
    this.group.add(this.hoverMarker);
    this.bboxHelper = null;
  }

  setTargetMeshes(meshes) {
    this.targetMeshes = meshes;
  }

  enable() {
    this.active = true;
    this.points = [];
    this._clearVisuals();
    this.domElement.addEventListener('click', this._onClick);
    this.domElement.addEventListener('mousemove', this._onMove);
    this.onUpdate({ mode: 'measure', hint: 'Klik første punkt på modellen' });
  }

  disable() {
    this.active = false;
    this.domElement.removeEventListener('click', this._onClick);
    this.domElement.removeEventListener('mousemove', this._onMove);
    this.hoverMarker.visible = false;
    this.onUpdate({ mode: 'idle', hint: null });
  }

  clear() {
    this.points = [];
    this._clearVisuals();
    this.hideBoundingBox();
    this.onUpdate({ cleared: true });
  }

  showBoundingBox(object) {
    this.hideBoundingBox();
    const box = new THREE.Box3().setFromObject(object);
    if (box.isEmpty()) return null;

    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());

    this.bboxHelper = new THREE.Box3Helper(box, MEASURE_COLOR);
    this.group.add(this.bboxHelper);

    const labels = this._createBboxLabels(box, size);
    labels.position.copy(center);
    this.group.add(labels);

    return {
      x: size.x,
      y: size.y,
      z: size.z,
      min: box.min.clone(),
      max: box.max.clone(),
    };
  }

  hideBoundingBox() {
    if (this.bboxHelper) {
      this.group.remove(this.bboxHelper);
      this.bboxHelper.dispose?.();
      this.bboxHelper = null;
    }
    const old = this.group.getObjectByName('bbox-labels');
    if (old) this.group.remove(old);
  }

  _createBboxLabels(box, size) {
    const group = new THREE.Group();
    group.name = 'bbox-labels';

    const makeLabel = (text, position) => {
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      canvas.width = 256;
      canvas.height = 64;
      ctx.fillStyle = 'rgba(15,17,23,0.85)';
      ctx.fillRect(0, 0, 256, 64);
      ctx.fillStyle = '#ff6b4a';
      ctx.font = 'bold 28px system-ui';
      ctx.textAlign = 'center';
      ctx.fillText(text, 128, 42);

      const texture = new THREE.CanvasTexture(canvas);
      const sprite = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: texture, depthTest: false })
      );
      sprite.position.copy(position);
      const scale = Math.max(size.length() * 0.08, 5);
      sprite.scale.set(scale * 2, scale * 0.5, 1);
      group.add(sprite);
    };

    const mid = new THREE.Vector3();
    mid.set((box.min.x + box.max.x) / 2, box.max.y, box.min.z);
    makeLabel(`X: ${formatMm(size.x)}`, mid);

    mid.set(box.max.x, (box.min.y + box.max.y) / 2, box.min.z);
    makeLabel(`Y: ${formatMm(size.y)}`, mid);

    mid.set(box.min.x, box.min.y, (box.min.z + box.max.z) / 2);
    makeLabel(`Z: ${formatMm(size.z)}`, mid);

    return group;
  }

  _createMarker(size, color, opacity = 1) {
    const geo = new THREE.SphereGeometry(size, 16, 16);
    const mat = new THREE.MeshBasicMaterial({ color, transparent: opacity < 1, opacity });
    return new THREE.Mesh(geo, mat);
  }

  _pickPoint(event) {
    const rect = this.domElement.getBoundingClientRect();
    this.pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointer, this.camera);

    const hits = this.raycaster.intersectObjects(this.targetMeshes, false);
    return hits.length > 0 ? hits[0].point.clone() : null;
  }

  _onMove(event) {
    if (!this.active) return;
    const point = this._pickPoint(event);
    if (point) {
      const scale = this._markerScale();
      this.hoverMarker.scale.setScalar(scale);
      this.hoverMarker.position.copy(point);
      this.hoverMarker.visible = true;
    } else {
      this.hoverMarker.visible = false;
    }
  }

  _onClick(event) {
    if (!this.active) return;
    const point = this._pickPoint(event);
    if (!point) return;

    const scale = this._markerScale();
    const marker = this._createMarker(0.5, MEASURE_COLOR);
    marker.scale.setScalar(scale);
    marker.position.copy(point);
    this.group.add(marker);
    this.points.push(point);

    if (this.points.length === 1) {
      this.onUpdate({ mode: 'measure', hint: 'Klik andet punkt' });
    } else if (this.points.length >= 2) {
      const [a, b] = this.points;
      const distance = a.distanceTo(b);
      this._drawLine(a, b);
      this.onUpdate({
        mode: 'measure',
        hint: null,
        distance,
        label: 'Afstand mellem punkter',
        formatted: formatMm(distance),
      });
      this.points = [];
    }
  }

  _markerScale() {
    const dist = this.camera.position.distanceTo(this.scene.position);
    return Math.max(dist * 0.008, 0.3);
  }

  _drawLine(a, b) {
    const geo = new THREE.BufferGeometry().setFromPoints([a, b]);
    const line = new THREE.Line(
      geo,
      new THREE.LineBasicMaterial({ color: MEASURE_COLOR, linewidth: 2 })
    );
    this.group.add(line);
  }

  _clearVisuals() {
    while (this.group.children.length > 0) {
      const child = this.group.children[0];
      if (child === this.hoverMarker) {
        this.group.children.splice(0, 1);
        continue;
      }
      this.group.remove(child);
      child.geometry?.dispose();
      if (child.material) {
        if (Array.isArray(child.material)) child.material.forEach((m) => m.dispose());
        else child.material.dispose();
      }
    }
    this.group.add(this.hoverMarker);
    this.hoverMarker.visible = false;
  }
}
