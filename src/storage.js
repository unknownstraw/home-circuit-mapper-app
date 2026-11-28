import { migrateProject, SCHEMA_VERSION, validateProject } from './model.js';

const DB_NAME = 'home-circuit-mapper';
const DB_VERSION = 1;
const PROJECT_KEY = 'active-project';

export function makeBackupDocument(project, photos = []) {
  const validation = validateProject(project);
  if (!validation.ok) throw new Error(`Invalid project: ${validation.errors[0]}`);
  return {
    app: 'home-circuit-mapper', schemaVersion: SCHEMA_VERSION,
    exportedAt: new Date().toISOString(), project: structuredClone(project), photos: structuredClone(photos)
  };
}

export function parseBackupDocument(json) {
  let document;
  try { document = typeof json === 'string' ? JSON.parse(json) : structuredClone(json); }
  catch { throw new Error('Backup is not valid JSON.'); }
  if (document?.app !== 'home-circuit-mapper') throw new Error('This is not a Home Circuit Mapper backup.');
  if (Number(document.schemaVersion) > SCHEMA_VERSION) throw new Error('This backup was created by a newer version of the app.');
  let project;
  try { project = migrateProject(document.project); }
  catch (error) { throw new Error(`Invalid project in backup: ${error.message.replace(/^Invalid project:\s*/, '')}`); }
  const validation = validateProject(project);
  if (!validation.ok) throw new Error(`Invalid project in backup: ${validation.errors[0]}`);
  if (!Array.isArray(document.photos)) throw new Error('Backup photo list is invalid.');
  for (const photo of document.photos) if (!photo.id || !/^data:image\//.test(photo.dataUrl || '')) throw new Error('Backup contains an invalid photo.');
  return { project, photos: document.photos };
}

function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Device storage failed.'));
  });
}

export function openDatabase() {
  if (!globalThis.indexedDB) return Promise.reject(new Error('IndexedDB is unavailable in this browser.'));
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('projects')) db.createObjectStore('projects');
      if (!db.objectStoreNames.contains('photos')) {
        const photos = db.createObjectStore('photos', { keyPath: 'id' });
        photos.createIndex('entityId', 'entityId', { unique: false });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Could not open device storage.'));
  });
}

async function transaction(storeName, mode, operation) {
  const db = await openDatabase();
  try {
    const tx = db.transaction(storeName, mode);
    const result = await operation(tx.objectStore(storeName));
    await new Promise((resolve, reject) => {
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error || new Error('Device storage transaction failed.'));
      tx.onabort = () => reject(tx.error || new Error('Device storage transaction was cancelled.'));
    });
    return result;
  } finally { db.close(); }
}

export const loadProject = async () => {
  const project = await transaction('projects', 'readonly', store => requestResult(store.get(PROJECT_KEY)));
  return project ? migrateProject(project) : project;
};
export const saveProject = project => {
  const validation = validateProject(project);
  if (!validation.ok) return Promise.reject(new Error(`Invalid project: ${validation.errors[0]}`));
  return transaction('projects', 'readwrite', store => requestResult(store.put(structuredClone(project), PROJECT_KEY)));
};
export const listPhotos = () => transaction('photos', 'readonly', store => requestResult(store.getAll()));
export const putPhoto = photo => transaction('photos', 'readwrite', store => requestResult(store.put(photo)));
export const deletePhoto = photoId => transaction('photos', 'readwrite', store => requestResult(store.delete(photoId)));

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error || new Error('Could not read photo.'));
    reader.readAsDataURL(blob);
  });
}

function dataUrlToBlob(dataUrl) {
  const [header, encoded] = dataUrl.split(',');
  const type = header.match(/^data:([^;]+)/)?.[1] || 'application/octet-stream';
  const binary = atob(encoded); const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type });
}

export async function createBackup(project) {
  const records = await listPhotos();
  const photos = [];
  for (const record of records) photos.push({ ...record, blob: undefined, dataUrl: await blobToDataUrl(record.blob) });
  return makeBackupDocument(project, photos);
}

export async function restoreBackup(json) {
  const parsed = parseBackupDocument(json);
  const db = await openDatabase();
  try {
    const tx = db.transaction(['projects', 'photos'], 'readwrite');
    const projects = tx.objectStore('projects');
    const photos = tx.objectStore('photos');
    photos.clear();
    projects.put(parsed.project, PROJECT_KEY);
    for (const photo of parsed.photos) {
      const { dataUrl, ...metadata } = photo;
      photos.put({ ...metadata, blob: dataUrlToBlob(dataUrl) });
    }
    await new Promise((resolve, reject) => {
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error || new Error('Restore failed.'));
      tx.onabort = () => reject(tx.error || new Error('Restore was cancelled.'));
    });
  } finally { db.close(); }
  return parsed.project;
}

export async function clearDeviceData() {
  const db = await openDatabase();
  try {
    const tx = db.transaction(['projects', 'photos'], 'readwrite');
    tx.objectStore('projects').clear(); tx.objectStore('photos').clear();
    await new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); });
  } finally { db.close(); }
}
