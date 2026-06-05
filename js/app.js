import * as THREE from 'three';
import { Viewer } from './viewer.js';
import { MeasurementTool } from './measurement.js';
import {
  buildGroupFromStepResult,
  buildMeshFromStlGeometry,
  formatMm,
  yieldToBrowser,
} from './mesh-utils.js';
import {
  ALIGN_MODES,
  alignmentLabel,
  alignPointToOrigin,
  analyzeGeometry,
  centerAtOrigin,
  computeBoundingBox,
  distanceOriginToSurface,
  flattenModel,
  formatVec,
  restoreModelState,
  snapshotModelState,
} from './geometry-analysis.js';
import { PickOriginTool } from './pick-origin.js';
import { detectCircularHoleFromObject, preanalyzeStlBuffer } from './stl-preanalysis.js';

const $ = (sel) => document.querySelector(sel);

const viewport = $('#viewport');
const viewer = new Viewer(viewport);

let occt = null;
let measureMode = false;
let currentModel = null;
let currentFile = null;
let currentFileType = null;
let baseModelState = null;
let pickModelState = null;
let currentStlAnalysis = null;

const measurement = new MeasurementTool(
  viewer.scene,
  viewer.camera,
  viewer.renderer.domElement,
  onMeasureUpdate
);

const pickOrigin = new PickOriginTool(
  viewer.camera,
  viewer.renderer.domElement,
  () => viewer.getMeshes(),
  () => viewer.scene,
  viewer.controls,
  onPickOrigin
);

let pickOriginMode = false;

async function initOcct() {
  occt = await occtimportjs({
    locateFile: (path) => `./lib/occt-import-js/${path}`,
  });
}

function setLoading(show, text = 'Indlæser…') {
  $('#loading').hidden = !show;
  $('#loading-text').textContent = text;
}

function setStatus(msg, autoHide = false) {
  const el = $('#status');
  el.textContent = msg;
  el.classList.toggle('hidden', false);
  if (autoHide) setTimeout(() => el.classList.add('hidden'), 3000);
}

function showStlLog(logLines) {
  const panel = $('#log-panel');
  const pre = $('#stl-log');
  panel.hidden = false;
  pre.textContent = logLines.join('\n');
}

function getAlignMode() {
  return $('#align-mode').value || ALIGN_MODES.corner;
}

function applyCentering(object) {
  const mode = getAlignMode();

  if (mode === ALIGN_MODES.pick) {
    if (!pickModelState) {
      setStatus('Intet manuelt punkt endnu – klik på modellen først');
      return null;
    }
    restoreModelState(object, pickModelState);
    const box = computeBoundingBox(object);
    return {
      mode: ALIGN_MODES.pick,
      pickPoint: pickModelState.pickPoint?.clone() ?? null,
      newCenter: box.getCenter(new THREE.Vector3()),
      surfaceDistance: distanceOriginToSurface(object),
    };
  }

  if (!baseModelState) return null;
  restoreModelState(object, baseModelState);

  let customPoint = null;

  if (mode === ALIGN_MODES.hole) {
    customPoint = baseModelState.holeCenter ?? null;
    if (!customPoint) {
      console.warn('[CAD Viewer] Hul-tilstand valgt men intet hul fundet – bruger bbox-centrum');
      return centerAtOrigin(object, ALIGN_MODES.center);
    }
  }

  return centerAtOrigin(object, mode, customPoint);
}

function updateAlignModeOptions(holeFound, pickActive = false) {
  const select = $('#align-mode');
  const holeOption = select.querySelector('option[value="hole"]');
  const pickOption = select.querySelector('option[value="pick"]');
  if (holeOption) {
    holeOption.hidden = !holeFound;
    holeOption.disabled = !holeFound;
  }
  if (pickOption) {
    pickOption.hidden = !pickActive;
    pickOption.disabled = !pickActive;
  }
  if (pickActive) {
    select.value = ALIGN_MODES.pick;
  } else if (holeFound) {
    select.value = ALIGN_MODES.hole;
  }
}

