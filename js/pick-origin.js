import * as THREE from 'three';
import { formatMm } from './mesh-utils.js';

export class PickOriginTool {
  constructor(camera, domElement, getMeshes, getScene, controls, onPicked) {
    this.camera = camera;
    this.domElement = domElement;
    this.getMeshes = getMeshes;
    this.getScene = getScene;
    this.controls = controls;
    this.onPicked = onPicked;
    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this.active = false;
    this.marker = null;
    this.hoverMarker = null;
    this._savedControls = null;
    this._onClick = this._onClick.bind(this);
    this._onPointerMove = this._onPointerMove.bind(this);
    this._onPointerDown = this._onPointerDown.bind(this);
  }

  enable() {
    this.active = true;
    if (this.controls) {
      this._savedControls = {
        enabled: this.controls.enabled,
        enableRotate: this.controls.enableRotate,
        enablePan: this.controls.enablePan,
        enableZoom: this.controls.enableZoom,
      };
      this.controls.enabled = true;
      this.controls.enableRotate = false;
      this.controls.enablePan = false;
      this.controls.enableZoom = true;
    }
    this.domElement.style.cursor = 'crosshair';

    this.domElement.addEventListener('pointerdown', this._onPointerDown, true);
    this.domElement.addEventListener('pointermove', this._onPointerMove, true);
    this.domElement.addEventListener('click', this._onClick, true);

    this.onPicked({ mode: 'pick', hint: 'Klik på modellen – vælg det punkt der skal i origo' });
  }

  disable() {
    this.active = false;
    if (this.controls && this._savedControls) {
      this.controls.enabled = this._savedControls.enabled;
      this.controls.enableRotate = this._savedControls.enableRotate;
      this.controls.enablePan = this._savedControls.enablePan;
      this.controls.enableZoom = this._savedControls.enableZoom;
      this._savedControls = null;
    } else if (this.controls) {
      this.controls.enabled = true;
    }
    this.domElement.style.cursor = '';

    this.domElement.removeEventListener('pointerdown', this._onPointerDown, true);
    this.domElement.removeEventListener('pointermove', this._onPointerMove, true);
    this.domElement.removeEventListener('click', this._onClick, true);

    if (this.hoverMarker) this.hoverMarker.visible = false;
    this.onPicked({ mode: 'idle', hint: null });
  }

  setMarker(scene, point) {
    this.clearMarker(scene);
    this.marker = new THREE.Mesh(
      new THREE.SphereGeometry(0.5, 12, 12),
      new THREE.MeshBasicMaterial({ color: 0x00ff88, depthTest: false })
    );
    this.marker.position.copy(point);
    this.marker.renderOrder = 1000;
    scene.add(this.marker);
  }

  clearMarker(scene) {
    if (this.marker) {
      scene.remove(this.marker);
      this.marker.geometry?.dispose();
      this.marker.material?.dispose();
      this.marker = null;
    }
  }

  _ensureHoverMarker(scene) {
    if (this.hoverMarker) return;
    this.hoverMarker = new THREE.Mesh(
      new THREE.SphereGeometry(0.4, 10, 10),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.7, depthTest: false })
    );
    this.hoverMarker.visible = false;
    this.hoverMarker.renderOrder = 999;
    scene.add(this.hoverMarker);
  }

  _updatePointer(event) {
    const rect = this.domElement.getBoundingClientRect();
    this.pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
  }

  _pickSurface(event) {
    this._updatePointer(event);
    this.raycaster.setFromCamera(this.pointer, this.camera);

    const meshes = this.getMeshes();
    if (!meshes.length) return null;

    let hits = this.raycaster.intersectObjects(meshes, true);
    let hit = hits.find((h) => h.object.isMesh && h.object.geometry?.attributes?.position);
    if (!hit) {
      const savedSides = meshes.map((mesh) => {
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        return mats.map((m) => m.side);
      });
      meshes.forEach((mesh) => {
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        mats.forEach((m) => { m.side = THREE.DoubleSide; });
      });
      hits = this.raycaster.intersectObjects(meshes, true);
      hit = hits.find((h) => h.object.isMesh && h.object.geometry?.attributes?.position);
      meshes.forEach((mesh, i) => {
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        mats.forEach((m, j) => { m.side = savedSides[i][j]; });
      });
    }
    return hit ?? null;
  }

  _onPointerDown(event) {
    if (!this.active || event.button !== 0) return;
    event.stopPropagation();
  }

  _onPointerMove(event) {
    if (!this.active) return;
    const hit = this._pickSurface(event);
    const scene = this.getScene();
    if (!scene) return;

    this._ensureHoverMarker(scene);

    if (hit) {
      const scale = this.camera.position.distanceTo(hit.point) * 0.012;
      this.hoverMarker.scale.setScalar(Math.max(scale, 0.3));
      this.hoverMarker.position.copy(hit.point);
      this.hoverMarker.visible = true;
      const dist = hit.point.distanceTo(new THREE.Vector3(0, 0, 0));
      this.onPicked({
        mode: 'pick',
        hint: dist < 0.05
          ? 'Allerede i origo – klik på den kant der ser forkert ud'
          : `Afstand til origo: ${formatMm(dist)} – klik for at flytte`,
      });
    } else {
      this.hoverMarker.visible = false;
      this.onPicked({ mode: 'pick', hint: 'Klik på modellen – vælg det punkt der skal i origo' });
    }
  }

  _onClick(event) {
    if (!this.active || event.button !== 0) return;

    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();

    const hit = this._pickSurface(event);
    if (!hit) {
      this.onPicked({ mode: 'miss', hint: 'Klik ramte ikke modellen – prøv igen' });
      return;
    }

    this.onPicked({
      mode: 'picked',
      hint: null,
      point: hit.point.clone(),
    });
  }
}
