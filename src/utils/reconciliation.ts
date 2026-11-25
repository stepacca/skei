import { Account, Transaction } from '../types';

const MS_PER_DAY = 86_400_000;
const OVERDUE_DAYS = 7;

export type CheckupStatusKind = 'fresh' | 'overdue' | 'never';

export interface AccountCheckupStatus {
  accountId: string;
  lastReconciledAt?: string;
  lastReconciledBalance?: number;
  daysSince: number | null;
  isOverdue: boolean;
  status: CheckupStatusKind;
  label: string;
}

export interface OverallReconciliationStatus {
  totalActive: number;
  checkedCount: number;
  overdueCount: number;
  isAnyOverdue: boolean;
  mostRecentCheckAt: string | null;
  summaryLabel: string;
}

export type ClueConfidence = 'high' | 'medium' | 'low';

export type DiscrepancyFixAction =
  | {
      kind: 'move_tx_account';
      transactionId: string;
      fromAccountId: string;
      toAccountId: string;
      buttonLabel: string;
    }
  | {
      kind: 'create_transfer';
      fromAccountId: string;
      toAccountId: string;
      amount: number;
      buttonLabel: string;
    }
  | {
      kind: 'flip_transfer';
      transactionId: string;
      buttonLabel: string;
    }
  | {
      kind: 'delete_duplicate';
      transactionId: string;
      buttonLabel: string;
    }
  | {
      kind: 'edit_transaction';
      transactionId: string;
      buttonLabel: string;
    };

export interface DiscrepancyClue {
  id: string;
  category:
    | 'mirror_swap'
    | 'mirror_transfer'
    | 'account_swap'
    | 'duplicate_tx'
    | 'flip_transfer'
    | 'pair_match'
    | 'unconfirmed_fx';
  confidence: ClueConfidence;
  title: string;
  subtitle: string;
  impactAmount: number;
  primaryTx?: Transaction;
  secondaryTx?: Transaction;
  fix: DiscrepancyFixAction;
}

const round2 = (n: number): number => Math.round(n * 100) / 100;

const parseIsoOrDate = (value?: string): number | null => {
  if (!value) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
};

const daysBetween = (earlierMs: number, laterMs: number): number => {
  if (laterMs <= earlierMs) return 0;
  return Math.floor((laterMs - earlierMs) / MS_PER_DAY);
};

export function getAccountCheckupStatus(
  account: Account,
  transactions: Transaction[],
  now: Date = new Date()
): AccountCheckupStatus {
  const nowMs = now.getTime();
  const reconciledMs = parseIsoOrDate(account.lastReconciledAt);

  if (reconciledMs !== null) {
    const daysSince = daysBetween(reconciledMs, nowMs);
    const isOverdue = daysSince >= OVERDUE_DAYS;
    let label = 'Checked today';
    if (daysSince === 1) label = 'Checked yesterday';
    else if (daysSince > 1 && daysSince < OVERDUE_DAYS) label = `Checked ${daysSince}d ago`;
    else if (isOverdue) label = `Overdue · ${daysSince}d ago`;

    return {
      accountId: account.id,
      lastReconciledAt: account.lastReconciledAt,
      lastReconciledBalance: account.lastReconciledBalance,
      daysSince,
      isOverdue,
      status: isOverdue ? 'overdue' : 'fresh',
      label,
    };
  }

  // Never reconciled yet: check account age or earliest transaction involving this account
  let earliestMs = parseIsoOrDate(account.createdAt);
  for (const tx of transactions) {
    if (tx.accountId === account.id || tx.toAccountId === account.id) {
      const txMs = parseIsoOrDate(tx.date) ?? parseIsoOrDate(tx.createdAt);
      if (txMs !== null && (earliestMs === null || txMs < earliestMs)) {
        earliestMs = txMs;
      }
    }
  }

  if (earliestMs !== null) {
    const ageDays = daysBetween(earliestMs, nowMs);
    if (ageDays >= OVERDUE_DAYS) {
      return {
        accountId: account.id,
        daysSince: null,
        isOverdue: true,
        status: 'overdue',
        label: 'Overdue · 7d+',
      };
    }
  }

  return {
    accountId: account.id,
    daysSince: null,
    isOverdue: false,
    status: 'never',
    label: 'Not checked yet',
  };
}

