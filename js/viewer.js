import * as THREE from 'three';
import { OrbitControls } from 'three/addons/OrbitControls.js';
import { computeBoundingBox } from './geometry-analysis.js';

export class Viewer {
  constructor(container) {
    this.container = container;
    this.width = container.clientWidth;
    this.height = container.clientHeight;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0f1117);

    this.camera = new THREE.PerspectiveCamera(45, this.width / this.height, 0.01, 1e7);
    this.camera.position.set(100, 100, 100);

    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(this.width, this.height);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(this.renderer.domElement);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;

    this._setupLights();
    this._setupHelpers();

    this.modelGroup = new THREE.Group();
    this.modelGroup.name = 'model';
    this.scene.add(this.modelGroup);

    this._animate = this._animate.bind(this);
    this._onResize = this._onResize.bind(this);
    window.addEventListener('resize', this._onResize);
    this._animate();
  }

  _setupLights() {
    const ambient = new THREE.AmbientLight(0xffffff, 0.55);
    this.scene.add(ambient);

    const key = new THREE.DirectionalLight(0xffffff, 0.85);
    key.position.set(1, 2, 1.5);
    this.scene.add(key);

    const fill = new THREE.DirectionalLight(0x8899bb, 0.35);
    fill.position.set(-1, 0.5, -1);
    this.scene.add(fill);
  }

  _setupHelpers() {
    // Z-up CAD-koordinatsystem: gitter i XY-planet, blå akse (Z) peger op
    this.helpers = new THREE.Group();
    this.helpers.name = 'helpers';

    this.grid = new THREE.GridHelper(200, 20, 0x3a4255, 0x252a38);
    this.grid.rotation.x = Math.PI / 2;
    this.helpers.add(this.grid);

    this.axes = new THREE.AxesHelper(50);
    this.axes.rotation.x = -Math.PI / 2;
    this.helpers.add(this.axes);

    this.originMarker = new THREE.Mesh(
      new THREE.SphereGeometry(1, 12, 12),
      new THREE.MeshBasicMaterial({ color: 0xffcc00, depthTest: false })
    );
    this.originMarker.name = 'origin-marker';
    this.originMarker.renderOrder = 999;
    this.helpers.add(this.originMarker);

    this.bboxHelper = null;
    this.scene.add(this.helpers);
  }

  setModel(object, { fit = true } = {}) {
    while (this.modelGroup.children.length > 0) {
      const child = this.modelGroup.children[0];
      this.modelGroup.remove(child);
      this._disposeObject(child);
    }
    this.modelGroup.position.set(0, 0, 0);
    this.modelGroup.rotation.set(0, 0, 0);
    this.modelGroup.scale.set(1, 1, 1);
    this.modelGroup.add(object);
    if (fit) this.fitToView();
  }

  getModelRoot() {
    return this.modelGroup.children[0] ?? null;
  }

  getMeshes() {
    const meshes = [];
    this.modelGroup.traverse((child) => {
      if (child.isMesh) meshes.push(child);
    });
    return meshes;
  }

  fitToView() {
    const box = computeBoundingBox(this.modelGroup);
    if (box.isEmpty()) return;

    const size = box.getSize(new THREE.Vector3());
    const maxDim = Math.max(size.x, size.y, size.z, 1);
    const fov = this.camera.fov * (Math.PI / 180);
    const distance = (maxDim / 2) / Math.tan(fov / 2) * 1.6;

    const target = new THREE.Vector3(0, 0, 0);
    const direction = new THREE.Vector3(1, 0.8, 1.2).normalize();
    this.camera.position.copy(target).add(direction.multiplyScalar(distance));
    this.controls.target.copy(target);
    this.controls.update();

    const markerScale = Math.max(maxDim * 0.015, 0.5);
    this.originMarker.scale.setScalar(markerScale);
    this.originMarker.position.set(0, 0, 0);

    if (this.bboxHelper) {
      this.modelGroup.remove(this.bboxHelper);
      this.bboxHelper = null;
    }

    const gridSize = Math.pow(10, Math.ceil(Math.log10(maxDim * 2)));
    this.helpers.remove(this.grid);
    this.grid = new THREE.GridHelper(gridSize, 20, 0x3a4255, 0x252a38);
    this.grid.rotation.x = Math.PI / 2;
    this.helpers.add(this.grid);

    const axesSize = maxDim * 0.5;
    this.helpers.remove(this.axes);
    this.axes = new THREE.AxesHelper(axesSize);
    this.axes.rotation.x = -Math.PI / 2;
    this.helpers.add(this.axes);
  }

  resetCamera() {
    this.camera.position.set(100, 100, 100);
    this.controls.target.set(0, 0, 0);
    this.controls.update();
  }

  setWireframe(enabled) {
    this.modelGroup.traverse((child) => {
      if (child.isMesh && child.material) {
        const mats = Array.isArray(child.material) ? child.material : [child.material];
        mats.forEach((m) => { m.wireframe = enabled; });
      }
    });
  }

  setGridVisible(visible) { this.grid.visible = visible; }
  setAxesVisible(visible) { this.axes.visible = visible; }
  setOriginMarkerVisible(visible) { this.originMarker.visible = visible; }

  updateHoleMarker(hole, alignMode) {
    if (this.holeMarker) {
      this.helpers.remove(this.holeMarker);
      this.holeMarker.geometry?.dispose();
      this.holeMarker.material?.dispose();
      this.holeMarker = null;
    }

    if (!hole?.found || alignMode !== 'hole') return;

    const r = Math.max(hole.radius, 0.5);
    this.holeMarker = new THREE.Mesh(
      new THREE.TorusGeometry(r, Math.max(r * 0.06, 0.15), 12, 48),
      new THREE.MeshBasicMaterial({ color: 0xff66cc, depthTest: false })
    );
    this.holeMarker.position.set(0, 0, 0);
    this.holeMarker.renderOrder = 998;
    this.helpers.add(this.holeMarker);
  }

  _disposeObject(object) {
    object.traverse((child) => {
      child.geometry?.dispose();
      if (child.material) {
        if (Array.isArray(child.material)) child.material.forEach((m) => m.dispose());
        else child.material.dispose();
      }
    });
  }

  _onResize() {
    this.width = this.container.clientWidth;
    this.height = this.container.clientHeight;
    this.camera.aspect = this.width / this.height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(this.width, this.height);
  }

  _animate() {
    requestAnimationFrame(this._animate);
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    window.removeEventListener('resize', this._onResize);
    this.renderer.dispose();
  }
}