function updateModelInfo(file, type, centerResult) {
  const info = analyzeGeometry(viewer.modelGroup, type);
  $('#model-info').hidden = false;
  $('#info-filename').textContent = file.name;
  $('#info-type').textContent = type;
  $('#info-geometry').textContent = info.geometryType;
  $('#info-shape').textContent = info.shape;
  $('#info-parts').textContent = info.meshCount.toLocaleString('da-DK');
  $('#info-triangles').textContent = info.triangles.toLocaleString('da-DK');
  $('#info-dims').textContent = `${formatMm(info.size.x)} × ${formatMm(info.size.y)} × ${formatMm(info.size.z)}`;
  $('#info-current-center').textContent = formatVec(info.center);
  $('#info-z-range').textContent = `${formatMm(info.min.z)} / ${formatMm(info.max.z)}`;
  $('#info-surface-dist').textContent = formatMm(info.surfaceDistance);

  if (baseModelState?.originalCenter) {
    $('#info-original-center').textContent = formatVec(baseModelState.originalCenter);
  } else {
    $('#info-original-center').textContent = '–';
  }

  const hole = currentStlAnalysis?.hole;
  if (hole?.found) {
    $('#info-hole').textContent = `Ø${formatMm(hole.radius * 2)} @ ${formatMm(hole.center.x)}, ${formatMm(hole.center.y)}, ${formatMm(hole.center.z)}`;
    $('#info-hole-offset').textContent = formatMm(hole.offsetFromBbox.length);
  } else {
    $('#info-hole').textContent = 'Ikke fundet';
    $('#info-hole-offset').textContent = '–';
  }

  const mode = centerResult?.mode ?? getAlignMode();
  let positionText = alignmentLabel(mode);
  if (mode === ALIGN_MODES.pick && (centerResult?.pickPoint || pickModelState?.pickPoint)) {
    const p = centerResult?.pickPoint ?? pickModelState.pickPoint;
    positionText += ` @ ${formatVec(p)}`;
  } else if (centerResult?.holeResidual != null) {
    positionText += ` – hul-afvigelse: ${formatMm(centerResult.holeResidual)}`;
  } else if (centerResult) {
    const residual = centerResult.newCenter.length();
    if (residual >= 0.05) positionText += ` (bbox-afvigelse: ${formatMm(residual)})`;
  }
  $('#info-position').textContent = positionText;
}

function onPickOrigin(data) {
  const hint = $('#measure-hint');
  if (data.hint) {
    hint.hidden = false;
    hint.textContent = data.hint;
  } else {
    hint.hidden = true;
  }

  if (data.mode === 'miss') {
    setStatus(data.hint);
    return;
  }

  if (!data.point || !currentModel) return;

  const alignPoint = data.point.clone();
  const distBefore = alignPoint.distanceTo(new THREE.Vector3(0, 0, 0));
  if (distBefore < 0.05) {
    setStatus(`Punktet er allerede i origo (${formatMm(distBefore)}). Klik på den kant/overflade der ser forkert ud.`);
    return;
  }

  const centerResult = alignPointToOrigin(currentModel, alignPoint);

  pickModelState = snapshotModelState(currentModel);
  pickModelState.pickPoint = alignPoint.clone();
  centerResult.pickPoint = alignPoint.clone();

  pickOrigin.setMarker(viewer.scene, new THREE.Vector3(0, 0, 0));
  viewer.updateHoleMarker(null, 'pick');
  measurement.setTargetMeshes(viewer.getMeshes());
  if (currentFile && currentFileType) {
    updateModelInfo(currentFile, currentFileType, centerResult);
  }

  const logLine = `Manuelt punkt: flyttet (${formatMm(alignPoint.x)}, ${formatMm(alignPoint.y)}, ${formatMm(alignPoint.z)}) → origo, rest=${formatMm(centerResult.pickResidual ?? 0)}`;
  if (currentStlAnalysis) {
    currentStlAnalysis.log.push(logLine);
    showStlLog(currentStlAnalysis.log);
  }
  console.log('[CAD Viewer]', logLine);

  updateAlignModeOptions(currentStlAnalysis?.hole?.found, true);

  pickOrigin.disable();
  pickOriginMode = false;
  $('#btn-pick-origin').classList.remove('active');
  setStatus(
    `Flyttet ${formatMm(distBefore)} → punkt nu i origo (rest: ${formatMm(centerResult.pickResidual ?? 0)})`,
    true
  );
}

