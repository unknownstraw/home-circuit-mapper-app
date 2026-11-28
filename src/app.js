import {
  addBox, addCable, addCircuit, addDevice, addPanel, addRoom,
  breakerForPosition, breakerLocationsForCircuit, createProject,
  deleteBox, deleteBreaker, deleteCable, deleteCircuit, deleteDevice, deletePanel, deleteRoom,
  occupiedPositions, placeBreaker, updateBox, updateCable, updateCircuit, updateDevice, updatePanel, updateRoom
} from './model.js';
import {
  clearDeviceData, createBackup, deletePhoto, listPhotos, loadProject,
  putPhoto, restoreBackup, saveProject
} from './storage.js';

const app = document.querySelector('#app');
const dialog = document.querySelector('#editor-dialog');
const dialogForm = document.querySelector('#editor-form');
const dialogBody = document.querySelector('#dialog-body');
const dialogTitle = document.querySelector('#dialog-title');
const toastNode = document.querySelector('#toast');
const installButton = document.querySelector('#install-button');
const escapeHtml = value => String(value ?? '').replace(/[&<>'"]/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' })[char]);
const uid = prefix => `${prefix}-${crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`}`;

let project;
let photos = [];
let currentView = 'home';
let selectedPanelId = null;
let dialogContext = null;
let installPrompt = null;
let toastTimer;
let photoUrls = [];

function toast(message, error = false) {
  clearTimeout(toastTimer);
  toastNode.textContent = message;
  toastNode.style.background = error ? '#8c3029' : '';
  toastNode.classList.add('show');
  toastTimer = setTimeout(() => toastNode.classList.remove('show'), 2800);
}

function optionList(items, selected, empty = 'None') {
  return `<option value="">${escapeHtml(empty)}</option>${items.map(item => `<option value="${escapeHtml(item.id)}" ${item.id === selected ? 'selected' : ''}>${escapeHtml(item.name)}</option>`).join('')}`;
}

async function persist(next, message) {
  project = next;
  try { await saveProject(project); }
  catch (error) { toast(error.message, true); throw error; }
  render();
  if (message) toast(message);
}

function viewHeader(eyebrow, title, copy, action = '') {
  return `<header class="page-head"><div><p class="eyebrow">${escapeHtml(eyebrow)}</p><h2>${escapeHtml(title)}</h2><p class="muted">${escapeHtml(copy)}</p></div>${action}</header>`;
}

function circuitName(id) { return project.circuits.find(item => item.id === id)?.name || 'Unassigned'; }
function panelName(id) { return project.panels.find(item => item.id === id)?.name || 'Unknown panel'; }
function boxName(id) { return project.boxes.find(item => item.id === id)?.name || 'Unknown end'; }
function roomName(id) { return project.rooms.find(item => item.id === id)?.name || 'Unassigned room'; }
function deviceName(id) { return project.devices.find(item => item.id === id)?.name || 'Unknown device'; }

function breakerLocationText(circuitId) {
  if (!circuitId) return 'No circuit assigned';
  const locations = breakerLocationsForCircuit(project, circuitId);
  return locations.length ? locations.map(location => `${location.panelName} · ${location.positions.join(' & ')}`).join(', ') : 'Breaker not linked';
}

function breakerLabel(breaker) {
  const names = breaker.circuitIds.map(circuitName);
  return breaker.label || names.join(' / ') || (breaker.feedsPanelId ? `Feeds ${panelName(breaker.feedsPanelId)}` : 'Spare');
}

function renderHome() {
  const linked = project.circuits.filter(circuit => circuit.breakerIds.length).length;
  const subpanels = project.panels.filter(panel => panel.parentPanelId).length;
  return `${viewHeader('Local home record', project.home.name, 'Your panel directory, circuit list, and field notes in one private map.', '<button class="primary" data-action="edit-home">Edit home</button>')}
    <section class="stat-grid">
      <article class="card stat"><strong>${project.circuits.length}</strong><span>documented circuits</span></article>
      <article class="card stat"><strong>${project.panels.length}</strong><span>panels · ${subpanels} subpanel${subpanels === 1 ? '' : 's'}</span></article>
      <article class="card stat"><strong>${linked}</strong><span>circuits linked to breakers</span></article>
      <article class="card stat"><strong>${project.devices.length}</strong><span>mapped devices in ${project.rooms.length} room${project.rooms.length === 1 ? '' : 's'}</span></article>
    </section>
    <section class="two-col">
      <article class="card">
        <div class="row"><div class="grow"><p class="eyebrow">Circuit directory</p><h3>Circuits</h3></div><button data-action="add-circuit">Add circuit</button></div>
        <div class="list">${project.circuits.length ? project.circuits.map(circuit => `<div class="list-item row"><div class="grow"><button class="link" data-action="edit-circuit" data-id="${circuit.id}">${escapeHtml(circuit.name)}</button><div class="small muted">${escapeHtml(circuit.areas || circuit.description || 'No rooms or equipment listed')}</div></div><span class="tag">${circuit.breakerIds.length ? `${circuit.breakerIds.length} breaker link${circuit.breakerIds.length === 1 ? '' : 's'}` : 'Unassigned'}</span></div>`).join('') : '<div class="empty">Add the circuits you want to identify, then place them in a panel.</div>'}</div>
      </article>
      <aside class="card privacy"><strong>Stored only on this device</strong><p class="small muted">There is no account, cloud database, or analytics. Use Backup to move or safeguard your map. Browser data can be lost if site storage is cleared.</p><button data-view-jump="backup">Open backup & storage</button></aside>
    </section>`;
}

function deviceRow(device) {
  const controlledNames = device.controlledDeviceIds.map(deviceName);
  const controlledBy = project.devices.filter(item => item.controlledDeviceIds.includes(device.id)).map(item => item.name);
  const section = device.section && device.section !== 'Whole device' ? ` · ${device.section}` : '';
  return `<div class="device-row">
    <div class="grow"><button class="link" data-action="edit-device" data-id="${device.id}">${escapeHtml(device.name)}</button><div class="small muted">${escapeHtml(device.type)}${escapeHtml(section)}</div></div>
    <div class="device-path"><span>${escapeHtml(circuitName(device.circuitId))}</span><strong>${escapeHtml(breakerLocationText(device.circuitId))}</strong></div>
    ${controlledNames.length ? `<div class="small relationship"><b>Controls:</b> ${escapeHtml(controlledNames.join(', '))}</div>` : ''}
    ${controlledBy.length ? `<div class="small relationship"><b>Controlled by:</b> ${escapeHtml(controlledBy.join(', '))}</div>` : ''}
  </div>`;
}

function roomCard(room) {
  const boxes = project.boxes.filter(box => (room ? box.roomId === room.id : !box.roomId));
  const title = room?.name || 'Unassigned boxes';
  const meta = room ? [room.floor, `${boxes.length} box${boxes.length === 1 ? '' : 'es'}`].filter(Boolean).join(' · ') : 'Assign these boxes to a room when ready';
  return `<article class="card room-card">
    <div class="row"><div class="grow"><p class="eyebrow">${room ? 'Room' : 'Needs a room'}</p><h3>${escapeHtml(title)}</h3><p class="small muted">${escapeHtml(meta)}</p></div>
    ${room ? `<button data-action="edit-room" data-id="${room.id}">Room details</button><button data-action="add-box" data-room-id="${room.id}">Add box</button>` : '<button data-action="add-box">Add box</button>'}</div>
    <div class="box-stack">${boxes.length ? boxes.map(box => {
      const devices = project.devices.filter(device => device.boxId === box.id);
      return `<section class="box-group"><div class="row box-heading"><div class="grow"><button class="link" data-action="edit-box" data-id="${box.id}">${escapeHtml(box.name)}</button><div class="small muted">${escapeHtml(box.location || 'Location not noted')} · ${devices.length} device${devices.length === 1 ? '' : 's'}</div></div><button data-action="add-device" data-box-id="${box.id}">Add device</button></div><div class="device-list">${devices.length ? devices.map(deviceRow).join('') : '<div class="small muted">No devices in this box yet.</div>'}</div></section>`;
    }).join('') : '<div class="empty">No boxes in this room yet.</div>'}</div>
  </article>`;
}

function renderRooms() {
  const cards = project.rooms.map(roomCard);
  if (project.boxes.some(box => !box.roomId)) cards.push(roomCard(null));
  return `${viewHeader('Room directory', 'Rooms, boxes & devices', 'Open a room to trace any switch, outlet, light, or other device to its circuit and breaker.', '<button class="primary" data-action="add-room">Add room</button><button data-action="add-box">Add box</button>')}
    <section class="room-grid">${cards.join('') || '<div class="empty">Add your first room, then add its physical boxes and devices.</div>'}</section>`;
}

function renderPanels() {
  if (!project.panels.length) return `${viewHeader('Breaker mapping', 'Panels', 'Add your main panel first, then create any subpanels.', '<button class="primary" data-action="add-panel">Add panel</button>')}<div class="empty">No panels yet.</div>`;
  if (!project.panels.some(panel => panel.id === selectedPanelId)) selectedPanelId = project.panels[0].id;
  const panel = project.panels.find(item => item.id === selectedPanelId);
  const slots = Array.from({ length: panel.spaces }, (_, index) => index + 1).map(position => {
    const breaker = breakerForPosition(panel, position);
    const isStart = breaker?.position === position;
    return `<button class="breaker-slot ${breaker ? 'occupied' : ''} ${breaker?.tandem ? 'tandem' : ''} ${breaker && !isStart ? 'continuation' : ''}" data-action="edit-breaker" data-position="${position}" data-breaker-id="${breaker?.id || ''}">
      <span class="number">${position}</span><span class="slot-copy"><b>${breaker ? escapeHtml(breakerLabel(breaker)) : 'Empty'}</b><small>${breaker ? `${breaker.ampRating || '— A'} · ${breaker.tandem ? 'tandem' : `${breaker.poles}-pole`}${isStart ? '' : ' · continued'}` : 'Tap to map breaker'}</small></span>
    </button>`;
  }).join('');
  return `${viewHeader('Breaker mapping', 'Panels & subpanels', 'Tap an empty position to add a breaker or an occupied position to edit it.', '<button class="primary" data-action="add-panel">Add panel</button>')}
    <div class="row panel-toolbar"><label class="grow">Panel<select id="panel-select">${project.panels.map(item => `<option value="${item.id}" ${item.id === panel.id ? 'selected' : ''}>${escapeHtml(item.name)}</option>`).join('')}</select></label><button data-action="edit-panel" data-id="${panel.id}">Panel details</button><button data-action="print">Print</button></div>
    <section class="two-col"><article class="card"><div class="row"><div class="grow"><p class="eyebrow">${panel.parentPanelId ? `Subpanel · fed from ${escapeHtml(panelName(panel.parentPanelId))}` : 'Main / standalone panel'}</p><h3>${escapeHtml(panel.name)}</h3><p class="small muted">${escapeHtml([panel.location, panel.manufacturer, panel.model].filter(Boolean).join(' · ') || 'Details not entered')}</p></div><span class="tag">${panel.spaces} positions</span></div><div class="panel-map" aria-label="${escapeHtml(panel.name)} breaker positions">${slots}</div></article>
    <aside class="card"><p class="eyebrow">Directory notes</p><h3>How slots work</h3><p class="small muted">Two- and three-pole breakers occupy the next same-side positions (for example 2, 4, and 6). Tandems share one numbered position and can hold two circuit links.</p><h3>Feeder relationship</h3><p class="small muted">Choose “Feeds subpanel” inside a breaker to connect a child panel to its upstream breaker.</p></aside></section>`;
}

function wiringDiagram() {
  if (!project.boxes.length) return '<div class="empty">Add boxes and cables to build the wiring diagram.</div>';
  const width = 720; const rowHeight = 105; const nodes = project.boxes.map((box, index) => ({ box, x: index % 2 ? 540 : 180, y: 55 + Math.floor(index / 2) * rowHeight }));
  const height = Math.max(130, Math.ceil(nodes.length / 2) * rowHeight);
  const edges = project.cables.map(cable => {
    const from = nodes.find(node => node.box.id === cable.fromBoxId); const to = nodes.find(node => node.box.id === cable.toBoxId);
    if (!from || !to) return '';
    const mx = (from.x + to.x) / 2; const my = (from.y + to.y) / 2;
    return `<line class="diagram-line ${cable.verified ? '' : 'unverified'}" x1="${from.x}" y1="${from.y}" x2="${to.x}" y2="${to.y}"/><text x="${mx}" y="${my - 8}" text-anchor="middle">${escapeHtml(cable.name)}</text>`;
  }).join('');
  const boxes = nodes.map(node => `<rect class="diagram-node" x="${node.x - 95}" y="${node.y - 24}" width="190" height="48" rx="10"/><text x="${node.x}" y="${node.y + 4}" text-anchor="middle">${escapeHtml(node.box.name)}</text>`).join('');
  return `<div class="card diagram"><svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Box and cable relationship diagram">${edges}${boxes}</svg><p class="small muted">Dashed cables are not marked as positively traced. Diagram is schematic and does not show physical routing.</p></div>`;
}

