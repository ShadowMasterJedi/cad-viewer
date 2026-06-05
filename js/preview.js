import * as THREE from 'three';
import { STLLoader } from 'three/addons/STLLoader.js';
import { Viewer } from './viewer.js';
import { buildMeshFromStlGeometry, formatMm } from './mesh-utils.js';

const $ = (sel) => document.querySelector(sel);

const viewport = $('#preview-viewport');
const viewer = new Viewer(viewport);
const loader = new STLLoader();

const MODE = { local: 'local', server: 'server' };
let browseMode = MODE.local;
let selectedFile = null;

let serverPath = '.';
let localDirHandle = null;
let localRootHandle = null;
let localPathParts = [];
let localTree = null;
let localTreePath = '';
let localTreeRootName = '';

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatDate(ts) {
  if (!ts) return '';
  return new Date(ts).toLocaleString('da-DK', { dateStyle: 'short', timeStyle: 'short' });
}

function setStatus(msg) {
  $('#preview-status').textContent = msg;
}

function setLoading(show) {
  $('#preview-loading').hidden = !show;
}

function setMode(mode) {
  browseMode = mode;
  $('#mode-local').classList.toggle('active', mode === MODE.local);
  $('#mode-server').classList.toggle('active', mode === MODE.server);
  $('#local-panel').hidden = mode !== MODE.local;
  $('#server-panel').hidden = mode !== MODE.server;
  selectedFile = null;
  $('#file-info').hidden = true;
  setStatus(mode === MODE.local ? 'Vælg en mappe på din PC' : 'Indtast sti på serveren (fx samples)');
}

async function fetchJson(url) {
  const res = await fetch(url);
  const contentType = res.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    const text = await res.text();
    if (text.trimStart().startsWith('<')) {
      throw new Error('Forkert server – kør ./start.sh på serveren');
    }
    throw new Error('Uventet svar fra serveren');
  }
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Serverfejl');
  return data;
}

function renderEntries(entries, { parent, pathLabel, stlCount }) {
  $('#stl-count').textContent = `${stlCount} STL`;
  const list = $('#file-list');
  list.innerHTML = '';

  if (parent != null) {
    list.appendChild(makeEntry({ name: '..', type: 'parent', meta: 'op', id: 'parent' }));
  }

  const visible = entries.filter((e) => e.type === 'dir' || e.type === 'stl');
  if (!visible.length) {
    const empty = document.createElement('p');
    empty.className = 'hint panel-pad';
    empty.textContent = 'Ingen undermapper eller STL-filer her.';
    list.appendChild(empty);
    return;
  }

  for (const entry of visible) list.appendChild(makeEntry(entry));

  if (pathLabel != null) {
    if (browseMode === MODE.local) {
      $('#local-path').textContent = pathLabel || 'Rodmappe';
    } else {
      $('#path-input').value = pathLabel === '.' ? '.' : pathLabel;
    }
  }
}

function makeEntry(entry) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = `file-item ${entry.type}`;
  if (selectedFile?.id === entry.id) btn.classList.add('active');

  const icon = entry.type === 'dir' || entry.type === 'parent' ? '📁' : '📐';
  const meta = entry.type === 'stl' ? formatBytes(entry.size ?? 0) : entry.type === 'dir' ? 'mappe' : entry.meta || '';

  btn.innerHTML = `
    <span class="icon">${icon}</span>
    <span class="name">${entry.name}</span>
    <span class="meta">${meta}</span>
  `;
  btn.addEventListener('click', () => onEntryClick(entry));
  return btn;
}

function onEntryClick(entry) {
  if (entry.type === 'parent') {
    if (browseMode === MODE.local) navigateLocalUp();
    else loadServerDirectory(serverParentPath());
    return;
  }
  if (entry.type === 'dir') {
    if (browseMode === MODE.local) navigateLocalDown(entry);
    else loadServerDirectory(entry.path);
    return;
  }
  if (entry.type === 'stl') previewStl(entry);
}

function serverParentPath() {
  if (serverPath === '.' || !serverPath) return '.';
  const parts = serverPath.split('/');
  parts.pop();
  return parts.length ? parts.join('/') : '.';
}

async function loadServerDirectory(path) {
  try {
    setStatus('Indlæser mappe på server…');
    const data = await fetchJson(`/api/list?path=${encodeURIComponent(path)}`);
    serverPath = data.path || '.';
    selectedFile = null;
    $('#file-info').hidden = true;

    const entries = data.entries.map((e) => ({ ...e, id: `srv:${e.path}` }));
    renderEntries(entries, {
      parent: data.parent,
      pathLabel: serverPath,
      stlCount: data.stlCount,
    });
    setStatus('Vælg en STL-fil i listen');
  } catch (err) {
    setStatus(`Fejl: ${err.message}`);
  }
}

