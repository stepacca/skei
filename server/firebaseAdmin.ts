import fs from "node:fs";
import path from "node:path";
import { getApp, getApps, initializeApp, type App } from "firebase-admin/app";
import { getAuth, type Auth } from "firebase-admin/auth";
import { getFirestore, type Firestore } from "firebase-admin/firestore";

interface FirebaseAppletConfig {
  projectId?: string;
  firestoreDatabaseId?: string;
}

let cachedConfig: FirebaseAppletConfig | null = null;
let adminApp: App | null = null;
let adminAuth: Auth | null = null;
let adminDb: Firestore | null = null;

function loadFirebaseConfig(): FirebaseAppletConfig {
  if (cachedConfig) return cachedConfig;
  try {
    const configPath = path.resolve("firebase-applet-config.json");
    const raw = fs.readFileSync(configPath, "utf8");
    cachedConfig = JSON.parse(raw) as FirebaseAppletConfig;
  } catch {
    cachedConfig = {};
  }
  return cachedConfig;
}

export function getFirebaseAdminApp(): App | null {
  if (adminApp) return adminApp;

  const cfg = loadFirebaseConfig();
  const projectId = cfg.projectId?.trim();
  const dbId = cfg.firestoreDatabaseId?.trim();

  if (
    !projectId ||
    projectId === "remixed-project-id" ||
    dbId === "remixed-firestore-database-id"
  ) {
    return null;
  }

  adminApp = getApps().length ? getApp() : initializeApp({ projectId });
  return adminApp;
}

export function getAdminAuth(): Auth | null {
  if (adminAuth) return adminAuth;
  const app = getFirebaseAdminApp();
  if (!app) return null;
  adminAuth = getAuth(app);
  return adminAuth;
}

export function getAdminFirestore(): Firestore | null {
  if (adminDb) return adminDb;
  const app = getFirebaseAdminApp();
  if (!app) return null;

  const cfg = loadFirebaseConfig();
  const rawDbId = cfg.firestoreDatabaseId?.trim();
  const isDefaultDb = !rawDbId || rawDbId === "(default)";

  adminDb = isDefaultDb ? getFirestore(app) : getFirestore(app, rawDbId);
  return adminDb;
}

export async function verifyFirebaseIdToken(token: string): Promise<string> {
  const auth = getAdminAuth();
  if (!auth) {
    throw new Error("Firebase Admin Auth is not configured.");
  }
  const decoded = await auth.verifyIdToken(token);
  if (!decoded?.uid) {
    throw new Error("Invalid Firebase ID token.");
  }
  return decoded.uid;
}