function renderWiring() {
  return `${viewHeader('Existing wiring', 'Boxes, cables & conductors', 'Record only what you observe. Conductor colors do not establish electrical function.', '<button class="primary" data-action="add-box">Add box</button><button data-action="add-cable">Add cable</button>')}${wiringDiagram()}
  <section class="two-col" style="margin-top:16px"><article class="card"><p class="eyebrow">Physical boxes</p><div class="list">${project.boxes.length ? project.boxes.map(box => `<div class="list-item row"><div class="grow"><button class="link" data-action="edit-box" data-id="${box.id}">${escapeHtml(box.name)}</button><div class="small muted">${escapeHtml(roomName(box.roomId))}${box.location ? ` · ${escapeHtml(box.location)}` : ''}</div></div><span class="tag">${project.devices.filter(device => device.boxId === box.id).length} devices · ${project.cables.filter(cable => cable.fromBoxId === box.id || cable.toBoxId === box.id).length} cables</span></div>`).join('') : '<div class="empty">No boxes entered.</div>'}</div></article>
  <article class="card"><p class="eyebrow">Cable paths</p><div class="list">${project.cables.length ? project.cables.map(cable => `<div class="list-item"><div class="row"><button class="link grow" data-action="edit-cable" data-id="${cable.id}">${escapeHtml(cable.name)}</button><span class="tag">${cable.verified ? 'Confirmed' : 'Unverified'}</span></div><div class="small muted">${escapeHtml(boxName(cable.fromBoxId))} ↔ ${escapeHtml(boxName(cable.toBoxId))}</div><div class="small muted">${cable.conductors.map(conductor => `${escapeHtml(conductor.color)}: ${escapeHtml(conductor.from || '?')} → ${escapeHtml(conductor.to || '?')}`).join(' · ')}</div></div>`).join('') : '<div class="empty">No cables entered.</div>'}</div></article></section>`;
}