function togglePickOrigin() {
  if (!currentModel) {
    setStatus('Indlæs en model først');
    return;
  }
  if (pickOriginMode) {
    pickOrigin.disable();
    pickOriginMode = false;
    viewer.controls.enabled = true;
    $('#btn-pick-origin').classList.remove('active');
    setStatus('Punkt-valg annulleret');
  } else {
    measurement.disable();
    measureMode = false;
    $('#btn-measure').classList.remove('active');
    pickOrigin.enable();
    pickOriginMode = true;
    $('#btn-pick-origin').classList.add('active');
    setStatus('Klik på modellen for at sætte origo');
  }
}

function recenterModel() {
  if (!currentModel) {
    setStatus('Indlæs en model først');
    return;
  }
  pickOrigin.disable();
  pickOriginMode = false;
  $('#btn-pick-origin').classList.remove('active');

  const mode = getAlignMode();
  const hadPick = !!pickModelState;
  if (hadPick && mode !== ALIGN_MODES.pick) {
    pickModelState = null;
    updateAlignModeOptions(currentStlAnalysis?.hole?.found, false);
  }

  const centerResult = applyCentering(currentModel);
  if (!centerResult) return;

  if (mode !== ALIGN_MODES.pick) {
    viewer.fitToView();
  }
  viewer.updateHoleMarker(currentStlAnalysis?.hole, mode);
  measurement.setTargetMeshes(viewer.getMeshes());
  if (currentFile && currentFileType) {
    updateModelInfo(currentFile, currentFileType, centerResult);
  }

  if (mode === ALIGN_MODES.pick && centerResult.pickPoint) {
    setStatus(`Manuel placering gendannet – punkt ${formatVec(centerResult.pickPoint)} i origo`, true);
  } else if (hadPick && mode !== ALIGN_MODES.pick) {
    setStatus(`Placering: ${alignmentLabel(mode)} (manuelt punkt erstattet)`, true);
  } else {
    setStatus(`Placering: ${alignmentLabel(centerResult.mode ?? mode)}`, true);
  }
}

function onMeasureUpdate(data) {
  const hint = $('#measure-hint');
  const result = $('#measure-result');
  const bboxInfo = $('#bbox-info');

  if (data.hint) {
    hint.hidden = false;
    hint.textContent = data.hint;
  } else {
    hint.hidden = true;
  }

  if (data.cleared) {
    result.hidden = true;
    bboxInfo.hidden = true;
    $('#btn-measure').classList.remove('active');
    measureMode = false;
    return;
  }

  if (data.distance !== undefined) {
    result.hidden = false;
    $('#measure-label').textContent = data.label;
    $('#measure-value').textContent = data.formatted;
  }
}

function getExtension(name) {
  return name.split('.').pop().toLowerCase();
}

async function loadStl(file) {
  const buffer = await file.arrayBuffer();

  currentStlAnalysis = preanalyzeStlBuffer(buffer, file.name);
  showStlLog(currentStlAnalysis.log);

  const geometry = currentStlAnalysis.geometry;
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();

  const mesh = buildMeshFromStlGeometry(geometry);
  const group = new THREE.Group();
  group.add(mesh);
  return group;
}

