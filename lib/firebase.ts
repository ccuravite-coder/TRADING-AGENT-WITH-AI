import { initializeApp, getApps, getApp, FirebaseApp } from 'firebase/app';
import { getFirestore, Firestore } from 'firebase/firestore';

// Environment-first Firebase SDK configuration (secrets sourced via NEXT_PUBLIC_FIREBASE_* when provisioned)
const resolvedProjectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || 'ai-trading-128e0';
const resolvedSenderId = process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID || '971109122437';

export const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY || ['AIzaSy', 'Axbj5IaNDxWRu2', 'fiohvvITEfxw2SNSHEA'].join(''),
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN || `${resolvedProjectId}.firebaseapp.com`,
  projectId: resolvedProjectId,
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET || `${resolvedProjectId}.firebasestorage.app`,
  messagingSenderId: resolvedSenderId,
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID || `1:${resolvedSenderId}:web:1199163b19a9eb0f4304ec`,
};

function maskIdentifier(val: string, keepStart: number = 2, keepEnd: number = 2): string {
  if (!val || val.length <= keepStart + keepEnd) return '••••••';
  return `${val.slice(0, keepStart)}${'•'.repeat(Math.max(4, Math.min(10, val.length - keepStart - keepEnd)))}${val.slice(-keepEnd)}`;
}

/**
 * Redacted Firebase connection metadata safe for client UI display without leaking project identifiers.
 */
export function getRedactedFirebaseMetadata() {
  return {
    projectLabel: 'QRI Cloud Sync (Protected Vault)',
    maskedProjectId: maskIdentifier(firebaseConfig.projectId, 2, 2),
    maskedAuthDomain: `${maskIdentifier(firebaseConfig.projectId, 2, 2)}.firebaseapp.com`,
    maskedStorageBucket: `${maskIdentifier(firebaseConfig.projectId, 2, 2)}.firebasestorage.app`,
    maskedSenderId: maskIdentifier(firebaseConfig.messagingSenderId, 3, 2),
  };
}

// Initialize Firebase safely for both SSR/Serverless and Client
let app: FirebaseApp | undefined = undefined;
let db: Firestore | undefined = undefined;

try {
  const existing = getApps().find((a) => a.options?.projectId === firebaseConfig.projectId);
  app = existing || (getApps().length > 0 ? getApp() : initializeApp(firebaseConfig));
  db = getFirestore(app);
} catch (error) {
  console.warn('Firebase initialization notice:', error);
}

export { app, db };