function renderPhotos() {
  for (const url of photoUrls) URL.revokeObjectURL(url); photoUrls = [];
  const cards = photos.map(photo => { const url = URL.createObjectURL(photo.blob); photoUrls.push(url); return `<figure class="card photo"><img src="${url}" alt="${escapeHtml(photo.caption || photo.name || 'Electrical reference photo')}"><figcaption><p><strong>${escapeHtml(photo.caption || photo.name || 'Reference photo')}</strong></p><p class="small muted">Linked to ${escapeHtml(photo.entityType || 'home')} · stored locally</p><button class="danger" data-action="delete-photo" data-id="${photo.id}">Delete photo</button></figcaption></figure>`; }).join('');
  return `${viewHeader('Local attachments', 'Reference photos', 'Images stay in this browser and are included only when you export a backup.')}
    <form id="photo-form" class="card form-grid"><label>Photo<input id="photo-file" type="file" accept="image/*" capture="environment" required></label><label>Caption<input id="photo-caption" placeholder="Main panel directory"></label><label>Link type<select id="photo-type"><option value="home">Home</option><option value="room">Room</option><option value="panel">Panel</option><option value="circuit">Circuit</option><option value="box">Box</option><option value="device">Device</option><option value="cable">Cable</option></select></label><label>Link record<select id="photo-entity"><option value="${project.home.id}">${escapeHtml(project.home.name)}</option></select></label><div class="field-wide"><button class="primary" type="submit">Save photo on this device</button></div></form>
    <section class="photo-grid" style="margin-top:16px">${cards || '<div class="empty">No photos attached yet.</div>'}</section>`;
}

