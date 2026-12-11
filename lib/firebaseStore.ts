import { db } from './firebase';
import {
  doc,
  getDoc,
  setDoc,
  deleteDoc,
  onSnapshot,
  Unsubscribe,
} from 'firebase/firestore';

/**
 * Shared Firebase Firestore backend store utility.
 * Replaces client-side browser storage persistence with Cloud Firestore + in-memory cache.
 */
const inMemoryCache = new Map<string, unknown>();
let firestorePermissionBlocked = false;

export function isPermissionDeniedError(err: any): boolean {
  const code = String(err?.code || '').toLowerCase();
  const msg = String(err?.message || '').toLowerCase();
  return code === 'permission-denied' || msg.includes('permission-denied') || msg.includes('insufficient permissions');
}

export function isFirestorePermissionBlocked(): boolean {
  return firestorePermissionBlocked;
}

export function markFirestorePermissionBlocked(err?: any): void {
  if (!err || isPermissionDeniedError(err)) {
    firestorePermissionBlocked = true;
  }
}

export function resetFirestorePermissionBlock(): void {
  firestorePermissionBlocked = false;
}

export function cleanForFirestore<T>(data: T): any {
  if (data === undefined) return null;
  if (data === null || typeof data !== 'object') return data;
  if (Array.isArray(data)) {
    return data.map(cleanForFirestore);
  }
  const cleanObj: Record<string, any> = {};
  for (const [key, val] of Object.entries(data as Record<string, any>)) {
    if (val !== undefined) {
      cleanObj[key] = cleanForFirestore(val);
    }
  }
  return cleanObj;
}

export function getCachedState<T>(key: string): T | undefined {
  return inMemoryCache.get(key) as T | undefined;
}

export function setCachedState<T>(key: string, value: T): void {
  inMemoryCache.set(key, value);
}

export function deleteCachedState(key: string): void {
  inMemoryCache.delete(key);
}

export function writeFirestoreDoc(
  collectionName: string,
  docId: string,
  payload: unknown,
  merge: boolean = true
): Promise<void> {
  inMemoryCache.set(`${collectionName}/${docId}`, payload);
  if (!db || typeof window === 'undefined' || firestorePermissionBlocked) return Promise.resolve();
  try {
    const cleaned = cleanForFirestore(
      typeof payload === 'object' && payload !== null && !Array.isArray(payload)
        ? { ...(payload as Record<string, unknown>), updatedAt: Date.now() }
        : { data: payload, updatedAt: Date.now() }
    );
    return setDoc(doc(db, collectionName, docId), cleaned, { merge })
      .then(() => undefined)
      .catch((err) => {
        if (isPermissionDeniedError(err)) {
          firestorePermissionBlocked = true;
          return;
        }
        console.warn(`Firestore write notice (${collectionName}/${docId}):`, err?.message || err);
      });
  } catch (err: any) {
    if (isPermissionDeniedError(err)) {
      firestorePermissionBlocked = true;
      return Promise.resolve();
    }
    console.warn(`Firestore write setup notice (${collectionName}/${docId}):`, err?.message || err);
    return Promise.resolve();
  }
}

export async function readFirestoreDoc<T>(
  collectionName: string,
  docId: string
): Promise<T | null> {
  if (!db || typeof window === 'undefined' || firestorePermissionBlocked) {
    return (inMemoryCache.get(`${collectionName}/${docId}`) as T) || null;
  }
  try {
    const snap = await getDoc(doc(db, collectionName, docId));
    if (snap.exists()) {
      const raw = snap.data();
      const value = (raw && 'data' in raw && Object.keys(raw).length <= 2 ? raw.data : raw) as T;
      inMemoryCache.set(`${collectionName}/${docId}`, value);
      return value;
    }
  } catch (err: any) {
    if (isPermissionDeniedError(err)) {
      firestorePermissionBlocked = true;
    } else {
      console.warn(`Firestore read notice (${collectionName}/${docId}):`, err?.message || err);
    }
  }
  return (inMemoryCache.get(`${collectionName}/${docId}`) as T) || null;
}

export async function deleteFirestoreDoc(
  collectionName: string,
  docId: string
): Promise<void> {
  inMemoryCache.delete(`${collectionName}/${docId}`);
  if (!db || firestorePermissionBlocked) return;
  try {
    await deleteDoc(doc(db, collectionName, docId));
  } catch (err: any) {
    if (isPermissionDeniedError(err)) {
      firestorePermissionBlocked = true;
    } else {
      console.warn(`Firestore delete notice (${collectionName}/${docId}):`, err?.message || err);
    }
  }
}

export function subscribeFirestoreDoc<T>(
  collectionName: string,
  docId: string,
  onUpdate: (data: T) => void
): Unsubscribe | null {
  if (!db || typeof window === 'undefined') return null;
  try {
    return onSnapshot(
      doc(db, collectionName, docId),
      (snap) => {
        if (snap.exists()) {
          const raw = snap.data();
          const value = (raw && 'data' in raw && Object.keys(raw).length <= 2 ? raw.data : raw) as T;
          inMemoryCache.set(`${collectionName}/${docId}`, value);
          onUpdate(value);
        }
      },
      (err) => {
        console.warn(`Firestore listener notice (${collectionName}/${docId}):`, err?.message || err);
      }
    );
  } catch {
    return null;
  }
}
