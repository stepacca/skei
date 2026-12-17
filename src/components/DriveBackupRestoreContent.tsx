import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Calendar,
  Check,
  Cloud,
  FileJson,
  FolderOpen,
  HardDrive,
  Loader2,
  RefreshCw,
  Trash2,
  Upload,
} from 'lucide-react';
import { useLedger } from '../context/LedgerContext';
import {
  BackupPreview,
  formatBackupBytes,
  parseBackupPreview,
} from '../utils/backupFormat';
import {
  connectGoogleDrive,
  deleteDriveBackup,
  disconnectGoogleDrive,
  downloadDriveJsonBackup,
  DriveAccountMismatchError,
  DriveAuthExpiredError,
  DriveBackupFile,
  getDriveAccessToken,
  getDriveConnectedEmail,
  listDriveJsonBackups,
  subscribeDriveAuth,
} from '../utils/googleDriveBackup';

export const GoogleLogoSvg: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg
    version="1.1"
    xmlns="http://www.w3.org/2000/svg"
    viewBox="0 0 48 48"
    className={className}
    aria-hidden="true"
  >
    <path
      fill="#EA4335"
      d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
    />
    <path
      fill="#4285F4"
      d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
    />
    <path
      fill="#FBBC05"
      d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
    />
    <path
      fill="#34A853"
      d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
    />
    <path fill="none" d="M0 0h48v48H0z" />
  </svg>
);

interface GoogleSignInDriveButtonProps {
  label: string;
  loading?: boolean;
  disabled?: boolean;
  onClick: () => void;
  className?: string;
}

export const GoogleSignInDriveButton: React.FC<GoogleSignInDriveButtonProps> = ({
  label,
  loading = false,
  disabled = false,
  onClick,
  className = '',
}) => (
  <button
    type="button"
    onClick={onClick}
    disabled={disabled || loading}
    className={`inline-flex items-center justify-center gap-2.5 px-4 py-2.5 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-zinc-50 dark:hover:bg-zinc-800 text-zinc-900 dark:text-zinc-100 text-xs font-semibold shadow-2xs transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${className}`}
  >
    {loading ? (
      <Loader2 className="w-4 h-4 animate-spin text-zinc-500 dark:text-zinc-400 shrink-0" />
    ) : (
      <GoogleLogoSvg className="w-4 h-4 shrink-0" />
    )}
    <span>{label}</span>
  </button>
);

interface SelectedRestoreCandidate {
  filename: string;
  source: 'local' | 'drive';
  preview: BackupPreview;
}

interface RestoreBackupContentProps {
  onChooseLocalFile: () => void;
  externalLocalCandidate: { filename: string; preview: BackupPreview } | null;
  onClearExternalLocalCandidate: () => void;
  onRestoreConfirmed: (rawJson: string, source: 'local' | 'drive', filename: string) => Promise<boolean>;
  onClose: () => void;
}

