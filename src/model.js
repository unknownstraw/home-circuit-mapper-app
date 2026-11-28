export const SCHEMA_VERSION = 2;

const copy = value => structuredClone(value);
const id = prefix => `${prefix}-${globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`}`;
const text = value => String(value ?? '').trim();

export function createProject(name = 'My Home') {
  const now = new Date().toISOString();
  return {
    schemaVersion: SCHEMA_VERSION,
    home: { id: id('home'), name: text(name) || 'My Home', address: '', notes: '', createdAt: now, updatedAt: now },
    panels: [], circuits: [], boxes: [], cables: []
  };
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
  next.boxes.push({ id: id('box'), name: text(input.name) || `Box ${next.boxes.length + 1}`, type: text(input.type) || 'Unknown', location: text(input.location), circuitId: input.circuitId || null, notes: text(input.notes) });
  return touch(next);
}

export function updateBox(project, boxId, changes = {}) {
  const next = copy(project);
  const box = next.boxes.find(item => item.id === boxId);
  if (!box) throw new Error('Box was not found.');
  for (const key of ['name', 'type', 'location', 'notes']) if (changes[key] !== undefined) box[key] = text(changes[key]);
  if (changes.circuitId !== undefined) box.circuitId = changes.circuitId || null;
  return touch(next);
}

export function deleteBox(project, boxId) {
  const next = copy(project);
  next.boxes = next.boxes.filter(item => item.id !== boxId);
  next.cables = next.cables.filter(item => item.fromBoxId !== boxId && item.toBoxId !== boxId);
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

export function validateProject(project) {
  const errors = [];
  if (!project || typeof project !== 'object') return { ok: false, errors: ['Project must be an object.'] };
  if (project.schemaVersion !== SCHEMA_VERSION) errors.push('Unsupported project schema.');
  if (!project.home || typeof project.home.id !== 'string' || typeof project.home.name !== 'string') errors.push('Home record is missing.');
  for (const key of ['panels', 'circuits', 'boxes', 'cables']) if (!Array.isArray(project[key])) errors.push(`${key} must be an array.`);
  if (errors.length) return { ok: false, errors };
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
  const boxIds = new Set(project.boxes.map(item => item.id));
  for (const cable of project.cables) {
    if (!cable.id || !Array.isArray(cable.conductors)) errors.push('Invalid cable record.');
    if (cable.fromBoxId && !boxIds.has(cable.fromBoxId)) errors.push(`Cable ${cable.id} has an invalid start box.`);
    if (cable.toBoxId && !boxIds.has(cable.toBoxId)) errors.push(`Cable ${cable.id} has an invalid end box.`);
  }
  return { ok: errors.length === 0, errors };
}