function renderBackup() {
  return `${viewHeader('Storage & portability', 'Backup and restore', 'Create a backup before clearing browser data or moving to another phone.')}
    <section class="two-col"><article class="card"><p class="eyebrow">Backup</p><h3>Download the complete local map</h3><p class="small muted">The JSON file includes panels, circuits, wiring records, notes, and full photo data. Treat it like a private house record.</p><button class="primary" data-action="download-backup">Download backup</button></article>
    <article class="card"><p class="eyebrow">Restore</p><h3>Replace this device's map</h3><p class="small muted">The file is validated before any existing record is replaced.</p><label>Choose backup file<input id="restore-file" type="file" accept="application/json,.json"></label></article></section>
    <section class="card" style="margin-top:16px"><p class="eyebrow">Device storage</p><h3>Ask the browser to protect this app's storage</h3><p class="small muted">Persistent storage reduces the chance that the browser automatically removes local data when space is low. It does not replace a downloaded backup.</p><button data-action="persist-storage">Request persistent storage</button></section>
    <section class="card" style="margin-top:16px"><p class="eyebrow">Danger zone</p><h3>Erase this device's circuit map</h3><p class="small muted">This permanently removes the project and its local photos from this browser.</p><button class="danger" data-action="reset-data">Erase local data</button></section>`;
}

function render() {
  document.querySelector('#home-name').textContent = project.home.name;
  document.querySelectorAll('.bottom-nav button').forEach(button => button.classList.toggle('active', button.dataset.view === currentView));
  app.innerHTML = ({ home: renderHome, rooms: renderRooms, panels: renderPanels, wiring: renderWiring, photos: renderPhotos, backup: renderBackup })[currentView]();
  if (currentView === 'photos') bindPhotoForm();
}

function field(label, name, value = '', options = {}) {
  const { type = 'text', wide = false, placeholder = '', min = '', max = '' } = options;
  const control = type === 'textarea' ? `<textarea name="${name}" placeholder="${escapeHtml(placeholder)}">${escapeHtml(value)}</textarea>` : `<input name="${name}" type="${type}" value="${escapeHtml(value)}" placeholder="${escapeHtml(placeholder)}" ${min !== '' ? `min="${min}"` : ''} ${max !== '' ? `max="${max}"` : ''}>`;
  return `<label class="${wide ? 'field-wide' : ''}">${escapeHtml(label)}${control}</label>`;
}

function showDialog(kind, title, body, context = {}) {
  dialogContext = { kind, ...context }; dialogTitle.textContent = title; dialogBody.innerHTML = `<div class="form-grid">${body}</div>`;
  dialogForm.querySelector('button[type="submit"]').disabled = false;
  dialog.showModal();
}

function openHomeEditor() {
  showDialog('home', 'Home details', `${field('Home name', 'name', project.home.name)}${field('Address or location (optional)', 'address', project.home.address)}${field('Notes', 'notes', project.home.notes, { type: 'textarea', wide: true })}`);
}

function openCircuitEditor(circuitId) {
  const circuit = project.circuits.find(item => item.id === circuitId);
  showDialog('circuit', circuit ? 'Edit circuit' : 'Add circuit', `${field('Circuit name', 'name', circuit?.name, { placeholder: 'Kitchen receptacles' })}${field('Voltage', 'voltage', circuit?.voltage || '120 V')}${field('Rooms / areas', 'areas', circuit?.areas, { wide: true })}${field('Cable / conductor notes', 'wire', circuit?.wire)}${field('Description', 'description', circuit?.description, { type: 'textarea', wide: true })}${field('Field notes', 'notes', circuit?.notes, { type: 'textarea', wide: true })}${circuit ? '<div class="field-wide"><button type="button" class="danger" data-action="delete-circuit" data-id="' + circuit.id + '">Delete circuit</button></div>' : ''}`, { circuitId });
}

