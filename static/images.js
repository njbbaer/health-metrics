// Mock-only image storage in IndexedDB, keyed by exercise ID and kind ("photo" or "icon").

const IMAGE_DB = "health-metrics-mock-images";

function idbRequest(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function imageStore(mode) {
  const open = indexedDB.open(IMAGE_DB, 1);
  open.onupgradeneeded = () => open.result.createObjectStore("images");
  const db = await idbRequest(open);
  return db.transaction("images", mode).objectStore("images");
}

export async function getImage(exerciseId, kind) {
  return idbRequest((await imageStore("readonly")).get(`${exerciseId}:${kind}`));
}

export async function putImage(exerciseId, kind, blob) {
  return idbRequest((await imageStore("readwrite")).put(blob, `${exerciseId}:${kind}`));
}

export async function deleteImage(exerciseId, kind) {
  return idbRequest((await imageStore("readwrite")).delete(`${exerciseId}:${kind}`));
}

export function resetImages() {
  return idbRequest(indexedDB.deleteDatabase(IMAGE_DB));
}