export function getOverallReconciliationStatus(
  accounts: Account[],
  transactions: Transaction[],
  now: Date = new Date()
): OverallReconciliationStatus {
  const active = accounts.filter(a => !a.isArchived);
  let checkedCount = 0;
  let overdueCount = 0;
  let mostRecentMs: number | null = null;
  let mostRecentCheckAt: string | null = null;

  for (const acc of active) {
    const st = getAccountCheckupStatus(acc, transactions, now);
    if (st.lastReconciledAt) {
      checkedCount++;
      const ms = parseIsoOrDate(st.lastReconciledAt);
      if (ms !== null && (mostRecentMs === null || ms > mostRecentMs)) {
        mostRecentMs = ms;
        mostRecentCheckAt = st.lastReconciledAt;
      }
    }
    if (st.isOverdue) {
      overdueCount++;
    }
  }

  let summaryLabel = 'Compare wallet & bank balances';
  if (active.length === 0) {
    summaryLabel = 'Add an account to start checking balances';
  } else if (overdueCount > 0) {
    summaryLabel =
      overdueCount === 1
        ? '1 account overdue (7d+)'
        : `${overdueCount} accounts overdue (7d+)`;
  } else if (mostRecentMs !== null) {
    const daysAgo = daysBetween(mostRecentMs, now.getTime());
    if (daysAgo === 0) {
      summaryLabel = 'All checked accounts up to date today';
    } else if (daysAgo === 1) {
      summaryLabel = 'Last balance check yesterday';
    } else {
      summaryLabel = `Last balance check ${daysAgo} days ago`;
    }
  } else {
    summaryLabel = 'No balance check recorded yet';
  }

  return {
    totalActive: active.length,
    checkedCount,
    overdueCount,
    isAnyOverdue: overdueCount > 0,
    mostRecentCheckAt,
    summaryLabel,
  };
}