function openPanelEditor(panelId) {
  const panel = project.panels.find(item => item.id === panelId);
  const parentOptions = project.panels.filter(item => item.id !== panelId);
  showDialog('panel', panel ? 'Panel details' : 'Add panel', `${field('Panel name', 'name', panel?.name, { placeholder: 'Main panel' })}${field('Numbered positions', 'spaces', panel?.spaces || 20, { type: 'number', min: 2, max: 84 })}${field('Location', 'location', panel?.location)}${field('Main rating', 'mainRating', panel?.mainRating, { placeholder: '200 A' })}${field('Manufacturer', 'manufacturer', panel?.manufacturer)}${field('Model / series', 'model', panel?.model)}<label>Parent panel<select name="parentPanelId">${optionList(parentOptions, panel?.parentPanelId, 'Main / standalone')}</select></label>${field('Notes', 'notes', panel?.notes, { type: 'textarea', wide: true })}${panel ? `<div class="field-wide"><button type="button" class="danger" data-action="delete-panel" data-id="${panel.id}">Delete panel</button></div>` : ''}`, { panelId });
}

function openBreakerEditor(position, breakerId) {
  const panel = project.panels.find(item => item.id === selectedPanelId); const breaker = panel.breakers.find(item => item.id === breakerId);
  const childPanels = project.panels.filter(item => item.id !== panel.id && (!item.parentPanelId || item.parentPanelId === panel.id));
  const selectedType = breaker?.tandem ? 'tandem' : breaker?.poles === 2 ? 'double' : breaker?.poles === 3 ? 'triple' : 'single';
  showDialog('breaker', breaker ? 'Edit breaker' : `Add breaker at ${position}`, `${field('Starting position', 'position', breaker?.position || position, { type: 'number', min: 1, max: panel.spaces })}<fieldset class="field-wide breaker-type-choices"><legend>Breaker type</legend>
    <label class="breaker-type-card"><input type="radio" name="breakerType" value="single" ${selectedType === 'single' ? 'checked' : ''}><span><b>Single</b><small>One standard position</small></span></label>
    <label class="breaker-type-card"><input type="radio" name="breakerType" value="tandem" ${selectedType === 'tandem' ? 'checked' : ''}><span><b>Tandem</b><small>Two circuits in one position</small></span></label>
    <label class="breaker-type-card"><input type="radio" name="breakerType" value="double" ${selectedType === 'double' ? 'checked' : ''}><span><b>2-pole</b><small>Two same-column positions</small></span></label>
    <label class="breaker-type-card"><input type="radio" name="breakerType" value="triple" ${selectedType === 'triple' ? 'checked' : ''}><span><b>3-pole</b><small>Three same-column positions</small></span></label>
  </fieldset><div id="breaker-position-preview" class="field-wide breaker-preview" role="status"></div>${field('Amp rating', 'ampRating', breaker?.ampRating, { placeholder: '20 A' })}${field('Directory label', 'label', breaker?.label)}<label>Circuit A<select name="circuitA">${optionList(project.circuits, breaker?.circuitIds[0], 'Unassigned / spare')}</select></label><label>Circuit B (tandem only)<select name="circuitB">${optionList(project.circuits, breaker?.circuitIds[1], 'None')}</select></label><label>Feeds subpanel<select name="feedsPanelId">${optionList(childPanels, breaker?.feedsPanelId, 'No subpanel')}</select></label>${field('Manufacturer / series', 'manufacturer', breaker?.manufacturer)}${field('Notes', 'notes', breaker?.notes, { type: 'textarea', wide: true })}${breaker ? `<div class="field-wide"><button type="button" class="danger" data-action="delete-breaker" data-id="${breaker.id}">Delete breaker</button></div>` : ''}`, { panelId: panel.id, breakerId: breaker?.id });
  dialogForm.querySelector('[name="position"]').addEventListener('input', updateBreakerPreview);
  dialogForm.querySelectorAll('[name="breakerType"]').forEach(input => input.addEventListener('change', updateBreakerPreview));
  updateBreakerPreview();
}

function updateBreakerPreview() {
  if (dialogContext?.kind !== 'breaker') return;
  const panel = project.panels.find(item => item.id === dialogContext.panelId);
  const position = Number(dialogForm.querySelector('[name="position"]')?.value);
  const type = dialogForm.querySelector('[name="breakerType"]:checked')?.value || 'single';
  const poles = type === 'double' ? 2 : type === 'triple' ? 3 : 1;
  const positions = Array.from({ length: poles }, (_, index) => position + index * 2);
  const preview = dialogForm.querySelector('#breaker-position-preview');
  const submit = dialogForm.querySelector('button[type="submit"]');
  const circuitB = dialogForm.querySelector('[name="circuitB"]');
  if (circuitB) circuitB.disabled = type !== 'tandem';
  const invalid = !Number.isInteger(position) || position < 1 || positions.some(value => value > panel.spaces);
  preview.classList.toggle('invalid', invalid);
  submit.disabled = invalid;
  if (!Number.isInteger(position) || position < 1) preview.textContent = 'Choose a valid starting position.';
  else if (invalid) preview.textContent = `Cannot use positions ${positions.join(' and ')}; this panel ends at ${panel.spaces}.`;
  else preview.textContent = `${positions.length === 1 ? 'Uses position' : 'Uses positions'} ${positions.join(' and ')}${type === 'tandem' ? ' (two half-size circuits share it)' : ''}.`;
}

