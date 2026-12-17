import React, { useEffect, useMemo, useState } from 'react';
import { Check, Clock, Sliders, Users, X } from 'lucide-react';
import { useLedger } from '../context/LedgerContext';
import { Transaction, TransactionSubItem } from '../types';
import { getCurrencySymbol } from '../utils/currencies';
import {
  normalizeDecimalInput,
  numberToInputString,
  parseItalianNumber,
  round2,
  roundDecimalString,
} from '../utils/format';
import { TRANSLATIONS } from '../utils/i18n';
import { CustomSelect } from './CustomSelect';
import { ResponsiveSheet } from './ResponsiveSheet';
import { SharedAvatarStack } from './SharedAvatarStack';

interface OwedAssignModalProps {
  transaction: Transaction | null;
  onClose: () => void;
  onSaveOwed: (partial: Partial<Transaction>) => void;
  onOpenManagePeople?: () => void;
  zIndexClass?: string;
}

interface SubOwedDraft {
  id: string;
  name: string;
  amountMain: number;
  amountOrig: number;
  owedByPersonId: string;
  owedAmountStr: string;
  isSettled?: boolean;
  settledAt?: string;
  settledRepaymentId?: string;
}

export const OwedAssignModal: React.FC<OwedAssignModalProps> = ({
  transaction,
  onClose,
  onSaveOwed,
  onOpenManagePeople,
  zIndexClass = 'z-[90]',
}) => {
  const {
    people,
    derivedSharedPeople,
    sharedPersonMembers,
    mainCurrency,
    formatCurrency,
    language,
  } = useLedger();

  const t = TRANSLATIONS[language];
  const isIt = language === 'it';

  const txMainCurrency = transaction?.mainCurrency || mainCurrency;
  const origCurr = transaction?.originalCurrency || txMainCurrency;
  const isForeign = Boolean(transaction && origCurr !== txMainCurrency);
  const activeCurr = isForeign ? origCurr : txMainCurrency;
  const activeSym = getCurrencySymbol(activeCurr);
  const fxRate =
    transaction?.exchangeRate && transaction.exchangeRate > 0 ? transaction.exchangeRate : 1;

  const hasPerSubItemOwed = Boolean(
    transaction?.subItems &&
      transaction.subItems.length > 0 &&
      transaction.subItems.some(s => Boolean(s.owedByPersonId))
  );

  const activeTotal = transaction
    ? isForeign
      ? Number(transaction.originalAmount ?? transaction.amount) || 0
      : Number(transaction.amount) || 0
    : 0;

  const allPeople = useMemo(() => {
    const map = new Map<string, (typeof people)[number]>();
    for (const p of people) map.set(p.id, p);
    for (const p of derivedSharedPeople) {
      if (!map.has(p.id)) map.set(p.id, p);
    }
    return Array.from(map.values()).filter(
      p => !p.isArchived || p.id === transaction?.owedByPersonId
    );
  }, [people, derivedSharedPeople, transaction]);

  const [personId, setPersonId] = useState<string>('');
  const [owedAmountStr, setOwedAmountStr] = useState<string>('');
  const [subDrafts, setSubDrafts] = useState<SubOwedDraft[]>([]);

  useEffect(() => {
    if (!transaction) return;

    if (hasPerSubItemOwed && transaction.subItems) {
      setSubDrafts(
        transaction.subItems.map(sub => {
          const amtMain = Number(sub.amount) || 0;
          const amtOrig = isForeign
            ? Number(sub.originalAmount ?? (fxRate > 0 ? round2(amtMain / fxRate) : amtMain)) || 0
            : amtMain;
          const owedVal = isForeign
            ? sub.originalOwedAmount ??
              (sub.owedAmount !== undefined && fxRate > 0 ? round2(sub.owedAmount / fxRate) : amtOrig)
            : sub.owedAmount ?? amtMain;
          return {
            id: sub.id,
            name: sub.name,
            amountMain: amtMain,
            amountOrig: amtOrig,
            owedByPersonId: sub.owedByPersonId || '',
            owedAmountStr: sub.owedByPersonId ? numberToInputString(owedVal) : '',
            isSettled: sub.isSettled,
            settledAt: sub.settledAt,
            settledRepaymentId: sub.settledRepaymentId,
          };
        })
      );
      setPersonId('');
      setOwedAmountStr('');
      return;
    }

    setSubDrafts([]);
    setPersonId(transaction.owedByPersonId || '');
    if (transaction.owedByPersonId) {
      const initialOwed = isForeign
        ? transaction.originalOwedAmount ??
          (transaction.owedAmount !== undefined && fxRate > 0
            ? round2(transaction.owedAmount / fxRate)
            : activeTotal)
        : transaction.owedAmount ?? activeTotal;
      setOwedAmountStr(numberToInputString(initialOwed));
    } else {
      setOwedAmountStr('');
    }
  }, [transaction, hasPerSubItemOwed, isForeign, fxRate, activeTotal]);

  useEffect(() => {
    if (!transaction) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (document.querySelector('[role="listbox"]')) return;
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [transaction, onClose]);

  const parsedParentOwed = owedAmountStr.trim()
    ? round2(parseItalianNumber(owedAmountStr))
    : activeTotal;
  const isParentOwedExceeded = Boolean(
    !hasPerSubItemOwed && personId && parsedParentOwed > activeTotal + 0.005
  );
  const isAnySubExceeded =
    hasPerSubItemOwed &&
    subDrafts.some(d => {
      if (!d.owedByPersonId) return false;
      const cap = isForeign ? d.amountOrig : d.amountMain;
      const val = d.owedAmountStr.trim() ? round2(parseItalianNumber(d.owedAmountStr)) : cap;
      return val > cap + 0.005;
    });

  const handleSelectPerson = (nextId: string) => {
    if (nextId === personId) {
      setPersonId('');
      setOwedAmountStr('');
      return;
    }
    setPersonId(nextId);
    if (!owedAmountStr.trim() || !personId) {
      setOwedAmountStr(numberToInputString(activeTotal));
    }
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!transaction || isParentOwedExceeded || isAnySubExceeded) return;

    if (hasPerSubItemOwed && transaction.subItems) {
      const nextSubItems: TransactionSubItem[] = transaction.subItems.map((origSub, idx) => {
        const draft = subDrafts[idx];
        if (!draft || !draft.owedByPersonId) {
          const {
            owedByPersonId: _p,
            owedByPersonSnapshot: _snap,
            owedAmount: _oa,
            originalOwedAmount: _ooa,
            isSettled: _is,
            settledAt: _sa,
            settledRepaymentId: _sr,
            ...rest
          } = origSub;
          return rest;
        }
        const cap = isForeign ? draft.amountOrig : draft.amountMain;
        const parsed = draft.owedAmountStr.trim()
          ? round2(parseItalianNumber(draft.owedAmountStr))
          : cap;
        const clamped = round2(Math.min(Math.max(0, Number.isFinite(parsed) ? parsed : cap), cap));
        const mainOwed = isForeign
          ? Math.min(draft.amountMain, round2(clamped * fxRate))
          : Math.min(draft.amountMain, clamped);
        const origOwed = isForeign ? clamped : undefined;
        const samePerson = draft.owedByPersonId === origSub.owedByPersonId;

        return {
          ...origSub,
          owedByPersonId: draft.owedByPersonId,
          owedAmount: mainOwed,
          originalOwedAmount: origOwed,
          isSettled: samePerson ? Boolean(origSub.isSettled) : false,
          settledAt: samePerson ? origSub.settledAt : undefined,
          settledRepaymentId: samePerson ? origSub.settledRepaymentId : undefined,
        };
      });

      onSaveOwed({
        subItems: nextSubItems,
        owedByPersonId: undefined,
        owedAmount: undefined,
        originalOwedAmount: undefined,
        isSettled: undefined,
      });
      onClose();
      return;
    }

    if (!personId) {
      onSaveOwed({
        owedByPersonId: undefined,
        owedAmount: undefined,
        originalOwedAmount: undefined,
        isSettled: undefined,
      });
      onClose();
      return;
    }

    const clampedInput = round2(
      Math.min(Math.max(0, Number.isFinite(parsedParentOwed) ? parsedParentOwed : activeTotal), activeTotal)
    );
    const numMainTotal = Number(transaction.amount) || 0;
    const numMainOwed = isForeign
      ? Math.min(numMainTotal, round2(clampedInput * fxRate))
      : Math.min(numMainTotal, clampedInput);
    const numOrigOwed = isForeign ? clampedInput : undefined;
    const samePerson = personId === transaction.owedByPersonId;

    onSaveOwed({
      owedByPersonId: personId,
      owedAmount: numMainOwed,
      originalOwedAmount: numOrigOwed,
      isSettled: samePerson ? Boolean(transaction.isSettled) : false,
    });
    onClose();
  };

  return (
    <ResponsiveSheet
      isOpen={!!transaction}
      onClose={onClose}
      zIndexClass={zIndexClass}
      maxWidthClass="sm:max-w-md"
    >
      {transaction && (
        <form
          onSubmit={handleSave}
          className="p-4 pt-2 sm:p-5 flex flex-col min-h-0 flex-1 pb-[max(1rem,env(safe-area-inset-bottom))] sm:pb-5"
        >
          {/* Header */}
          <div className="flex items-center justify-between pb-3 border-b border-zinc-100 dark:border-zinc-800 mb-3 shrink-0">
            <div className="min-w-0 pr-2">
              <h3 className="text-sm font-bold text-zinc-950 dark:text-white flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                <span>{isIt ? 'Modifica Rimborso / Quota' : 'Edit Owed / Split'}</span>
              </h3>
              <p className="text-xs text-zinc-400 dark:text-zinc-500 truncate mt-0.5">
                {transaction.note || (isIt ? 'Movimento' : 'Movement')} ·{' '}
                {formatCurrency(transaction.amount, txMainCurrency)}
              </p>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {onOpenManagePeople && (
                <button
                  type="button"
                  onClick={onOpenManagePeople}
                  className="text-xs font-semibold text-zinc-700 dark:text-zinc-200 hover:text-zinc-950 dark:hover:text-white flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 transition-colors cursor-pointer"
                >
                  <Sliders className="w-3 h-3" />
                  <span>{isIt ? 'Gestisci' : 'Manage'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="p-1.5 text-zinc-400 hover:text-zinc-900 dark:hover:text-white rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                aria-label={t.common.close}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Content */}
          <div className="overflow-y-auto overscroll-contain space-y-3.5 flex-1 min-h-0 pr-0.5">
            {hasPerSubItemOwed ? (
              <div className="space-y-2.5">
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                  {isIt
                    ? 'Questa spesa multipla ha quote assegnate per singola voce:'
                    : 'This grouped expense has per-item owed splits:'}
                </p>
                {subDrafts.map((sub, idx) => {
                  const cap = isForeign ? sub.amountOrig : sub.amountMain;
                  const parsed = sub.owedAmountStr.trim()
                    ? round2(parseItalianNumber(sub.owedAmountStr))
                    : cap;
                  const exceeded = Boolean(sub.owedByPersonId && parsed > cap + 0.005);

                  return (
                    <div
                      key={sub.id}
                      className="p-3 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-800/50 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                          {sub.name}
                        </span>
                        <span className="font-mono font-bold tabular-nums text-zinc-600 dark:text-zinc-300 shrink-0">
                          {formatCurrency(cap, activeCurr)}
                        </span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <CustomSelect
                          size="compact"
                          surface="card"
                          triggerClassName="h-9 rounded-xl"
                          value={sub.owedByPersonId}
                          onChange={nextPid => {
                            setSubDrafts(prev =>
                              prev.map((row, rIdx) =>
                                rIdx === idx
                                  ? {
                                      ...row,
                                      owedByPersonId: nextPid,
                                      owedAmountStr: nextPid
                                        ? row.owedAmountStr || numberToInputString(cap)
                                        : '',
                                    }
                                  : row
                              )
                            );
                          }}
                          ariaLabel={`${t.quickLog.owedBy} — ${sub.name}`}
                          options={[
                            { value: '', label: isIt ? 'Nessuno' : 'None' },
                            ...allPeople.map(p => ({
                              value: p.id,
                              label: p.name,
                            })),
                          ]}
                        />

                        {sub.owedByPersonId && (
                          <div className="flex items-center gap-1.5">
                            <input
                              type="text"
                              inputMode="decimal"
                              value={sub.owedAmountStr}
                              onChange={e => {
                                const val = normalizeDecimalInput(e.target.value);
                                setSubDrafts(prev =>
                                  prev.map((row, rIdx) =>
                                    rIdx === idx ? { ...row, owedAmountStr: val } : row
                                  )
                                );
                              }}
                              onBlur={() => {
                                setSubDrafts(prev =>
                                  prev.map((row, rIdx) =>
                                    rIdx === idx && row.owedAmountStr.trim()
                                      ? {
                                          ...row,
                                          owedAmountStr: roundDecimalString(
                                            row.owedAmountStr,
                                            false
                                          ),
                                        }
                                      : row
                                  )
                                );
                              }}
                              className={`h-9 flex-1 min-w-0 px-2.5 rounded-xl bg-white dark:bg-zinc-900 border font-mono text-xs tabular-nums focus:outline-none ${
                                exceeded
                                  ? 'border-rose-500 text-rose-600 dark:text-rose-400'
                                  : 'border-zinc-200 dark:border-zinc-700 text-zinc-900 dark:text-zinc-100'
                              }`}
                              placeholder="0,00"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                setSubDrafts(prev =>
                                  prev.map((row, rIdx) =>
                                    rIdx === idx
                                      ? { ...row, owedAmountStr: numberToInputString(cap) }
                                      : row
                                  )
                                )
                              }
                              className="h-9 px-2 rounded-xl text-[10px] font-semibold bg-zinc-200/70 dark:bg-zinc-700 text-zinc-700 dark:text-zinc-200 cursor-pointer"
                            >
                              100%
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setSubDrafts(prev =>
                                  prev.map((row, rIdx) =>
                                    rIdx === idx
                                      ? {
                                          ...row,
                                          owedAmountStr: numberToInputString(round2(cap / 2)),
                                        }
                                      : row
                                  )
                                )
                              }
                              className="h-9 px-2 rounded-xl text-[10px] font-semibold bg-zinc-200/70 dark:bg-zinc-700 text-zinc-700 dark:text-zinc-200 cursor-pointer"
                            >
                              50%
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <>
                {/* Person Picker */}
                <div>
                  <label className="block font-bold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider text-[10px] mb-1.5">
                    {isIt ? 'Chi ti deve questa quota?' : 'Who owes you?'}
                  </label>
                  {allPeople.length === 0 ? (
                    <div className="p-4 text-center rounded-2xl border border-dashed border-zinc-200 dark:border-zinc-800 text-xs text-zinc-500 dark:text-zinc-400">
                      {isIt ? 'Nessuna persona configurata.' : 'No people added yet.'}
                    </div>
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setPersonId('');
                          setOwedAmountStr('');
                        }}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all cursor-pointer ${
                          !personId
                            ? 'bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 border-zinc-950 dark:border-zinc-100'
                            : 'bg-zinc-50 dark:bg-zinc-800/70 text-zinc-600 dark:text-zinc-300 border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                        }`}
                      >
                        <span>{isIt ? 'Nessuno' : 'None'}</span>
                      </button>

                      {allPeople.map(p => {
                        const isSelected = personId === p.id;
                        const members = sharedPersonMembers[p.id] || [];
                        return (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => handleSelectPerson(p.id)}
                            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all cursor-pointer ${
                              isSelected
                                ? 'bg-amber-500 dark:bg-amber-600 text-white border-amber-500 dark:border-amber-600 shadow-xs'
                                : 'bg-amber-50/75 dark:bg-amber-950/30 text-amber-900 dark:text-amber-300 border-amber-200/80 dark:border-amber-800/60 hover:bg-amber-100 dark:hover:bg-amber-900/45'
                            }`}
                          >
                            <Users className="w-3 h-3 shrink-0" />
                            <span>{p.name}</span>
                            {members.length > 0 && (
                              <SharedAvatarStack members={members} size="xs" max={2} />
                            )}
                            {isSelected && <Check className="w-3 h-3 stroke-[2.5]" />}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Amount & Split Chips */}
                {personId && (
                  <div className="space-y-2.5 pt-1">
                    <div>
                      <label className="block font-bold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider text-[10px] mb-1">
                        {t.quickLog.owedAmountLabel} ({activeSym}
                        {isForeign ? ` ${activeCurr}` : ''})
                      </label>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={owedAmountStr}
                        onChange={e => setOwedAmountStr(normalizeDecimalInput(e.target.value))}
                        onBlur={() => {
                          if (owedAmountStr.trim()) {
                            setOwedAmountStr(roundDecimalString(owedAmountStr, false));
                          }
                        }}
                        placeholder="0,00"
                        className={`w-full px-3 py-2 bg-zinc-50 dark:bg-zinc-800 border rounded-xl font-mono text-sm font-bold text-zinc-950 dark:text-zinc-100 focus:outline-none tabular-nums ${
                          isParentOwedExceeded
                            ? 'border-rose-500 text-rose-600 dark:text-rose-400 focus:border-rose-500'
                            : 'border-zinc-200 dark:border-zinc-700 focus:border-zinc-950 dark:focus:border-zinc-300'
                        }`}
                      />
                      <div className="flex items-center gap-1.5 mt-2 flex-wrap">
                        <button
                          type="button"
                          onClick={() => setOwedAmountStr(numberToInputString(activeTotal))}
                          className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-zinc-100 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-200 dark:hover:bg-zinc-700 transition-colors cursor-pointer"
                        >
                          100% ({formatCurrency(activeTotal, activeCurr)})
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setOwedAmountStr(numberToInputString(round2(activeTotal / 2)))
                          }
                          className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-zinc-100 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-200 dark:hover:bg-zinc-700 transition-colors cursor-pointer"
                        >
                          50% ({formatCurrency(round2(activeTotal / 2), activeCurr)})
                        </button>
                      </div>
                    </div>

                    <div
                      className={`w-full px-3 py-2 rounded-xl text-xs font-semibold border flex items-center justify-center gap-1.5 ${
                        transaction.isSettled && personId === transaction.owedByPersonId
                          ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/60'
                          : 'bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-300 border-amber-200 dark:border-amber-800/60'
                      }`}
                    >
                      {transaction.isSettled && personId === transaction.owedByPersonId ? (
                        <>
                          <Check className="w-3.5 h-3.5 shrink-0" />
                          <span>{isIt ? 'Saldato' : 'Repaid & Settled'}</span>
                        </>
                      ) : (
                        <>
                          <Clock className="w-3.5 h-3.5 shrink-0" />
                          <span>{isIt ? 'In attesa di rimborso' : 'Awaiting Repayment'}</span>
                        </>
                      )}
                    </div>

                    {isParentOwedExceeded && (
                      <div
                        role="alert"
                        className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 text-rose-700 dark:text-rose-300 text-[11px] font-semibold"
                      >
                        {t.validation.owedExceedsAmount} ({formatCurrency(activeTotal, activeCurr)})
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </div>

          {/* Footer */}
          <div className="pt-3 mt-3 border-t border-zinc-100 dark:border-zinc-800 flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 py-2 text-xs font-semibold border border-zinc-200 dark:border-zinc-700 rounded-xl text-zinc-600 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
            >
              {t.common.cancel}
            </button>
            <button
              type="submit"
              disabled={isParentOwedExceeded || isAnySubExceeded}
              className="flex-1 py-2 text-xs font-semibold rounded-xl bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-zinc-200 disabled:opacity-40 disabled:cursor-not-allowed shadow-xs transition-colors cursor-pointer"
            >
              {t.common.save}
            </button>
          </div>
        </form>
      )}
    </ResponsiveSheet>
  );
};
