export const SCHEMA_VERSION = 3;

const copy = value => structuredClone(value);
const id = prefix => `${prefix}-${globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`}`;
const text = value => String(value ?? '').trim();

export function createProject(name = 'My Home') {
  const now = new Date().toISOString();
  return {
    schemaVersion: SCHEMA_VERSION,
    home: { id: id('home'), name: text(name) || 'My Home', address: '', notes: '', createdAt: now, updatedAt: now },
    panels: [], circuits: [], rooms: [], boxes: [], devices: [], cables: []
  };
}

export function migrateProject(project) {
  if (!project || typeof project !== 'object') throw new Error('Invalid project: Project must be an object.');
  const next = copy(project);
  if (next.schemaVersion === SCHEMA_VERSION) {
    const validation = validateProject(next);
    if (!validation.ok) throw new Error(`Invalid project: ${validation.errors[0]}`);
    return next;
  }
  if (next.schemaVersion !== 2) throw new Error('Unsupported project schema.');
  next.schemaVersion = SCHEMA_VERSION;
  next.rooms = [];
  next.devices = [];
  next.boxes = (next.boxes || []).map(box => {
    const legacyType = text(box.type);
    if (legacyType || box.circuitId) {
      next.devices.push({
        id: id('device'), boxId: box.id, name: text(box.name) || 'Device',
        type: legacyType || 'Unknown', section: 'Whole device', circuitId: box.circuitId || null,
        controlledDeviceIds: [], notes: text(box.notes)
      });
    }
    return { id: box.id, name: text(box.name) || 'Box', location: text(box.location), roomId: null, notes: text(box.notes) };
  });
  const validation = validateProject(next);
  if (!validation.ok) throw new Error(`Invalid project: ${validation.errors[0]}`);
  return next;
}

function touch(project) {
  project.home.updatedAt = new Date().toISOString();
  return project;
}

function requireProject(project) {
  const result = validateProject(project);
  if (!result.ok) throw new Error(`Invalid project: ${result.errors[0]}`);
}

export function occupiedPositions(breaker) {
  const poles = Number(breaker.poles) || 1;
  return Array.from({ length: poles }, (_, index) => Number(breaker.position) + index * 2);
}

export function addPanel(project, input = {}) {
  requireProject(project);
  const next = copy(project);
  const spaces = Number(input.spaces ?? 20);
  if (!Number.isInteger(spaces) || spaces < 2 || spaces > 84) throw new Error('Panel capacity must be between 2 and 84 positions.');
  if (input.parentPanelId && !next.panels.some(panel => panel.id === input.parentPanelId)) throw new Error('Parent panel was not found.');
  next.panels.push({
    id: id('panel'), name: text(input.name) || `Panel ${next.panels.length + 1}`,
    location: text(input.location), manufacturer: text(input.manufacturer), model: text(input.model),
    mainRating: text(input.mainRating), spaces, parentPanelId: input.parentPanelId || null,
    feederBreakerId: null, notes: text(input.notes), breakers: []
  });
  return touch(next);
}

export function updatePanel(project, panelId, changes = {}) {
  const next = copy(project);
  const panel = next.panels.find(item => item.id === panelId);
  if (!panel) throw new Error('Panel was not found.');
  if (changes.spaces !== undefined) {
    const spaces = Number(changes.spaces);
    if (!Number.isInteger(spaces) || spaces < 2 || spaces > 84) throw new Error('Panel capacity must be between 2 and 84 positions.');
    if (panel.breakers.some(breaker => occupiedPositions(breaker).some(position => position > spaces))) throw new Error('Remove breakers outside the new capacity first.');
    panel.spaces = spaces;
  }
  for (const key of ['name', 'location', 'manufacturer', 'model', 'mainRating', 'notes']) if (changes[key] !== undefined) panel[key] = text(changes[key]);
  return touch(next);
}

export function deletePanel(project, panelId) {
  const next = copy(project);
  const panel = next.panels.find(item => item.id === panelId);
  if (!panel) return next;
  for (const breaker of panel.breakers) for (const circuitId of breaker.circuitIds) {
    const circuit = next.circuits.find(item => item.id === circuitId);
    if (circuit) circuit.breakerIds = circuit.breakerIds.filter(value => value !== breaker.id);
  }
  next.panels = next.panels.filter(item => item.id !== panelId);
  for (const remaining of next.panels) for (const breaker of remaining.breakers) if (breaker.feedsPanelId === panelId) breaker.feedsPanelId = null;
  for (const child of next.panels) if (child.parentPanelId === panelId) {
    child.parentPanelId = null;
    child.feederBreakerId = null;
  }
  return touch(next);
}

export function addCircuit(project, input = {}) {
  requireProject(project);
  const next = copy(project);
  next.circuits.push({
    id: id('circuit'), name: text(input.name) || `Circuit ${next.circuits.length + 1}`,
    description: text(input.description), areas: text(input.areas), wire: text(input.wire),
    voltage: text(input.voltage) || '120 V', notes: text(input.notes), breakerIds: []
  });
  return touch(next);
}

export function updateCircuit(project, circuitId, changes = {}) {
  const next = copy(project);
  const circuit = next.circuits.find(item => item.id === circuitId);
  if (!circuit) throw new Error('Circuit was not found.');
  for (const key of ['name', 'description', 'areas', 'wire', 'voltage', 'notes']) if (changes[key] !== undefined) circuit[key] = text(changes[key]);
  return touch(next);
}

export function deleteCircuit(project, circuitId) {
  const next = copy(project);
  next.circuits = next.circuits.filter(item => item.id !== circuitId);
  for (const panel of next.panels) for (const breaker of panel.breakers) breaker.circuitIds = breaker.circuitIds.filter(value => value !== circuitId);
  for (const cable of next.cables) if (cable.circuitId === circuitId) cable.circuitId = null;
  for (const device of next.devices) if (device.circuitId === circuitId) device.circuitId = null;
  return touch(next);
}

export function placeBreaker(project, panelId, input = {}) {
  requireProject(project);
  const next = copy(project);
  const panel = next.panels.find(item => item.id === panelId);
  if (!panel) throw new Error('Panel was not found.');
  const position = Number(input.position);
  const poles = Number(input.poles ?? 1);
  const tandem = Boolean(input.tandem);
  if (!Number.isInteger(position) || position < 1 || position > panel.spaces) throw new Error('Breaker position is outside panel capacity.');
  if (![1, 2, 3].includes(poles)) throw new Error('Breaker poles must be 1, 2, or 3.');
  if (tandem && poles !== 1) throw new Error('A tandem breaker must be single-pole.');
  const circuitIds = [...new Set((input.circuitIds || []).filter(Boolean))];
  if (circuitIds.some(circuitId => !next.circuits.some(circuit => circuit.id === circuitId))) throw new Error('A linked circuit was not found.');
  if (tandem && circuitIds.length > 2) throw new Error('A tandem breaker can link at most two circuits.');
  if (!tandem && circuitIds.length > 1) throw new Error('This breaker can link one circuit.');
  const candidate = {
    id: input.id || id('breaker'), position, poles, tandem, circuitIds,
    label: text(input.label), ampRating: text(input.ampRating), manufacturer: text(input.manufacturer),
    notes: text(input.notes), feedsPanelId: input.feedsPanelId || null
  };
  const positions = occupiedPositions(candidate);
  if (positions.some(value => value > panel.spaces)) throw new Error('Breaker exceeds panel capacity.');
  const existing = panel.breakers.find(item => item.id === candidate.id);
  const occupied = new Set(panel.breakers.filter(item => item.id !== candidate.id).flatMap(occupiedPositions));
  if (positions.some(value => occupied.has(value))) throw new Error('A breaker position is already occupied.');
  if (candidate.feedsPanelId) {
    const child = next.panels.find(item => item.id === candidate.feedsPanelId);
    if (!child || child.id === panelId) throw new Error('Fed subpanel was not found.');
    if (child.parentPanelId && child.parentPanelId !== panelId) throw new Error('Subpanel belongs to a different parent panel.');
    for (const other of next.panels) if (other.feederBreakerId === candidate.id && other.id !== child.id) other.feederBreakerId = null;
    child.parentPanelId = panelId;
    child.feederBreakerId = candidate.id;
  }
  if (existing?.feedsPanelId && existing.feedsPanelId !== candidate.feedsPanelId) {
    const oldChild = next.panels.find(item => item.id === existing.feedsPanelId);
    if (oldChild?.feederBreakerId === candidate.id) oldChild.feederBreakerId = null;
  }
  for (const circuit of next.circuits) circuit.breakerIds = circuit.breakerIds.filter(value => value !== candidate.id);
  for (const circuitId of circuitIds) next.circuits.find(item => item.id === circuitId).breakerIds.push(candidate.id);
  if (existing) Object.assign(existing, candidate);
  else panel.breakers.push(candidate);
  panel.breakers.sort((a, b) => a.position - b.position);
  return touch(next);
}

export function deleteBreaker(project, panelId, breakerId) {
  const next = copy(project);
  const panel = next.panels.find(item => item.id === panelId);
  if (!panel) return next;
  panel.breakers = panel.breakers.filter(item => item.id !== breakerId);
  for (const circuit of next.circuits) circuit.breakerIds = circuit.breakerIds.filter(value => value !== breakerId);
  for (const child of next.panels) if (child.feederBreakerId === breakerId) child.feederBreakerId = null;
  return touch(next);
}

export function addBox(project, input = {}) {
  const next = copy(project);
  if (input.roomId && !next.rooms.some(room => room.id === input.roomId)) throw new Error('Room was not found.');
  next.boxes.push({ id: id('box'), name: text(input.name) || `Box ${next.boxes.length + 1}`, location: text(input.location), roomId: input.roomId || null, notes: text(input.notes) });
  return touch(next);
}

export function updateBox(project, boxId, changes = {}) {
  const next = copy(project);
  const box = next.boxes.find(item => item.id === boxId);
  if (!box) throw new Error('Box was not found.');
  for (const key of ['name', 'location', 'notes']) if (changes[key] !== undefined) box[key] = text(changes[key]);
  if (changes.roomId !== undefined) {
    if (changes.roomId && !next.rooms.some(room => room.id === changes.roomId)) throw new Error('Room was not found.');
    box.roomId = changes.roomId || null;
  }
  return touch(next);
}

export function deleteBox(project, boxId) {
  const next = copy(project);
  const removedDeviceIds = new Set(next.devices.filter(device => device.boxId === boxId).map(device => device.id));
  next.boxes = next.boxes.filter(item => item.id !== boxId);
  next.devices = next.devices.filter(device => !removedDeviceIds.has(device.id));
  for (const device of next.devices) device.controlledDeviceIds = device.controlledDeviceIds.filter(value => !removedDeviceIds.has(value));
  next.cables = next.cables.filter(item => item.fromBoxId !== boxId && item.toBoxId !== boxId);
  return touch(next);
}

export function addRoom(project, input = {}) {
  const next = copy(project);
  next.rooms.push({ id: id('room'), name: text(input.name) || `Room ${next.rooms.length + 1}`, floor: text(input.floor), notes: text(input.notes) });
  return touch(next);
}

export function updateRoom(project, roomId, changes = {}) {
  const next = copy(project);
  const room = next.rooms.find(item => item.id === roomId);
  if (!room) throw new Error('Room was not found.');
  for (const key of ['name', 'floor', 'notes']) if (changes[key] !== undefined) room[key] = text(changes[key]);
  return touch(next);
}

export function deleteRoom(project, roomId) {
  const next = copy(project);
  next.rooms = next.rooms.filter(item => item.id !== roomId);
  for (const box of next.boxes) if (box.roomId === roomId) box.roomId = null;
  return touch(next);
}

function normalizeControlledDeviceIds(project, deviceId, values) {
  const controlledDeviceIds = [...new Set((values || []).filter(Boolean))];
  if (controlledDeviceIds.includes(deviceId)) throw new Error('A device cannot control itself.');
  if (controlledDeviceIds.some(value => !project.devices.some(device => device.id === value))) throw new Error('A controlled device was not found.');
  return controlledDeviceIds;
}

export function addDevice(project, input = {}) {
  const next = copy(project);
  if (!input.boxId || !next.boxes.some(box => box.id === input.boxId)) throw new Error('Device box was not found.');
  if (input.circuitId && !next.circuits.some(circuit => circuit.id === input.circuitId)) throw new Error('Device circuit was not found.');
  const deviceId = id('device');
  next.devices.push({
    id: deviceId, boxId: input.boxId, name: text(input.name) || `Device ${next.devices.length + 1}`,
    type: text(input.type) || 'Unknown', section: text(input.section) || 'Whole device',
    circuitId: input.circuitId || null,
    controlledDeviceIds: normalizeControlledDeviceIds(next, deviceId, input.controlledDeviceIds),
    notes: text(input.notes)
  });
  return touch(next);
}

export function updateDevice(project, deviceId, changes = {}) {
  const next = copy(project);
  const device = next.devices.find(item => item.id === deviceId);
  if (!device) throw new Error('Device was not found.');
  if (changes.boxId !== undefined) {
    if (!next.boxes.some(box => box.id === changes.boxId)) throw new Error('Device box was not found.');
    device.boxId = changes.boxId;
  }
  if (changes.circuitId !== undefined) {
    if (changes.circuitId && !next.circuits.some(circuit => circuit.id === changes.circuitId)) throw new Error('Device circuit was not found.');
    device.circuitId = changes.circuitId || null;
  }
  if (changes.controlledDeviceIds !== undefined) device.controlledDeviceIds = normalizeControlledDeviceIds(next, deviceId, changes.controlledDeviceIds);
  for (const key of ['name', 'type', 'section', 'notes']) if (changes[key] !== undefined) device[key] = text(changes[key]);
  return touch(next);
}

export function deleteDevice(project, deviceId) {
  const next = copy(project);
  next.devices = next.devices.filter(item => item.id !== deviceId);
  for (const device of next.devices) device.controlledDeviceIds = device.controlledDeviceIds.filter(value => value !== deviceId);
  return touch(next);
}

export function addCable(project, input = {}) {
  const next = copy(project);
  if (input.fromBoxId && input.fromBoxId === input.toBoxId) throw new Error('Cable ends must use different boxes.');
  for (const boxId of [input.fromBoxId, input.toBoxId].filter(Boolean)) if (!next.boxes.some(box => box.id === boxId)) throw new Error('Cable endpoint box was not found.');
  next.cables.push({
    id: id('cable'), name: text(input.name) || `Cable ${next.cables.length + 1}`,
    fromBoxId: input.fromBoxId || null, toBoxId: input.toBoxId || null,
    circuitId: input.circuitId || null, cableType: text(input.cableType) || '14/2 or 12/2',
    verified: Boolean(input.verified), notes: text(input.notes),
    conductors: copy(input.conductors || [
      { color: 'Black', from: '', to: '' }, { color: 'White', from: '', to: '' }, { color: 'Bare / Ground', from: '', to: '' }
    ])
  });
  return touch(next);
}

export function updateCable(project, cableId, changes = {}) {
  const next = copy(project);
  const cable = next.cables.find(item => item.id === cableId);
  if (!cable) throw new Error('Cable was not found.');
  Object.assign(cable, copy(changes));
  if (cable.fromBoxId && cable.fromBoxId === cable.toBoxId) throw new Error('Cable ends must use different boxes.');
  return touch(next);
}

export function deleteCable(project, cableId) {
  const next = copy(project);
  next.cables = next.cables.filter(item => item.id !== cableId);
  return touch(next);
}

export function breakerForPosition(panel, position) {
  return panel.breakers.find(breaker => occupiedPositions(breaker).includes(Number(position))) || null;
}

export function breakerLocationsForCircuit(project, circuitId) {
  const locations = [];
  for (const panel of project.panels) for (const breaker of panel.breakers) {
    if (breaker.circuitIds.includes(circuitId)) locations.push({
      panelId: panel.id, panelName: panel.name, breakerId: breaker.id, positions: occupiedPositions(breaker)
    });
  }
  return locations;
}

export function validateProject(project) {
  const errors = [];
  if (!project || typeof project !== 'object') return { ok: false, errors: ['Project must be an object.'] };
  if (project.schemaVersion !== SCHEMA_VERSION) errors.push('Unsupported project schema.');
  if (!project.home || typeof project.home.id !== 'string' || typeof project.home.name !== 'string') errors.push('Home record is missing.');
  for (const key of ['panels', 'circuits', 'rooms', 'boxes', 'devices', 'cables']) if (!Array.isArray(project[key])) errors.push(`${key} must be an array.`);
  if (errors.length) return { ok: false, errors };
  for (const key of ['panels', 'circuits', 'rooms', 'boxes', 'devices', 'cables']) {
    const ids = project[key].map(item => item?.id);
    if (new Set(ids).size !== ids.length) errors.push(`${key} IDs must be unique.`);
  }
  const circuitIds = new Set(project.circuits.map(item => item.id));
  const panelIds = new Set(project.panels.map(item => item.id));
  const breakerIds = new Set();
  for (const panel of project.panels) {
    if (!panel.id || !Array.isArray(panel.breakers) || !Number.isInteger(panel.spaces)) errors.push(`Invalid panel ${panel.name || ''}.`);
    const used = new Set();
    for (const breaker of panel.breakers || []) {
      if (breakerIds.has(breaker.id)) errors.push('Breaker IDs must be unique.');
      breakerIds.add(breaker.id);
      for (const position of occupiedPositions(breaker)) {
        if (position < 1 || position > panel.spaces) errors.push(`Breaker ${breaker.id} exceeds panel capacity.`);
        if (used.has(position)) errors.push(`Panel ${panel.id} has overlapping breakers.`);
        used.add(position);
      }
      if (!Array.isArray(breaker.circuitIds) || breaker.circuitIds.some(value => !circuitIds.has(value))) errors.push(`Breaker ${breaker.id} has an invalid circuit link.`);
      if (breaker.feedsPanelId && !panelIds.has(breaker.feedsPanelId)) errors.push(`Breaker ${breaker.id} has an invalid subpanel link.`);
    }
    if (panel.parentPanelId && !panelIds.has(panel.parentPanelId)) errors.push(`Panel ${panel.id} has an invalid parent.`);
  }
  for (const circuit of project.circuits) if (!circuit.id || !Array.isArray(circuit.breakerIds) || circuit.breakerIds.some(value => !breakerIds.has(value))) errors.push(`Circuit ${circuit.id || ''} has an invalid breaker link.`);
  const roomIds = new Set(project.rooms.map(item => item.id));
  for (const room of project.rooms) if (!room.id || typeof room.name !== 'string') errors.push('Invalid room record.');
  const boxIds = new Set(project.boxes.map(item => item.id));
  for (const box of project.boxes) {
    if (!box.id || typeof box.name !== 'string') errors.push('Invalid box record.');
    if (box.roomId && !roomIds.has(box.roomId)) errors.push(`Box ${box.id} has an invalid room link.`);
  }
  const deviceIds = new Set(project.devices.map(item => item.id));
  for (const device of project.devices) {
    if (!device.id || !boxIds.has(device.boxId) || !Array.isArray(device.controlledDeviceIds)) errors.push('Invalid device record.');
    if (device.circuitId && !circuitIds.has(device.circuitId)) errors.push(`Device ${device.id} has an invalid circuit link.`);
    if (device.controlledDeviceIds?.includes(device.id) || device.controlledDeviceIds?.some(value => !deviceIds.has(value))) errors.push(`Device ${device.id} has an invalid control link.`);
  }
  for (const cable of project.cables) {
    if (!cable.id || !Array.isArray(cable.conductors)) errors.push('Invalid cable record.');
    if (cable.fromBoxId && !boxIds.has(cable.fromBoxId)) errors.push(`Cable ${cable.id} has an invalid start box.`);
    if (cable.toBoxId && !boxIds.has(cable.toBoxId)) errors.push(`Cable ${cable.id} has an invalid end box.`);
  }
  return { ok: errors.length === 0, errors };
}
