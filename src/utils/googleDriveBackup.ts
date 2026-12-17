import {
  GoogleAuthProvider,
  onAuthStateChanged,
  reauthenticateWithPopup,
  signInWithPopup,
} from 'firebase/auth';
import { auth } from '../lib/firebase';

export const DRIVE_SCOPES = ['https://www.googleapis.com/auth/drive.file'] as const;
const BACKUP_FOLDER_NAME = 'Skei Backups';

export interface DriveBackupFile {
  id: string;
  name: string;
  size?: string;
  modifiedTime?: string;
  createdTime?: string;
  webViewLink?: string;
  appProperties?: Record<string, string>;
}

export class DriveAuthExpiredError extends Error {
  constructor(message = 'Google Drive session expired') {
    super(message);
    this.name = 'DriveAuthExpiredError';
  }
}

export class DriveAccountMismatchError extends Error {
  constructor(message = 'Selected Google account does not match your signed-in Skei account') {
    super(message);
    this.name = 'DriveAccountMismatchError';
  }
}

// In-memory access token cache ONLY (never persisted to localStorage or sessionStorage)
let cachedDriveAccessToken: string | null = null;
let cachedDriveEmail: string | null = null;
const authListeners = new Set<() => void>();

function notifyDriveAuthListeners() {
  authListeners.forEach(listener => {
    try {
      listener();
    } catch {
      // ignore subscriber errors
    }
  });
}

// Clear cached in-memory Drive token whenever Firebase Auth signs out
if (typeof window !== 'undefined') {
  onAuthStateChanged(auth, user => {
    if (!user) {
      if (cachedDriveAccessToken !== null || cachedDriveEmail !== null) {
        cachedDriveAccessToken = null;
        cachedDriveEmail = null;
        notifyDriveAuthListeners();
      }
    } else if (cachedDriveEmail && user.email && cachedDriveEmail !== user.email) {
      cachedDriveAccessToken = null;
      cachedDriveEmail = null;
      notifyDriveAuthListeners();
    }
  });
}

export function subscribeDriveAuth(listener: () => void): () => void {
  authListeners.add(listener);
  return () => {
    authListeners.delete(listener);
  };
}

export function getDriveAccessToken(): string | null {
  return cachedDriveAccessToken;
}

export function getDriveConnectedEmail(): string | null {
  return cachedDriveEmail || auth.currentUser?.email || null;
}

export function disconnectGoogleDrive(): void {
  cachedDriveAccessToken = null;
  cachedDriveEmail = null;
  notifyDriveAuthListeners();
}

export async function connectGoogleDrive(): Promise<{ token: string; email: string | null }> {
  const provider = new GoogleAuthProvider();
  for (const scope of DRIVE_SCOPES) {
    provider.addScope(scope);
  }
  const currentUser = auth.currentUser;
  provider.setCustomParameters({
    include_granted_scopes: 'true',
    ...(currentUser?.email ? { login_hint: currentUser.email } : {}),
  });

  try {
    const result = currentUser
      ? await reauthenticateWithPopup(currentUser, provider)
      : await signInWithPopup(auth, provider);

    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Could not obtain a Google Drive access token from Google Sign-In.');
    }

    cachedDriveAccessToken = credential.accessToken;
    cachedDriveEmail = result.user?.email || currentUser?.email || null;
    notifyDriveAuthListeners();

    return {
      token: cachedDriveAccessToken,
      email: cachedDriveEmail,
    };
  } catch (err) {
    const code = (err as { code?: string })?.code || '';
    if (code === 'auth/user-mismatch') {
      throw new DriveAccountMismatchError();
    }
    throw err;
  }
}