function openBoxEditor(boxId) {
  const box = project.boxes.find(item => item.id === boxId);
  const roomId = box?.roomId || dialogContext?.roomId || null;
  showDialog('box', box ? 'Edit physical box' : 'Add physical box', `${field('Box name', 'name', box?.name, { placeholder: 'Kitchen entry 3-gang' })}<label>Room<select name="roomId">${optionList(project.rooms, roomId, 'Unassigned room')}</select></label>${field('Location in room', 'location', box?.location, { placeholder: 'Wall beside back door' })}${field('Box, splice, or wiring notes', 'notes', box?.notes, { type: 'textarea', wide: true })}${box ? `<div class="field-wide"><button type="button" class="danger" data-action="delete-box" data-id="${box.id}">Delete box and contained devices</button></div>` : ''}`, { boxId, roomId });
}

function openRoomEditor(roomId) {
  const room = project.rooms.find(item => item.id === roomId);
  showDialog('room', room ? 'Room details' : 'Add room', `${field('Room name', 'name', room?.name, { placeholder: 'Kitchen' })}${field('Floor / level', 'floor', room?.floor, { placeholder: 'First floor' })}${field('Notes', 'notes', room?.notes, { type: 'textarea', wide: true })}${room ? `<div class="field-wide"><button type="button" class="danger" data-action="delete-room" data-id="${room.id}">Delete room</button><p class="small muted">Its boxes and devices will remain under Unassigned boxes.</p></div>` : ''}`, { roomId });
}

function openDeviceEditor(deviceId, boxId) {
  const device = project.devices.find(item => item.id === deviceId);
  const selectedBoxId = device?.boxId || boxId;
  const types = ['Switch', 'Dimmer', 'Receptacle', 'Light fixture', 'Fan', 'Smart device', 'Appliance', 'Other'];
  const sections = ['Whole device', 'Top', 'Bottom'];
  const candidates = project.devices.filter(item => item.id !== deviceId);
  const controls = candidates.length ? candidates.map(item => `<label class="check-row"><input type="checkbox" name="controlledDeviceIds" value="${item.id}" ${device?.controlledDeviceIds.includes(item.id) ? 'checked' : ''}><span>${escapeHtml(item.name)} <small>${escapeHtml(boxName(item.boxId))}</small></span></label>`).join('') : '<p class="small muted">Add another device before creating a control link.</p>';
  showDialog('device', device ? 'Edit device' : 'Add device', `${field('Device name', 'name', device?.name, { placeholder: 'Island pendant switch' })}<label>Type<select name="type">${types.map(type => `<option ${type === device?.type ? 'selected' : ''}>${type}</option>`).join('')}</select></label><label>Physical box<select name="boxId">${optionList(project.boxes, selectedBoxId, 'Choose a box')}</select></label><label>Receptacle section<select name="section">${sections.map(section => `<option ${section === (device?.section || 'Whole device') ? 'selected' : ''}>${section}</option>`).join('')}</select></label><label>Related circuit<select name="circuitId">${optionList(project.circuits, device?.circuitId, 'Unassigned')}</select></label><fieldset class="field-wide control-links"><legend>Devices this switch controls</legend>${controls}</fieldset>${field('Device, terminal, or function notes', 'notes', device?.notes, { type: 'textarea', wide: true })}${device ? `<div class="field-wide"><button type="button" class="danger" data-action="delete-device" data-id="${device.id}">Delete device</button></div>` : ''}`, { deviceId, boxId: selectedBoxId });
}

function openCableEditor(cableId) {
  const cable = project.cables.find(item => item.id === cableId); const conductors = cable?.conductors || [];
  const colors = ['Black', 'White', 'Red', 'Bare / Ground'];
  const conductorFields = colors.map((color, index) => { const conductor = conductors.find(item => item.color === color) || {}; return `<div class="field-wide card"><strong>${color}</strong><div class="form-grid">${field('Termination at start', `from${index}`, conductor.from)}${field('Termination at end', `to${index}`, conductor.to)}</div></div>`; }).join('');
  showDialog('cable', cable ? 'Edit cable' : 'Add cable', `${field('Cable label', 'name', cable?.name, { placeholder: 'Cable 1' })}${field('Cable type / jacket', 'cableType', cable?.cableType || '14/2 or 12/2')}<label>Start box<select name="fromBoxId">${optionList(project.boxes, cable?.fromBoxId, 'Unknown start')}</select></label><label>End box<select name="toBoxId">${optionList(project.boxes, cable?.toBoxId, 'Unknown end')}</select></label><label>Related circuit<select name="circuitId">${optionList(project.circuits, cable?.circuitId, 'Unassigned')}</select></label><label>Trace status<select name="verified"><option value="false" ${!cable?.verified ? 'selected' : ''}>Unverified</option><option value="true" ${cable?.verified ? 'selected' : ''}>Both ends positively traced</option></select></label>${conductorFields}${field('Tracing notes', 'notes', cable?.notes, { type: 'textarea', wide: true })}${cable ? `<div class="field-wide"><button type="button" class="danger" data-action="delete-cable" data-id="${cable.id}">Delete cable</button></div>` : ''}`, { cableId });
}