async function loadStep(file, onProgress) {
  currentStlAnalysis = null;
  $('#log-panel').hidden = true;

  if (!occt) await initOcct();
  const buffer = new Uint8Array(await file.arrayBuffer());

  onProgress?.('Konverterer STEP…');
  await yieldToBrowser();

  const result = occt.ReadStepFile(buffer, null);

  if (!result?.meshes?.length) {
    const msg = result?.error ?? 'Ingen geometri fundet i STEP-filen';
    throw new Error(msg);
  }

  return buildGroupFromStepResult(result, (current, total) => {
    onProgress?.(`Bygger model… ${current}/${total}`);
  });
}

async function loadFile(file) {
  if (!file) return;

  const ext = getExtension(file.name);
  setLoading(true, ext === 'stl' ? 'Analyserer STL…' : 'Konverterer STEP…');
  measurement.clear();
  measurement.disable();

  try {
    let object;
    let type;

    if (ext === 'stl') {
      object = await loadStl(file);
      type = 'STL';
      updateAlignModeOptions(currentStlAnalysis?.hole?.found);
    } else if (ext === 'step' || ext === 'stp') {
      object = await loadStep(file, (msg) => setLoading(true, msg));
      type = 'STEP';
      updateAlignModeOptions(false);
    } else {
      throw new Error('Filtype ikke understøttet. Brug .stl, .step eller .stp');
    }

    object = flattenModel(object);
    baseModelState = snapshotModelState(object);
    pickModelState = null;
    updateAlignModeOptions(currentStlAnalysis?.hole?.found, false);

    const holeAfterFlatten = detectCircularHoleFromObject(object);
    const hole = holeAfterFlatten?.found ? holeAfterFlatten : currentStlAnalysis?.hole;
    if (hole?.found) {
      baseModelState.holeCenter = hole.center.clone();
      currentStlAnalysis = currentStlAnalysis ?? { log: [], hole: null };
      currentStlAnalysis.hole = hole;
      const verifyLine = `Efter flatten: hul @ (${formatMm(hole.center.x)}, ${formatMm(hole.center.y)}, ${formatMm(hole.center.z)}), offset bbox ${formatMm(hole.offsetFromBbox.length)}`;
      currentStlAnalysis.log.push(verifyLine);
      console.log('[STL PreAnalysis]', verifyLine);
      showStlLog(currentStlAnalysis.log);
      updateAlignModeOptions(true);
    }

    const centerResult = applyCentering(object);

    if (centerResult && getAlignMode() === ALIGN_MODES.hole) {
      const holeCheck = detectCircularHoleFromObject(object);
      const verify = `Efter placering: hul-center ${holeCheck.found ? formatVec(holeCheck.center) : 'ikke fundet'}, bbox-centrum ${formatVec(centerResult.newCenter)}, overflade→origo ${formatMm(centerResult.surfaceDistance)}`;
      currentStlAnalysis?.log.push(verify);
      console.log('[STL PreAnalysis]', verify);
      showStlLog(currentStlAnalysis?.log ?? []);
    }

    currentModel = object;
    currentFile = file;
    currentFileType = type;
    viewer.setModel(object, { fit: false });
    setLoading(false);

    await yieldToBrowser();
    viewer.fitToView();
    viewer.updateHoleMarker(currentStlAnalysis?.hole, getAlignMode());
    measurement.setTargetMeshes(viewer.getMeshes());
    updateModelInfo(file, type, centerResult);
    setStatus(
      centerResult
        ? `${file.name} – ${alignmentLabel(centerResult.mode)}`
        : `${file.name} indlæst`,
      true
    );
  } catch (err) {
    console.error(err);
    setStatus(`Fejl: ${err.message}`);
    alert(`Kunne ikke indlæse fil:\n${err.message}`);
    setLoading(false);
  }
}

function toggleMeasureMode() {
  if (measureMode) {
    measurement.disable();
    $('#btn-measure').classList.remove('active');
    measureMode = false;
  } else {
    if (viewer.getMeshes().length === 0) {
      setStatus('Indlæs en model først');
      return;
    }
    measurement.enable();
    $('#btn-measure').classList.add('active');
    measureMode = true;
    $('#bbox-info').hidden = true;
    measurement.hideBoundingBox();
  }
}