export const RestoreBackupContent: React.FC<RestoreBackupContentProps> = ({
  onChooseLocalFile,
  externalLocalCandidate,
  onClearExternalLocalCandidate,
  onRestoreConfirmed,
  onClose,
}) => {
  const { language } = useLedger();
  const isIt = language === 'it';
  const dateLocale = isIt ? 'it-IT' : 'en-US';

  const [driveToken, setDriveToken] = useState<string | null>(() => getDriveAccessToken());
  const [driveEmail, setDriveEmail] = useState<string | null>(() => getDriveConnectedEmail());
  const [isConnectingDrive, setIsConnectingDrive] = useState(false);
  const [isLoadingFiles, setIsLoadingFiles] = useState(false);
  const [downloadingFileId, setDownloadingFileId] = useState<string | null>(null);
  const [deletingFileId, setDeletingFileId] = useState<string | null>(null);
  const [confirmDeleteFile, setConfirmDeleteFile] = useState<DriveBackupFile | null>(null);
  const [driveFiles, setDriveFiles] = useState<DriveBackupFile[]>([]);
  const [driveError, setDriveError] = useState<string | null>(null);

  const [driveCandidate, setDriveCandidate] = useState<SelectedRestoreCandidate | null>(null);
  const [isRestoring, setIsRestoring] = useState(false);
  const [restoreError, setRestoreError] = useState<string | null>(null);

  useEffect(() => {
    const syncAuth = () => {
      setDriveToken(getDriveAccessToken());
      setDriveEmail(getDriveConnectedEmail());
    };
    syncAuth();
    return subscribeDriveAuth(syncAuth);
  }, []);

  const selectedCandidate: SelectedRestoreCandidate | null = externalLocalCandidate
    ? {
        filename: externalLocalCandidate.filename,
        source: 'local',
        preview: externalLocalCandidate.preview,
      }
    : driveCandidate;

  const loadDriveFiles = useCallback(
    async (tokenOverride?: string) => {
      const token = tokenOverride || getDriveAccessToken();
      if (!token) return;
      setIsLoadingFiles(true);
      setDriveError(null);
      try {
        const files = await listDriveJsonBackups(token);
        setDriveFiles(files);
      } catch (err) {
        if (err instanceof DriveAuthExpiredError) {
          setDriveToken(null);
          setDriveFiles([]);
          setDriveError(
            isIt
              ? 'La sessione Google Drive è scaduta. Accedi di nuovo per vedere i backup.'
              : 'Your Google Drive session expired. Sign in again to browse backups.'
          );
        } else {
          setDriveError(
            err instanceof Error
              ? err.message
              : isIt
              ? 'Impossibile leggere i file da Google Drive.'
              : 'Failed to load files from Google Drive.'
          );
        }
      } finally {
        setIsLoadingFiles(false);
      }
    },
    [isIt]
  );

  useEffect(() => {
    if (driveToken) {
      loadDriveFiles(driveToken);
    } else {
      setDriveFiles([]);
    }
  }, [driveToken, loadDriveFiles]);

  const handleConnectDrive = async () => {
    setIsConnectingDrive(true);
    setDriveError(null);
    try {
      const { token, email } = await connectGoogleDrive();
      setDriveToken(token);
      setDriveEmail(email);
    } catch (err) {
      if (err instanceof DriveAccountMismatchError) {
        setDriveError(
          isIt
            ? 'Seleziona lo stesso account Google con cui hai effettuato l’accesso a Skei.'
            : 'Please select the same Google account you are signed into Skei with.'
        );
      } else {
        const code = (err as { code?: string })?.code || '';
        if (code !== 'auth/popup-closed-by-user' && code !== 'auth/cancelled-popup-request') {
          setDriveError(
            err instanceof Error
              ? err.message
              : isIt
              ? 'Accesso a Google Drive non riuscito.'
              : 'Could not connect to Google Drive.'
          );
        }
      }
    } finally {
      setIsConnectingDrive(false);
    }
  };

  const handleSelectDriveFile = async (file: DriveBackupFile) => {
    const token = getDriveAccessToken();
    if (!token) {
      setDriveToken(null);
      return;
    }
    setDownloadingFileId(file.id);
    setDriveError(null);
    setRestoreError(null);
    try {
      const rawJson = await downloadDriveJsonBackup(token, file.id);
      const parsed = parseBackupPreview(rawJson);
      if (!parsed.valid) {
        setDriveError(
          isIt
            ? `"${file.name}" non è un file di backup Skei valido.`
            : `"${file.name}" is not a valid Skei JSON backup file.`
        );
        return;
      }
      onClearExternalLocalCandidate();
      setDriveCandidate({
        filename: file.name,
        source: 'drive',
        preview: parsed.preview,
      });
    } catch (err) {
      if (err instanceof DriveAuthExpiredError) {
        setDriveToken(null);
        setDriveError(
          isIt
            ? 'La sessione Google Drive è scaduta. Accedi di nuovo.'
            : 'Your Google Drive session expired. Please sign in again.'
        );
      } else {
        setDriveError(
          err instanceof Error
            ? err.message
            : isIt
            ? 'Download del backup da Google Drive non riuscito.'
            : 'Failed to download backup from Google Drive.'
        );
      }
    } finally {
      setDownloadingFileId(null);
    }
  };

  const handleConfirmDeleteDriveFile = async () => {
    if (!confirmDeleteFile) return;
    const token = getDriveAccessToken();
    if (!token) {
      setConfirmDeleteFile(null);
      setDriveToken(null);
      return;
    }
    setDeletingFileId(confirmDeleteFile.id);
    setDriveError(null);
    try {
      await deleteDriveBackup(token, confirmDeleteFile.id);
      setDriveFiles(prev => prev.filter(f => f.id !== confirmDeleteFile.id));
      setConfirmDeleteFile(null);
    } catch (err) {
      if (err instanceof DriveAuthExpiredError) {
        setDriveToken(null);
        setConfirmDeleteFile(null);
      }
      setDriveError(
        err instanceof Error
          ? err.message
          : isIt
          ? 'Impossibile eliminare il file da Google Drive.'
          : 'Failed to delete file from Google Drive.'
      );
    } finally {
      setDeletingFileId(null);
    }
  };

  const handleConfirmRestore = async () => {
    if (!selectedCandidate) return;
    setIsRestoring(true);
    setRestoreError(null);
    try {
      const ok = await onRestoreConfirmed(
        selectedCandidate.preview.rawJson,
        selectedCandidate.source,
        selectedCandidate.filename
      );
      if (ok) {
        setDriveCandidate(null);
        onClearExternalLocalCandidate();
        onClose();
      } else {
        setRestoreError(
          isIt
            ? 'Errore durante il ripristino del backup JSON.'
            : 'Failed to restore JSON backup.'
        );
      }
    } catch {
      setRestoreError(
        isIt
          ? 'Errore durante il ripristino del backup JSON.'
          : 'Failed to restore JSON backup.'
      );
    } finally {
      setIsRestoring(false);
    }
  };

  const formatTimestamp = (iso?: string) => {
    if (!iso) return isIt ? 'Data non disponibile' : 'Date unavailable';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return iso;
    return d.toLocaleString(dateLocale, {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  if (selectedCandidate) {
    const { preview, filename, source } = selectedCandidate;
    return (
      <div className="space-y-4">
        <button
          type="button"
          onClick={() => {
            setDriveCandidate(null);
            onClearExternalLocalCandidate();
            setRestoreError(null);
          }}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-600 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-white cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>{isIt ? 'Scegli un altro file' : 'Choose another file'}</span>
        </button>

        <div className="p-4 sm:p-5 rounded-2xl border border-zinc-200/85 dark:border-zinc-800 bg-white dark:bg-zinc-900 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-zinc-800 dark:text-zinc-200 flex items-center justify-center shrink-0">
                <FileJson className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h4 className="font-semibold text-zinc-950 dark:text-white text-sm truncate">
                  {filename}
                </h4>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">
                  <span className="font-medium text-zinc-700 dark:text-zinc-300">
                    {source === 'drive'
                      ? 'Google Drive'
                      : isIt
                      ? 'Computer / Dispositivo'
                      : 'Computer / Device'}
                  </span>
                  {preview.exportedAt && (
                    <>
                      <span>·</span>
                      <span>{formatTimestamp(preview.exportedAt)}</span>
                    </>
                  )}
                  {preview.mainCurrency && (
                    <>
                      <span>·</span>
                      <span className="font-mono">{preview.mainCurrency}</span>
                    </>
                  )}
                </div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {[
              { label: isIt ? 'Conti' : 'Accounts', val: preview.counts.accounts },
              { label: isIt ? 'Movimenti' : 'Movements', val: preview.counts.transactions },
              { label: isIt ? 'Categorie' : 'Categories', val: preview.counts.categories },
              { label: isIt ? 'Persone' : 'People', val: preview.counts.people },
              { label: isIt ? 'Tag' : 'Tags', val: preview.counts.tags },
              { label: isIt ? 'Ricorrenti' : 'Recurring', val: preview.counts.recurringMovements },
            ].map(stat => (
              <div
                key={stat.label}
                className="px-3 py-2 rounded-xl bg-zinc-50 dark:bg-zinc-800/70 border border-zinc-200/70 dark:border-zinc-700/70"
              >
                <span className="text-[10.5px] font-medium text-zinc-500 dark:text-zinc-400 block">
                  {stat.label}
                </span>
                <span className="font-mono font-bold text-sm text-zinc-950 dark:text-white tabular-nums">
                  {stat.val}
                </span>
              </div>
            ))}
          </div>

          {(preview.sharedAccountsSkipped > 0 || preview.sharedTransactionsSkipped > 0) && (
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400 leading-relaxed">
              {isIt
                ? 'Nota: gli eventuali conti condivisi nel backup restano gestiti separatamente nel cloud condiviso.'
                : 'Note: shared accounts included in the snapshot remain managed separately in shared cloud sync.'}
            </p>
          )}

          <div className="p-3 rounded-xl bg-amber-50/70 dark:bg-amber-950/25 border border-amber-200/80 dark:border-amber-900/60 flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200">
            <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <span className="leading-relaxed">
              {isIt
                ? 'Il ripristino sostituirà i tuoi conti personali, categorie, movimenti e tag attuali con quelli presenti in questo backup.'
                : 'Restoring will replace your current personal accounts, categories, movements, and tags with the contents of this backup.'}
            </span>
          </div>

          {restoreError && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300 font-medium">
              {restoreError}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              disabled={isRestoring}
              onClick={() => {
                setDriveCandidate(null);
                onClearExternalLocalCandidate();
                setRestoreError(null);
              }}
              className="px-4 py-2 rounded-xl border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
            >
              {isIt ? 'Annulla' : 'Cancel'}
            </button>
            <button
              type="button"
              disabled={isRestoring}
              onClick={handleConfirmRestore}
              className="px-4 py-2 rounded-xl bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-zinc-200 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
            >
              {isRestoring ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Check className="w-3.5 h-3.5 stroke-[2.5]" />
              )}
              <span>
                {isRestoring
                  ? isIt
                    ? 'Ripristino in corso...'
                    : 'Restoring...'
                  : isIt
                  ? 'Ripristina Backup'
                  : 'Restore Backup'}
              </span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Option 1: Upload from Computer / Device */}
      <div className="p-4 sm:p-5 rounded-2xl border border-zinc-200/85 dark:border-zinc-800 bg-white dark:bg-zinc-900 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-zinc-800 dark:text-zinc-200 flex items-center justify-center shrink-0">
            <HardDrive className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h4 className="font-semibold text-zinc-950 dark:text-white text-sm">
              {isIt ? 'Carica dal computer o dispositivo' : 'Upload from computer or device'}
            </h4>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 leading-relaxed">
              {isIt
                ? 'Seleziona un file di backup .json salvato in precedenza sul dispositivo.'
                : 'Select a previously exported .json backup file from your device.'}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onChooseLocalFile}
          className="px-3.5 py-2 bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-zinc-200 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 shrink-0 transition-colors cursor-pointer whitespace-nowrap"
        >
          <Upload className="w-3.5 h-3.5" />
          <span>{isIt ? 'Scegli file JSON' : 'Choose JSON file'}</span>
        </button>
      </div>

      {/* Option 2: Browse & Restore from Google Drive */}
      <div className="p-4 sm:p-5 rounded-2xl border border-zinc-200/85 dark:border-zinc-800 bg-white dark:bg-zinc-900 space-y-3.5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-sky-50 dark:bg-sky-950/40 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0">
              <Cloud className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h4 className="font-semibold text-zinc-950 dark:text-white text-sm">
                {isIt ? 'Ripristina da Google Drive' : 'Restore from Google Drive'}
              </h4>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 leading-relaxed">
                {driveToken
                  ? isIt
                    ? `Connesso come ${driveEmail || 'account Google'} · Cartella "Skei Backups"`
                    : `Connected as ${driveEmail || 'Google account'} · "Skei Backups" folder`
                  : isIt
                  ? 'Accedi con Google per vedere e ripristinare i backup JSON salvati su Google Drive.'
                  : 'Connect with Google to browse and restore JSON backups saved on your Google Drive.'}
              </p>
            </div>
          </div>

          {driveToken && (
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => loadDriveFiles()}
                disabled={isLoadingFiles}
                className="p-2 rounded-xl border border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer disabled:opacity-50"
                title={isIt ? 'Aggiorna elenco' : 'Refresh list'}
                aria-label={isIt ? 'Aggiorna elenco' : 'Refresh list'}
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isLoadingFiles ? 'animate-spin' : ''}`} />
              </button>
              <button
                type="button"
                onClick={() => disconnectGoogleDrive()}
                className="px-2.5 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 text-[11px] font-semibold text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
              >
                {isIt ? 'Disconnetti' : 'Disconnect'}
              </button>
            </div>
          )}
        </div>

        {driveError && (
          <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300 font-medium">
            {driveError}
          </div>
        )}

        {!driveToken ? (
          <div className="pt-1 flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-xl bg-zinc-50 dark:bg-zinc-800/50 border border-zinc-200/75 dark:border-zinc-700/75">
            <span className="text-xs text-zinc-600 dark:text-zinc-300">
              {isIt
                ? 'Autorizza l’accesso ai file creati da Skei su Google Drive.'
                : 'Grant permission to browse Skei backup files in your Google Drive.'}
            </span>
            <GoogleSignInDriveButton
              label={isIt ? 'Accedi con Google' : 'Sign in with Google'}
              loading={isConnectingDrive}
              onClick={handleConnectDrive}
            />
          </div>
        ) : confirmDeleteFile ? (
          <div className="p-3.5 rounded-xl bg-rose-50/70 dark:bg-rose-950/25 border border-rose-200 dark:border-rose-900/60 space-y-2.5">
            <p className="text-xs font-semibold text-rose-900 dark:text-rose-200 leading-snug">
              {isIt
                ? `Eliminare "${confirmDeleteFile.name}" da Google Drive? Questa azione non può essere annullata.`
                : `Delete "${confirmDeleteFile.name}" from Google Drive? This action cannot be undone.`}
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={Boolean(deletingFileId)}
                onClick={() => setConfirmDeleteFile(null)}
                className="px-3 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-semibold text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
              >
                {isIt ? 'Annulla' : 'Cancel'}
              </button>
              <button
                type="button"
                disabled={Boolean(deletingFileId)}
                onClick={handleConfirmDeleteDriveFile}
                className="px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {deletingFileId ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <Trash2 className="w-3 h-3" />
                )}
                <span>{isIt ? 'Elimina file' : 'Delete file'}</span>
              </button>
            </div>
          </div>
        ) : isLoadingFiles ? (
          <div className="py-6 flex items-center justify-center gap-2 text-xs text-zinc-500 dark:text-zinc-400">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>{isIt ? 'Caricamento backup da Google Drive...' : 'Loading Google Drive backups...'}</span>
          </div>
        ) : driveFiles.length === 0 ? (
          <div className="p-4 rounded-xl bg-zinc-50 dark:bg-zinc-800/50 border border-dashed border-zinc-200 dark:border-zinc-700 text-center space-y-1">
            <FolderOpen className="w-5 h-5 text-zinc-400 mx-auto" />
            <p className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
              {isIt ? 'Nessun backup trovato su Google Drive' : 'No backups found in Google Drive'}
            </p>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
              {isIt
                ? 'Usa "Backup su Google Drive" in Sincronizzazione e Backup per salvare il primo file JSON.'
                : 'Use "Back up to Google Drive" in Sync & Backup to save your first JSON snapshot.'}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-zinc-100 dark:divide-zinc-800 rounded-xl border border-zinc-200/80 dark:border-zinc-800 overflow-hidden">
            {driveFiles.map(file => {
              const isFetching = downloadingFileId === file.id;
              const sizeStr = formatBackupBytes(file.size);
              return (
                <div
                  key={file.id}
                  onClick={() => {
                    if (!downloadingFileId) handleSelectDriveFile(file);
                  }}
                  role="button"
                  tabIndex={0}
                  onKeyDown={e => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      if (!downloadingFileId) handleSelectDriveFile(file);
                    }
                  }}
                  className="px-3.5 py-2.5 bg-white dark:bg-zinc-900 hover:bg-zinc-50 dark:hover:bg-zinc-800/70 transition-colors flex items-center justify-between gap-3 cursor-pointer"
                >
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    <div className="w-8 h-8 rounded-lg bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 flex items-center justify-center shrink-0">
                      {isFetching ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <FileJson className="w-4 h-4" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <span className="text-xs font-semibold text-zinc-950 dark:text-white truncate block">
                        {file.name}
                      </span>
                      <div className="flex flex-wrap items-center gap-x-1.5 text-[10.5px] text-zinc-500 dark:text-zinc-400 mt-0.5">
                        <span className="inline-flex items-center gap-1">
                          <Calendar className="w-2.5 h-2.5 shrink-0" />
                          <span>{formatTimestamp(file.modifiedTime || file.createdTime)}</span>
                        </span>
                        {sizeStr && (
                          <>
                            <span>·</span>
                            <span className="font-mono tabular-nums">{sizeStr}</span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <span className="px-2.5 py-1 rounded-lg bg-zinc-100 dark:bg-zinc-800 text-[11px] font-semibold text-zinc-700 dark:text-zinc-200">
                      {isFetching
                        ? isIt
                          ? 'Apertura...'
                          : 'Opening...'
                        : isIt
                        ? 'Seleziona'
                        : 'Select'}
                    </span>
                    <button
                      type="button"
                      onClick={e => {
                        e.stopPropagation();
                        setConfirmDeleteFile(file);
                      }}
                      className="p-1.5 text-zinc-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 rounded-lg transition-colors cursor-pointer"
                      title={isIt ? 'Elimina backup da Google Drive' : 'Delete backup from Google Drive'}
                      aria-label={isIt ? 'Elimina backup da Google Drive' : 'Delete backup from Google Drive'}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