async function submitDialog(event) {
  event.preventDefault(); const formData = new FormData(dialogForm); const data = Object.fromEntries(formData); const context = dialogContext;
  try {
    if (context.kind === 'home') {
      const next = structuredClone(project); Object.assign(next.home, { name: data.name.trim() || 'My Home', address: data.address.trim(), notes: data.notes.trim() }); await persist(next, 'Home details saved.');
    } else if (context.kind === 'circuit') {
      const values = { name: data.name, voltage: data.voltage, areas: data.areas, wire: data.wire, description: data.description, notes: data.notes };
      await persist(context.circuitId ? updateCircuit(project, context.circuitId, values) : addCircuit(project, values), 'Circuit saved.');
    } else if (context.kind === 'panel') {
      const values = { name: data.name, spaces: Number(data.spaces), location: data.location, mainRating: data.mainRating, manufacturer: data.manufacturer, model: data.model, parentPanelId: data.parentPanelId || null, notes: data.notes };
      if (context.panelId) {
        let next = updatePanel(project, context.panelId, values); const target = next.panels.find(item => item.id === context.panelId); target.parentPanelId = values.parentPanelId; await persist(next, 'Panel saved.');
      } else { const next = addPanel(project, values); selectedPanelId = next.panels.at(-1).id; await persist(next, 'Panel added.'); }
    } else if (context.kind === 'breaker') {
      const types = { single: { poles: 1, tandem: false }, tandem: { poles: 1, tandem: true }, double: { poles: 2, tandem: false }, triple: { poles: 3, tandem: false } };
      const type = types[data.breakerType]; const circuitIds = [data.circuitA, ...(type.tandem ? [data.circuitB] : [])].filter(Boolean);
      await persist(placeBreaker(project, context.panelId, { id: context.breakerId, position: Number(data.position), ...type, circuitIds, feedsPanelId: data.feedsPanelId || null, ampRating: data.ampRating, label: data.label, manufacturer: data.manufacturer, notes: data.notes }), 'Breaker map saved.');
    } else if (context.kind === 'box') {
      const values = { name: data.name, location: data.location, roomId: data.roomId || null, notes: data.notes };
      await persist(context.boxId ? updateBox(project, context.boxId, values) : addBox(project, values), 'Box saved.');
    } else if (context.kind === 'room') {
      const values = { name: data.name, floor: data.floor, notes: data.notes };
      await persist(context.roomId ? updateRoom(project, context.roomId, values) : addRoom(project, values), 'Room saved.');
    } else if (context.kind === 'device') {
      const values = { name: data.name, type: data.type, boxId: data.boxId, section: data.section, circuitId: data.circuitId || null, controlledDeviceIds: formData.getAll('controlledDeviceIds'), notes: data.notes };
      await persist(context.deviceId ? updateDevice(project, context.deviceId, values) : addDevice(project, values), 'Device saved.');
    } else if (context.kind === 'cable') {
      if (data.fromBoxId && data.fromBoxId === data.toBoxId) throw new Error('Choose different boxes for the cable ends.');
      const colors = ['Black', 'White', 'Red', 'Bare / Ground']; const conductors = colors.map((color, index) => ({ color, from: data[`from${index}`] || '', to: data[`to${index}`] || '' })).filter(item => item.color !== 'Red' || item.from || item.to || /\/3/.test(data.cableType));
      const values = { name: data.name, cableType: data.cableType, fromBoxId: data.fromBoxId || null, toBoxId: data.toBoxId || null, circuitId: data.circuitId || null, verified: data.verified === 'true', conductors, notes: data.notes };
      await persist(context.cableId ? updateCable(project, context.cableId, values) : addCable(project, values), 'Cable saved.');
    }
    dialog.close();
  } catch (error) { toast(error.message, true); }
}

function updatePhotoEntityOptions() {
  const type = document.querySelector('#photo-type').value; const select = document.querySelector('#photo-entity');
  const records = type === 'home' ? [project.home] : type === 'room' ? project.rooms : type === 'panel' ? project.panels : type === 'circuit' ? project.circuits : type === 'box' ? project.boxes : type === 'device' ? project.devices : project.cables;
  select.innerHTML = records.length ? records.map(record => `<option value="${record.id}">${escapeHtml(record.name)}</option>`).join('') : '<option value="">No records available</option>';
}

function bindPhotoForm() {
  document.querySelector('#photo-type')?.addEventListener('change', updatePhotoEntityOptions);
  document.querySelector('#photo-form')?.addEventListener('submit', async event => {
    event.preventDefault(); const file = document.querySelector('#photo-file').files[0]; if (!file) return;
    if (!file.type.startsWith('image/')) return toast('Choose an image file.', true);
    try {
      const record = { id: uid('photo'), name: file.name, type: file.type, caption: document.querySelector('#photo-caption').value.trim(), entityType: document.querySelector('#photo-type').value, entityId: document.querySelector('#photo-entity').value || project.home.id, createdAt: new Date().toISOString(), blob: file };
      await putPhoto(record); photos = await listPhotos(); render(); toast('Photo saved locally.');
    } catch (error) { toast(error.message, true); }
  });
}