export function findDiscrepancyClues(params: {
  targetAccount: Account;
  discrepancy: number; // actualBalance - skeiBalance
  accounts: Account[];
  transactions: Transaction[];
  siblingDiscrepancies?: Record<string, number>;
  formatMoney: (amount: number) => string;
  now?: Date;
}): DiscrepancyClue[] {
  const {
    targetAccount,
    discrepancy,
    accounts,
    transactions,
    siblingDiscrepancies = {},
    formatMoney,
    now = new Date(),
  } = params;

  const absGap = Math.abs(round2(discrepancy));
  if (absGap < 0.01) return [];

  const activeAccounts = accounts.filter(a => !a.isArchived);
  const siblingAccounts = activeAccounts.filter(a => a.id !== targetAccount.id);
  const accountMap = new Map(accounts.map(a => [a.id, a]));

  const cutoffMs = now.getTime() - 35 * MS_PER_DAY;
  const recentTxs = transactions
    .filter(tx => {
      if (tx.varianceTag === 'unrecovered_discount') return false;
      const ms = parseIsoOrDate(tx.date) ?? parseIsoOrDate(tx.createdAt);
      return ms === null || ms >= cutoffMs;
    })
    .sort((a, b) => b.date.localeCompare(a.date));

  const clues: DiscrepancyClue[] = [];
  const seenKeys = new Set<string>();

  const pushClue = (clue: DiscrepancyClue) => {
    if (seenKeys.has(clue.id)) return;
    seenKeys.add(clue.id);
    clues.push(clue);
  };

  // Prefer cash<->bank sibling pairing when choosing a likely target sibling
  const pickLikelySibling = (preferredDiffSign: 1 | -1, expectedAmt: number): Account | undefined => {
    // 1. Check sibling with matching opposite discrepancy entered in this wizard session
    for (const sib of siblingAccounts) {
      const sibDiff = siblingDiscrepancies[sib.id];
      if (typeof sibDiff === 'number' && Math.abs(sibDiff) >= 0.01) {
        if (preferredDiffSign > 0 && sibDiff > 0 && Math.abs(sibDiff - expectedAmt) <= 0.5) {
          return sib;
        }
        if (preferredDiffSign < 0 && sibDiff < 0 && Math.abs(Math.abs(sibDiff) - expectedAmt) <= 0.5) {
          return sib;
        }
      }
    }
    // 2. Otherwise prefer Cash if target is Bank/Card, or Default Bank if target is Cash
    if (targetAccount.type === 'cash') {
      return siblingAccounts.find(a => a.isDefault) || siblingAccounts.find(a => a.type === 'checking') || siblingAccounts[0];
    }
    return siblingAccounts.find(a => a.type === 'cash') || siblingAccounts.find(a => a.isDefault) || siblingAccounts[0];
  };

  // =========================================================================
  // 1. MIRROR GAP BETWEEN TWO CHECKED ACCOUNTS (Missing transfer or swap)
  // =========================================================================
  for (const sib of siblingAccounts) {
    const sibDiff = siblingDiscrepancies[sib.id];
    if (typeof sibDiff !== 'number' || Math.abs(sibDiff) < 0.01) continue;

    // Mirror if one is +X and the other is -X (within tolerance)
    if (Math.abs(discrepancy + sibDiff) <= Math.max(0.1, absGap * 0.03)) {
      const transferAmt = round2((absGap + Math.abs(sibDiff)) / 2);
      if (discrepancy < 0 && sibDiff > 0) {
        // Target is short, sibling is over -> missing transfer target -> sibling, OR expense logged on sibling that was paid by target
        pushClue({
          id: `mirror-xfr-out-${sib.id}`,
          category: 'mirror_transfer',
          confidence: 'high',
          title: `Missing transfer to ${sib.name}?`,
          subtitle: `${sib.name} was +${formatMoney(sibDiff)} over while ${targetAccount.name} is -${formatMoney(absGap)} short.`,
          impactAmount: transferAmt,
          fix: {
            kind: 'create_transfer',
            fromAccountId: targetAccount.id,
            toAccountId: sib.id,
            amount: transferAmt,
            buttonLabel: `Log transfer → ${sib.name}`,
          },
        });
      } else if (discrepancy > 0 && sibDiff < 0) {
        // Target is over, sibling is short -> missing transfer sibling -> target
        pushClue({
          id: `mirror-xfr-in-${sib.id}`,
          category: 'mirror_transfer',
          confidence: 'high',
          title: `Missing transfer from ${sib.name}?`,
          subtitle: `${sib.name} was -${formatMoney(Math.abs(sibDiff))} short while ${targetAccount.name} is +${formatMoney(absGap)} over.`,
          impactAmount: transferAmt,
          fix: {
            kind: 'create_transfer',
            fromAccountId: sib.id,
            toAccountId: targetAccount.id,
            amount: transferAmt,
            buttonLabel: `Log transfer from ${sib.name}`,
          },
        });
      }
    }
  }

  // =========================================================================
  // 2. SINGLE TRANSACTION LOGGED ON WRONG ACCOUNT (Cash <-> Bank swaps)
  // =========================================================================
  for (const tx of recentTxs) {
    const amt = round2(tx.amount);
    const deltaGap = Math.abs(amt - absGap);
    if (deltaGap > 0.05) continue;

    const txAccount = accountMap.get(tx.accountId);
    if (!txAccount) continue;

    if (discrepancy < 0) {
      // Skei balance is TOO HIGH on targetAccount (actual < skei)
      // Clue A: An expense matching |discrepancy| was logged under ANOTHER account instead of targetAccount
      if (tx.type === 'expense' && tx.accountId !== targetAccount.id) {
        const sibDiff = siblingDiscrepancies[tx.accountId];
        const hasMirror = typeof sibDiff === 'number' && sibDiff > 0 && Math.abs(sibDiff - amt) <= 0.1;
        pushClue({
          id: `swap-exp-in-${tx.id}`,
          category: hasMirror ? 'mirror_swap' : 'account_swap',
          confidence: hasMirror ? 'high' : 'medium',
          title: `Paid "${tx.note || 'Expense'}" with ${targetAccount.name} instead?`,
          subtitle: `${tx.date} · Currently on ${txAccount.name} (${formatMoney(amt)})${hasMirror ? ` · Matches ${txAccount.name}'s +${formatMoney(sibDiff!)} surplus` : ''}`,
          impactAmount: amt,
          primaryTx: tx,
          fix: {
            kind: 'move_tx_account',
            transactionId: tx.id,
            fromAccountId: tx.accountId,
            toAccountId: targetAccount.id,
            buttonLabel: `Move to ${targetAccount.name}`,
          },
        });
      }

      // Clue B: An income matching |discrepancy| was logged on targetAccount instead of another account
      if (tx.type === 'income' && tx.accountId === targetAccount.id) {
        const destSib = pickLikelySibling(1, amt);
        if (destSib) {
          const sibDiff = siblingDiscrepancies[destSib.id];
          const hasMirror = typeof sibDiff === 'number' && sibDiff > 0 && Math.abs(sibDiff - amt) <= 0.1;
          pushClue({
            id: `swap-inc-out-${tx.id}`,
            category: hasMirror ? 'mirror_swap' : 'account_swap',
            confidence: hasMirror ? 'high' : 'low',
            title: `Was "${tx.note || 'Income'}" received in ${destSib.name}?`,
            subtitle: `${tx.date} · Currently on ${targetAccount.name} (${formatMoney(amt)})`,
            impactAmount: amt,
            primaryTx: tx,
            fix: {
              kind: 'move_tx_account',
              transactionId: tx.id,
              fromAccountId: targetAccount.id,
              toAccountId: destSib.id,
              buttonLabel: `Move to ${destSib.name}`,
            },
          });
        }
      }
    } else {
      // discrepancy > 0: Skei balance is TOO LOW on targetAccount (actual > skei)
      // Clue A: An expense matching discrepancy was logged on targetAccount, actually paid from another account
      if (tx.type === 'expense' && tx.accountId === targetAccount.id) {
        const destSib = pickLikelySibling(-1, amt);
        if (destSib) {
          const sibDiff = siblingDiscrepancies[destSib.id];
          const hasMirror = typeof sibDiff === 'number' && sibDiff < 0 && Math.abs(Math.abs(sibDiff) - amt) <= 0.1;
          pushClue({
            id: `swap-exp-out-${tx.id}`,
            category: hasMirror ? 'mirror_swap' : 'account_swap',
            confidence: hasMirror ? 'high' : 'medium',
            title: `Paid "${tx.note || 'Expense'}" with ${destSib.name} instead?`,
            subtitle: `${tx.date} · Currently on ${targetAccount.name} (${formatMoney(amt)})${hasMirror ? ` · Matches ${destSib.name}'s -${formatMoney(Math.abs(sibDiff!))} shortfall` : ''}`,
            impactAmount: amt,
            primaryTx: tx,
            fix: {
              kind: 'move_tx_account',
              transactionId: tx.id,
              fromAccountId: targetAccount.id,
              toAccountId: destSib.id,
              buttonLabel: `Move to ${destSib.name}`,
            },
          });
        }
      }

      // Clue B: An income matching discrepancy was logged on ANOTHER account instead of targetAccount
      if (tx.type === 'income' && tx.accountId !== targetAccount.id) {
        const sibDiff = siblingDiscrepancies[tx.accountId];
        const hasMirror = typeof sibDiff === 'number' && sibDiff < 0 && Math.abs(Math.abs(sibDiff) - amt) <= 0.1;
        pushClue({
          id: `swap-inc-in-${tx.id}`,
          category: hasMirror ? 'mirror_swap' : 'account_swap',
          confidence: hasMirror ? 'high' : 'medium',
          title: `Was "${tx.note || 'Income'}" received in ${targetAccount.name}?`,
          subtitle: `${tx.date} · Currently on ${txAccount.name} (${formatMoney(amt)})`,
          impactAmount: amt,
          primaryTx: tx,
          fix: {
            kind: 'move_tx_account',
            transactionId: tx.id,
            fromAccountId: tx.accountId,
            toAccountId: targetAccount.id,
            buttonLabel: `Move to ${targetAccount.name}`,
          },
        });
      }
    }
  }

  // =========================================================================
  // 3. REVERSED TRANSFER DIRECTION (2x transfer amount = |discrepancy|)
  // =========================================================================
  for (const tx of recentTxs) {
    if (tx.type !== 'transfer' || !tx.toAccountId) continue;
    const recv = typeof tx.receivedAmount === 'number' ? tx.receivedAmount : tx.amount;

    if (discrepancy > 0 && tx.accountId === targetAccount.id) {
      if (Math.abs(tx.amount + recv - absGap) <= 0.05) {
        const other = accountMap.get(tx.toAccountId);
        pushClue({
          id: `flip-xfr-${tx.id}`,
          category: 'flip_transfer',
          confidence: 'high',
          title: `Transfer direction reversed?`,
          subtitle: `${tx.date} · ${targetAccount.name} → ${other?.name || 'Account'} (${formatMoney(tx.amount)})`,
          impactAmount: tx.amount + recv,
          primaryTx: tx,
          fix: {
            kind: 'flip_transfer',
            transactionId: tx.id,
            buttonLabel: 'Flip Direction',
          },
        });
      }
    } else if (discrepancy < 0 && tx.toAccountId === targetAccount.id) {
      if (Math.abs(tx.amount + recv - absGap) <= 0.05) {
        const other = accountMap.get(tx.accountId);
        pushClue({
          id: `flip-xfr-${tx.id}`,
          category: 'flip_transfer',
          confidence: 'high',
          title: `Transfer direction reversed?`,
          subtitle: `${tx.date} · ${other?.name || 'Account'} → ${targetAccount.name} (${formatMoney(tx.amount)})`,
          impactAmount: tx.amount + recv,
          primaryTx: tx,
          fix: {
            kind: 'flip_transfer',
            transactionId: tx.id,
            buttonLabel: 'Flip Direction',
          },
        });
      }
    }
  }

  // =========================================================================
  // 4. DUPLICATE ENTRIES ON TARGET ACCOUNT
  // =========================================================================
  const targetTxs = recentTxs.filter(
    tx => tx.accountId === targetAccount.id || tx.toAccountId === targetAccount.id
  );

  for (let i = 0; i < targetTxs.length; i++) {
    const a = targetTxs[i];
    const aAmt = a.type === 'transfer' && a.toAccountId === targetAccount.id
      ? (a.receivedAmount ?? a.amount)
      : a.amount;
    if (Math.abs(aAmt - absGap) > 0.05) continue;

    // Does deleting `a` fix the sign?
    const fixesGap =
      (discrepancy > 0 && (a.type === 'expense' || (a.type === 'transfer' && a.accountId === targetAccount.id))) ||
      (discrepancy < 0 && (a.type === 'income' || (a.type === 'transfer' && a.toAccountId === targetAccount.id)));
    if (!fixesGap) continue;

    const aDateMs = parseIsoOrDate(a.date) ?? 0;
    const dupPartner = targetTxs.find((b, j) => {
      if (j <= i || b.type !== a.type) return false;
      const bAmt = b.type === 'transfer' && b.toAccountId === targetAccount.id
        ? (b.receivedAmount ?? b.amount)
        : b.amount;
      if (Math.abs(bAmt - aAmt) > 0.01) return false;
      const bDateMs = parseIsoOrDate(b.date) ?? 0;
      return Math.abs(aDateMs - bDateMs) <= 3 * MS_PER_DAY;
    });

    if (dupPartner) {
      pushClue({
        id: `dup-${a.id}`,
        category: 'duplicate_tx',
        confidence: 'high',
        title: `Possible duplicate "${a.note || a.type}"`,
        subtitle: `${a.date} & ${dupPartner.date} · Logged twice for ${formatMoney(aAmt)}`,
        impactAmount: aAmt,
        primaryTx: a,
        secondaryTx: dupPartner,
        fix: {
          kind: 'delete_duplicate',
          transactionId: a.id,
          buttonLabel: 'Delete Duplicate',
        },
      });
    }
  }

  // =========================================================================
  // 5. TWO-TRANSACTION COMBINATION MATCH (Last 14 days, when no exact single match)
  // =========================================================================
  if (clues.length === 0) {
    const twoWeekCutoff = now.getTime() - 14 * MS_PER_DAY;
    const candidates = recentTxs
      .filter(tx => {
        const ms = parseIsoOrDate(tx.date) ?? 0;
        if (ms < twoWeekCutoff) return false;
        if (discrepancy < 0) {
          return tx.type === 'expense' && tx.accountId !== targetAccount.id;
        }
        return tx.type === 'expense' && tx.accountId === targetAccount.id;
      })
      .slice(0, 32);

    outer: for (let i = 0; i < candidates.length; i++) {
      for (let j = i + 1; j < candidates.length; j++) {
        const sum = round2(candidates[i].amount + candidates[j].amount);
        if (Math.abs(sum - absGap) <= 0.05) {
          const tx1 = candidates[i];
          const tx2 = candidates[j];
          const acc1 = accountMap.get(tx1.accountId)?.name || 'Account';
          pushClue({
            id: `pair-${tx1.id}-${tx2.id}`,
            category: 'pair_match',
            confidence: 'low',
            title: `Two movements sum to ${formatMoney(sum)}`,
            subtitle: `"${tx1.note || 'Expense'}" (${formatMoney(tx1.amount)}) + "${tx2.note || 'Expense'}" (${formatMoney(tx2.amount)}) on ${acc1}`,
            impactAmount: sum,
            primaryTx: tx1,
            secondaryTx: tx2,
            fix: {
              kind: 'edit_transaction',
              transactionId: tx1.id,
              buttonLabel: 'Inspect Entry',
            },
          });
          break outer;
        }
      }
    }
  }

  // =========================================================================
  // 6. UNCONFIRMED FOREIGN EXCHANGE RATES ON TARGET ACCOUNT
  // =========================================================================
  for (const tx of targetTxs) {
    if (!tx.isRateUnconfirmed) continue;
    pushClue({
      id: `fx-${tx.id}`,
      category: 'unconfirmed_fx',
      confidence: 'medium',
      title: `Unconfirmed FX rate on "${tx.note || 'Movement'}"`,
      subtitle: `${tx.date} · Estimated ${formatMoney(tx.amount)}${tx.originalAmount && tx.originalCurrency ? ` (${tx.originalAmount} ${tx.originalCurrency})` : ''}`,
      impactAmount: tx.amount,
      primaryTx: tx,
      fix: {
        kind: 'edit_transaction',
        transactionId: tx.id,
        buttonLabel: 'Confirm Rate',
      },
    });
  }

  const weight: Record<ClueConfidence, number> = { high: 3, medium: 2, low: 1 };
  return clues
    .sort((a, b) => weight[b.confidence] - weight[a.confidence])
    .slice(0, 6);
}