async function driveFetch(
  url: string,
  accessToken: string,
  init: RequestInit = {}
): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${accessToken}`);

  const response = await fetch(url, {
    ...init,
    headers,
  });

  if (response.status === 401) {
    cachedDriveAccessToken = null;
    notifyDriveAuthListeners();
    throw new DriveAuthExpiredError();
  }

  return response;
}

async function extractDriveErrorMessage(res: Response, fallback: string): Promise<string> {
  try {
    const json = (await res.json()) as { error?: { message?: string } };
    if (json?.error?.message) return json.error.message;
  } catch {
    // ignore JSON parse failure
  }
  return `${fallback} (${res.status})`;
}

async function ensureSkeiBackupFolder(accessToken: string): Promise<string | null> {
  const q = encodeURIComponent(
    `name = '${BACKUP_FOLDER_NAME}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`
  );
  const listRes = await driveFetch(
    `https://www.googleapis.com/drive/v3/files?q=${q}&spaces=drive&fields=files(id,name)&pageSize=5`,
    accessToken
  );

  if (listRes.ok) {
    const data = (await listRes.json()) as { files?: Array<{ id: string; name: string }> };
    if (data.files && data.files.length > 0 && data.files[0].id) {
      return data.files[0].id;
    }
  }

  const createRes = await driveFetch(
    'https://www.googleapis.com/drive/v3/files?fields=id,name',
    accessToken,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name: BACKUP_FOLDER_NAME,
        mimeType: 'application/vnd.google-apps.folder',
      }),
    }
  );

  if (!createRes.ok) {
    return null;
  }
  const created = (await createRes.json()) as { id?: string };
  return created.id || null;
}

export async function uploadJsonBackupToDrive(
  accessToken: string,
  filename: string,
  jsonContent: string
): Promise<DriveBackupFile> {
  const folderId = await ensureSkeiBackupFolder(accessToken);

  const metadata: Record<string, unknown> = {
    name: filename,
    mimeType: 'application/json',
    description: 'Skei personal finance JSON backup',
    appProperties: {
      skeiBackup: 'true',
      version: '2',
    },
  };
  if (folderId) {
    metadata.parents = [folderId];
  }

  const boundary = `skei_drive_boundary_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const multipartBody = [
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    JSON.stringify(metadata),
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    jsonContent,
    `--${boundary}--`,
  ].join('\r\n');

  const res = await driveFetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,size,modifiedTime,createdTime,webViewLink,appProperties',
    accessToken,
    {
      method: 'POST',
      headers: {
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body: multipartBody,
    }
  );

  if (!res.ok) {
    throw new Error(await extractDriveErrorMessage(res, 'Failed to upload backup to Google Drive'));
  }

  return (await res.json()) as DriveBackupFile;
}

export async function listDriveJsonBackups(accessToken: string): Promise<DriveBackupFile[]> {
  const q = encodeURIComponent(
    `(mimeType = 'application/json' or fileExtension = 'json') and trashed = false`
  );
  const res = await driveFetch(
    `https://www.googleapis.com/drive/v3/files?q=${q}&orderBy=modifiedTime desc&pageSize=50&spaces=drive&fields=files(id,name,size,modifiedTime,createdTime,webViewLink,appProperties)`,
    accessToken
  );

  if (!res.ok) {
    throw new Error(await extractDriveErrorMessage(res, 'Failed to load backups from Google Drive'));
  }

  const data = (await res.json()) as { files?: DriveBackupFile[] };
  return Array.isArray(data.files) ? data.files : [];
}

export async function downloadDriveJsonBackup(
  accessToken: string,
  fileId: string
): Promise<string> {
  const res = await driveFetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`,
    accessToken
  );

  if (!res.ok) {
    throw new Error(await extractDriveErrorMessage(res, 'Failed to download backup from Google Drive'));
  }

  return await res.text();
}

export async function deleteDriveBackup(accessToken: string, fileId: string): Promise<void> {
  const res = await driveFetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}`,
    accessToken,
    {
      method: 'DELETE',
    }
  );

  if (!res.ok && res.status !== 204) {
    throw new Error(await extractDriveErrorMessage(res, 'Failed to delete backup from Google Drive'));
  }
}