async function pickLocalFolder() {
  try {
    if (window.showDirectoryPicker) {
      localRootHandle = await window.showDirectoryPicker({ mode: 'read' });
      localDirHandle = localRootHandle;
      localPathParts = [];
      localTree = null;
      await listLocalDirectoryHandle();
      return;
    }
    $('#folder-input').click();
  } catch (err) {
    if (err.name !== 'AbortError') setStatus(`Fejl: ${err.message}`);
  }
}

async function listLocalDirectoryHandle() {
  if (!localDirHandle) return;

  const entries = [];
  for await (const [name, handle] of localDirHandle.entries()) {
    if (handle.kind === 'directory') {
      entries.push({
        id: `locdir:${[...localPathParts, name].join('/')}`,
        name,
        type: 'dir',
        handle,
      });
    } else if (name.toLowerCase().endsWith('.stl')) {
      const file = await handle.getFile();
      entries.push({
        id: `locstl:${[...localPathParts, name].join('/')}`,
        name,
        type: 'stl',
        handle,
        file,
        size: file.size,
        modified: file.lastModified,
        source: 'local',
      });
    }
  }

  entries.sort((a, b) => (a.type !== b.type ? (a.type === 'dir' ? -1 : 1) : a.name.localeCompare(b.name, 'da')));

  const pathLabel = localPathParts.length
    ? `${localRootHandle.name}/${localPathParts.join('/')}`
    : localRootHandle.name;
  const stlCount = entries.filter((e) => e.type === 'stl').length;

  renderEntries(entries, {
    parent: localPathParts.length ? 'up' : null,
    pathLabel,
    stlCount,
  });
  setStatus(`${stlCount} STL i ${pathLabel}`);
}

async function navigateLocalDown(entry) {
  if (localDirHandle && entry.handle) {
    localDirHandle = entry.handle;
    localPathParts.push(entry.name);
    await listLocalDirectoryHandle();
    return;
  }
  if (localTree) {
    localTreePath = localTreePath ? `${localTreePath}/${entry.name}` : entry.name;
    listLocalTreeDirectory();
  }
}

async function navigateLocalUp() {
  if (localDirHandle && localRootHandle && localPathParts.length) {
    localPathParts.pop();
    let h = localRootHandle;
    for (const part of localPathParts) {
      h = await h.getDirectoryHandle(part);
    }
    localDirHandle = h;
    await listLocalDirectoryHandle();
    return;
  }
  if (localTree && localTreePath) {
    const parts = localTreePath.split('/');
    parts.pop();
    localTreePath = parts.join('/');
    listLocalTreeDirectory();
  }
}

function buildTreeFromFileList(files) {
  const root = { name: '', dirs: new Map(), stls: [] };
  for (const file of files) {
    if (!file.name.toLowerCase().endsWith('.stl')) continue;
    const rel = file.webkitRelativePath || file.name;
    const parts = rel.split('/');
    let node = root;
    for (let i = 0; i < parts.length - 1; i++) {
      const part = parts[i];
      if (!node.dirs.has(part)) node.dirs.set(part, { name: part, dirs: new Map(), stls: [] });
      node = node.dirs.get(part);
    }
    node.stls.push({ file, name: parts[parts.length - 1] });
  }
  return root;
}

function getTreeNode(root, path) {
  if (!path) return root;
  let node = root;
  for (const part of path.split('/')) {
    node = node.dirs.get(part);
    if (!node) return null;
  }
  return node;
}

function listLocalTreeDirectory() {
  if (!localTree) return;
  const node = getTreeNode(localTree, localTreePath);
  if (!node) return;

  const entries = [];
  for (const [name] of [...node.dirs.entries()].sort((a, b) => a[0].localeCompare(b[0], 'da'))) {
    entries.push({ id: `treedir:${localTreePath}/${name}`, name, type: 'dir' });
  }
  for (const stl of node.stls.sort((a, b) => a.name.localeCompare(b.name, 'da'))) {
    entries.push({
      id: `treestl:${stl.file.webkitRelativePath}`,
      name: stl.name,
      type: 'stl',
      file: stl.file,
      size: stl.file.size,
      modified: stl.file.lastModified,
      source: 'local',
    });
  }

  const pathLabel = localTreePath ? `${localTreeRootName}/${localTreePath}` : localTreeRootName;
  const stlCount = entries.filter((e) => e.type === 'stl').length;

  renderEntries(entries, {
    parent: localTreePath ? 'up' : null,
    pathLabel,
    stlCount,
  });
  setStatus(`${stlCount} STL i ${pathLabel}`);
}