document.addEventListener('click', async event => {
  const nav = event.target.closest('[data-view], [data-view-jump]');
  if (nav) { currentView = nav.dataset.view || nav.dataset.viewJump; render(); app.focus(); return; }
  const button = event.target.closest('[data-action]'); if (!button) return;
  const { action, id } = button.dataset;
  if (action === 'close-dialog') return dialog.close();
  if (action === 'edit-home') return openHomeEditor();
  if (action === 'add-circuit') return openCircuitEditor();
  if (action === 'edit-circuit') return openCircuitEditor(id);
  if (action === 'add-panel') return openPanelEditor();
  if (action === 'edit-panel') return openPanelEditor(id);
  if (action === 'edit-breaker') return openBreakerEditor(Number(button.dataset.position), button.dataset.breakerId);
  if (action === 'add-room') return openRoomEditor();
  if (action === 'edit-room') return openRoomEditor(id);
  if (action === 'add-box') { dialogContext = { roomId: button.dataset.roomId || null }; return openBoxEditor(); }
  if (action === 'edit-box') return openBoxEditor(id);
  if (action === 'add-device') return openDeviceEditor(null, button.dataset.boxId);
  if (action === 'edit-device') return openDeviceEditor(id);
  if (action === 'add-cable') return openCableEditor();
  if (action === 'edit-cable') return openCableEditor(id);
  if (action === 'print') return window.print();
  try {
    if (action === 'delete-circuit' && confirm('Delete this circuit? Breaker links will be cleared.')) { await persist(deleteCircuit(project, id), 'Circuit deleted.'); dialog.close(); }
    if (action === 'delete-panel' && confirm('Delete this panel and its breakers? Child panels will become standalone.')) { await persist(deletePanel(project, id), 'Panel deleted.'); selectedPanelId = project.panels[0]?.id; dialog.close(); }
    if (action === 'delete-breaker' && confirm('Delete this breaker mapping?')) { await persist(deleteBreaker(project, dialogContext.panelId, id), 'Breaker deleted.'); dialog.close(); }
    if (action === 'delete-room' && confirm('Delete this room? Its boxes and devices will remain unassigned.')) { await persist(deleteRoom(project, id), 'Room deleted.'); dialog.close(); }
    if (action === 'delete-box' && confirm('Delete this box, its devices, and every cable connected to it?')) { await persist(deleteBox(project, id), 'Box deleted.'); dialog.close(); }
    if (action === 'delete-device' && confirm('Delete this device? Control links to it will be cleared.')) { await persist(deleteDevice(project, id), 'Device deleted.'); dialog.close(); }
    if (action === 'delete-cable' && confirm('Delete this cable and its conductor records?')) { await persist(deleteCable(project, id), 'Cable deleted.'); dialog.close(); }
    if (action === 'delete-photo' && confirm('Delete this local photo?')) { await deletePhoto(id); photos = await listPhotos(); render(); toast('Photo deleted.'); }
    if (action === 'download-backup') {
      const backup = await createBackup(project); const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' }); const url = URL.createObjectURL(blob); const link = document.createElement('a'); link.href = url; link.download = `${project.home.name.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase() || 'home'}-circuit-backup.json`; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); toast('Backup downloaded.');
    }
    if (action === 'persist-storage') {
      if (!navigator.storage?.persist) throw new Error('Persistent storage is not supported in this browser.');
      const granted = await navigator.storage.persist(); toast(granted ? 'Persistent storage is enabled.' : 'The browser did not grant persistent storage.', !granted);
    }
    if (action === 'reset-data' && confirm('Erase this project and every local photo from this browser? This cannot be undone.')) { await clearDeviceData(); project = createProject('My Home'); photos = []; await saveProject(project); currentView = 'home'; render(); toast('Local data erased.'); }
  } catch (error) { toast(error.message || 'That action failed.', true); }
});

document.addEventListener('change', async event => {
  if (event.target.id === 'panel-select') { selectedPanelId = event.target.value; render(); }
  if (event.target.id === 'restore-file' && event.target.files[0]) {
    const file = event.target.files[0];
    if (!confirm('Replace this device\'s current map with the selected backup?')) { event.target.value = ''; return; }
    try { project = await restoreBackup(await file.text()); photos = await listPhotos(); selectedPanelId = project.panels[0]?.id; render(); toast('Backup restored.'); }
    catch (error) { toast(error.message, true); event.target.value = ''; }
  }
});

dialogForm.addEventListener('submit', submitDialog);
window.addEventListener('beforeinstallprompt', event => { event.preventDefault(); installPrompt = event; installButton.classList.remove('hidden'); });
installButton.addEventListener('click', async () => { if (!installPrompt) return; installPrompt.prompt(); await installPrompt.userChoice; installPrompt = null; installButton.classList.add('hidden'); });
window.addEventListener('appinstalled', () => { installPrompt = null; installButton.classList.add('hidden'); toast('Home Circuit Mapper installed.'); });

async function start() {
  try { project = await loadProject() || createProject('My Home'); await saveProject(project); photos = await listPhotos(); }
  catch (error) { project = createProject('My Home'); toast(`Local storage problem: ${error.message}`, true); }
  render();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => toast('Offline mode could not be enabled.', true));
}

start();