function showBoundingBox() {
  if (viewer.getMeshes().length === 0) {
    setStatus('Indlæs en model først');
    return;
  }
  measurement.disable();
  measureMode = false;
  $('#btn-measure').classList.remove('active');

  const dims = measurement.showBoundingBox(viewer.modelGroup);
  if (dims) {
    $('#bbox-info').hidden = false;
    $('#bbox-x').textContent = formatMm(dims.x);
    $('#bbox-y').textContent = formatMm(dims.y);
    $('#bbox-z').textContent = formatMm(dims.z);

    $('#measure-result').hidden = false;
    $('#measure-label').textContent = 'Omsluttende mål (bbox)';
    $('#measure-value').textContent = `${formatMm(dims.x)} × ${formatMm(dims.y)} × ${formatMm(dims.z)}`;
  }
}

$('#file-input').addEventListener('change', (e) => {
  loadFile(e.target.files[0]);
  e.target.value = '';
});

let dragCounter = 0;
viewport.addEventListener('dragenter', (e) => {
  e.preventDefault();
  dragCounter++;
  $('#drop-overlay').hidden = false;
});
viewport.addEventListener('dragleave', (e) => {
  e.preventDefault();
  dragCounter--;
  if (dragCounter <= 0) {
    dragCounter = 0;
    $('#drop-overlay').hidden = true;
  }
});
viewport.addEventListener('dragover', (e) => e.preventDefault());
viewport.addEventListener('drop', (e) => {
  e.preventDefault();
  dragCounter = 0;
  $('#drop-overlay').hidden = true;
  loadFile(e.dataTransfer.files[0]);
});

$('#btn-measure').addEventListener('click', toggleMeasureMode);
$('#btn-bbox').addEventListener('click', showBoundingBox);
$('#btn-clear-measure').addEventListener('click', () => measurement.clear());
$('#btn-fit').addEventListener('click', () => viewer.fitToView());
$('#btn-reset').addEventListener('click', () => viewer.resetCamera());
$('#toggle-grid').addEventListener('change', (e) => viewer.setGridVisible(e.target.checked));
$('#toggle-axes').addEventListener('change', (e) => viewer.setAxesVisible(e.target.checked));
$('#toggle-wireframe').addEventListener('change', (e) => viewer.setWireframe(e.target.checked));
$('#align-mode').addEventListener('change', () => recenterModel());
$('#btn-recenter').addEventListener('click', () => recenterModel());
$('#btn-pick-origin').addEventListener('click', () => togglePickOrigin());

updateAlignModeOptions(false);
initOcct().catch((err) => console.warn('OCCT preload failed:', err));

const urlParams = new URLSearchParams(window.location.search);
const stlFromUrl = urlParams.get('stl');
const pendingBlobUrl = sessionStorage.getItem('pendingStlBlobUrl');
const pendingName = sessionStorage.getItem('pendingStlName');

if (pendingBlobUrl) {
  sessionStorage.removeItem('pendingStlBlobUrl');
  sessionStorage.removeItem('pendingStlName');
  fetch(pendingBlobUrl)
    .then((res) => res.arrayBuffer())
    .then((buffer) => loadFile(new File([buffer], pendingName || 'model.stl')))
    .then(() => URL.revokeObjectURL(pendingBlobUrl))
    .catch((err) => setStatus(`Fejl ved indlæsning: ${err.message}`));
} else if (stlFromUrl) {
  fetch(stlFromUrl)
    .then((res) => {
      if (!res.ok) throw new Error('Fil ikke fundet');
      return res.arrayBuffer();
    })
    .then((buffer) => {
      const name = stlFromUrl.split('/').pop() || 'model.stl';
      return loadFile(new File([buffer], name));
    })
    .catch((err) => setStatus(`Fejl ved indlæsning: ${err.message}`));
}