function onFolderInputChange(e) {
  const files = [...e.target.files];
  if (!files.length) return;

  localTree = buildTreeFromFileList(files);
  localTreeRootName = files[0].webkitRelativePath?.split('/')[0] ?? 'Valgt mappe';
  localTreePath = '';
  localDirHandle = null;
  localRootHandle = null;
  listLocalTreeDirectory();
  e.target.value = '';
}

async function previewStl(entry) {
  selectedFile = entry;
  document.querySelectorAll('.file-item.active').forEach((el) => el.classList.remove('active'));
  document.querySelectorAll('.file-item').forEach((el) => {
    if (el.querySelector('.name')?.textContent === entry.name) el.classList.add('active');
  });

  setLoading(true);
  setStatus(`Indlæser ${entry.name}…`);

  try {
    let buffer;
    let size = entry.size ?? 0;
    let modified = entry.modified;

    if (entry.source === 'local') {
      const file = entry.file ?? await entry.handle.getFile();
      buffer = await file.arrayBuffer();
      size = file.size;
      modified = file.lastModified;
      entry.file = file;
    } else {
      const res = await fetch(`/${entry.path}`);
      if (!res.ok) throw new Error('Kunne ikke hente filen');
      buffer = await res.arrayBuffer();
    }

    showGeometry(entry.name, buffer, size, modified);
  } catch (err) {
    console.error(err);
    setStatus(`Fejl: ${err.message}`);
  } finally {
    setLoading(false);
  }
}

function showGeometry(name, buffer, size, modified) {
  const geometry = loader.parse(buffer);
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();

  const mesh = buildMeshFromStlGeometry(geometry);
  const group = new THREE.Group();
  group.add(mesh);
  viewer.setModel(group, { fit: true });

  const box = geometry.boundingBox;
  const sizeVec = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(sizeVec);
  box.getCenter(center);
  const triangles = geometry.attributes.position.count / 3;

  $('#file-info').hidden = false;
  $('#info-name').textContent = name;
  $('#info-size').textContent = `${formatBytes(size)} · ${formatDate(modified)}`;
  $('#info-tris').textContent = Math.round(triangles).toLocaleString('da-DK');
  $('#info-dims').textContent = `${formatMm(sizeVec.x)} × ${formatMm(sizeVec.y)} × ${formatMm(sizeVec.z)}`;
  $('#info-center').textContent = `(${formatMm(center.x)}, ${formatMm(center.y)}, ${formatMm(center.z)})`;
  setStatus(`${name} – ${formatMm(sizeVec.x)}×${formatMm(sizeVec.y)}×${formatMm(sizeVec.z)} mm`);
}

$('#mode-local').addEventListener('click', () => setMode(MODE.local));
$('#mode-server').addEventListener('click', () => {
  setMode(MODE.server);
  initServerBrowse();
});

$('#btn-pick-folder').addEventListener('click', () => pickLocalFolder());
$('#folder-input').addEventListener('change', onFolderInputChange);
$('#btn-go').addEventListener('click', () => loadServerDirectory($('#path-input').value.trim() || '.'));
$('#path-input').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') loadServerDirectory($('#path-input').value.trim() || '.');
});

$('#btn-open-viewer').addEventListener('click', async () => {
  if (!selectedFile) return;

  if (selectedFile.source === 'local') {
    const file = selectedFile.file ?? await selectedFile.handle?.getFile();
    if (!file) return;
    sessionStorage.setItem('pendingStlBlobUrl', URL.createObjectURL(file));
    sessionStorage.setItem('pendingStlName', file.name);
    window.location.href = 'index.html?from=preview';
    return;
  }

  window.location.href = `index.html?stl=${encodeURIComponent(selectedFile.path)}`;
});

async function initServerBrowse() {
  try {
    const rootData = await fetchJson('/api/browse-root');
    $('#browse-root').textContent = `Server: ${rootData.browseRoot}`;
    await loadServerDirectory('.');
  } catch (err) {
    $('#browse-root').textContent = 'Server API ikke tilgængelig – kør ./start.sh';
    setStatus(`Fejl: ${err.message}`);
  }
}

setMode(MODE.local);
