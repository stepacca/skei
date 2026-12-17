export interface BackupCounts {
  accounts: number;
  transactions: number;
  categories: number;
  people: number;
  tags: number;
  recurringMovements: number;
}

export interface BackupPreview {
  rawJson: string;
  appName?: string;
  version?: number;
  exportedAt?: string;
  mainCurrency?: string;
  counts: BackupCounts;
  privateAccountsCount: number;
  privateTransactionsCount: number;
  sharedAccountsSkipped: number;
  sharedTransactionsSkipped: number;
}

export type ParseBackupPreviewResult =
  | { valid: true; preview: BackupPreview }
  | { valid: false; errorCode: 'invalid_json' | 'invalid_structure' };

export function parseBackupPreview(rawText: string): ParseBackupPreviewResult {
  const cleaned = rawText.replace(/^\uFEFF/, '').trim();
  if (!cleaned) {
    return { valid: false, errorCode: 'invalid_json' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    return { valid: false, errorCode: 'invalid_json' };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { valid: false, errorCode: 'invalid_structure' };
  }

  const data = parsed as Record<string, unknown>;
  if (
    !Array.isArray(data.accounts) ||
    !Array.isArray(data.transactions) ||
    !Array.isArray(data.categoryGroups)
  ) {
    return { valid: false, errorCode: 'invalid_structure' };
  }

  const rawAccounts = data.accounts.filter(
    (a): a is Record<string, unknown> => Boolean(a && typeof a === 'object')
  );
  const rawTxs = data.transactions.filter(
    (tx): tx is Record<string, unknown> => Boolean(tx && typeof tx === 'object')
  );
  const rawGroups = data.categoryGroups.filter(
    (g): g is Record<string, unknown> => Boolean(g && typeof g === 'object')
  );

  const categoriesCount = rawGroups.reduce((sum, grp) => {
    return sum + (Array.isArray(grp.categories) ? grp.categories.length : 0);
  }, 0);

  const privateAccountsCount = rawAccounts.filter(a => a.isShared !== true).length;
  const privateTransactionsCount = rawTxs.filter(
    tx => !(typeof tx.sharedAccountId === 'string' && tx.sharedAccountId.trim().length > 0)
  ).length;

  const rawTags = Array.isArray(data.tags)
    ? data.tags
    : Array.isArray(data.groups)
    ? data.groups
    : [];
  const rawPeople = Array.isArray(data.people) ? data.people : [];
  const rawRecurring = Array.isArray(data.recurringMovements)
    ? data.recurringMovements
    : [];

  return {
    valid: true,
    preview: {
      rawJson: cleaned,
      appName: typeof data.appName === 'string' ? data.appName : undefined,
      version: typeof data.version === 'number' ? data.version : undefined,
      exportedAt: typeof data.exportedAt === 'string' ? data.exportedAt : undefined,
      mainCurrency:
        typeof data.mainCurrency === 'string' && data.mainCurrency.trim()
          ? data.mainCurrency.trim().toUpperCase()
          : undefined,
      counts: {
        accounts: privateAccountsCount,
        transactions: privateTransactionsCount,
        categories: categoriesCount,
        people: rawPeople.length,
        tags: rawTags.length,
        recurringMovements: rawRecurring.length,
      },
      privateAccountsCount,
      privateTransactionsCount,
      sharedAccountsSkipped: Math.max(0, rawAccounts.length - privateAccountsCount),
      sharedTransactionsSkipped: Math.max(0, rawTxs.length - privateTransactionsCount),
    },
  };
}

export function formatBackupBytes(bytesValue?: string | number): string {
  const bytes = typeof bytesValue === 'string' ? Number(bytesValue) : Number(bytesValue || 0);
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
