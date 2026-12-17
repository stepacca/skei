import { RecurringMovement, Transaction } from '../types';
import { AppLanguage } from './i18n';

/**
 * Format a YYYY-MM-DD Date object safely without timezone shift
 */
export function formatDate(d: Date): string {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Parse YYYY-MM-DD safely into a local Date at 00:00:00
 */
export function parseDate(dateStr: string): Date {
  const [year, month, day] = dateStr.split('-').map(Number);
  return new Date(year, month - 1, day, 0, 0, 0, 0);
}

/**
 * Get the number of days in a given month of a given year
 */
export function getDaysInMonth(year: number, monthZeroIndexed: number): number {
  return new Date(year, monthZeroIndexed + 1, 0).getDate();
}

/**
 * Advance a date by N days
 */
export function addDays(d: Date, days: number): Date {
  const result = new Date(d);
  result.setDate(result.getDate() + days);
  return result;
}

/**
 * Advance a date by N months, preserving the target day of month (clamped to month end)
 */
export function addMonths(d: Date, months: number, targetDayOfMonth?: number): Date {
  const currentTargetDay = targetDayOfMonth !== undefined ? targetDayOfMonth : d.getDate();
  const newYear = d.getFullYear();
  const newMonth = d.getMonth() + months;

  const candidateDate = new Date(newYear, newMonth, 1);
  const maxDays = getDaysInMonth(candidateDate.getFullYear(), candidateDate.getMonth());
  const actualDay = Math.min(currentTargetDay, maxDays);

  return new Date(candidateDate.getFullYear(), candidateDate.getMonth(), actualDay, 0, 0, 0, 0);
}

/**
 * Advance a date by N years, preserving target day & month
 */
export function addYears(d: Date, years: number, targetDayOfMonth?: number): Date {
  const targetDay = targetDayOfMonth !== undefined ? targetDayOfMonth : d.getDate();
  const targetMonth = d.getMonth();
  const targetYear = d.getFullYear() + years;

  const maxDays = getDaysInMonth(targetYear, targetMonth);
  const actualDay = Math.min(targetDay, maxDays);

  return new Date(targetYear, targetMonth, actualDay, 0, 0, 0, 0);
}

/**
 * Compute the next due date after a given date string for a recurring movement rule
 */
export function computeNextDueDate(rule: RecurringMovement, fromDateStr: string): string {
  const fromDate = parseDate(fromDateStr);
  const interval = Math.max(1, rule.interval || 1);

  let nextDate: Date;

  switch (rule.frequency) {
    case 'daily':
      nextDate = addDays(fromDate, interval);
      break;

    case 'weekly':
      nextDate = addDays(fromDate, interval * 7);
      break;

    case 'monthly':
      nextDate = addMonths(fromDate, interval, rule.dayOfMonth);
      break;

    case 'yearly':
      nextDate = addYears(fromDate, interval, rule.dayOfMonth);
      break;

    case 'custom':
    default:
      nextDate = addDays(fromDate, interval);
      break;
  }

  return formatDate(nextDate);
}

/**
 * Collect all due dates between rule.nextDueDate and today (inclusive).
 * Safely caps at 60 instances to prevent any infinite loop.
 */
export function getPastDueDates(rule: RecurringMovement, todayStr: string): string[] {
  if (!rule.isActive) return [];

  const dueDates: string[] = [];
  let currentDue = rule.nextDueDate || rule.startDate;

  const today = parseDate(todayStr);
  const endDate = rule.endDate ? parseDate(rule.endDate) : null;

  let iterations = 0;
  const maxIterations = 60;

  while (iterations < maxIterations) {
    const dueObj = parseDate(currentDue);

    // If past today, stop
    if (dueObj.getTime() > today.getTime()) {
      break;
    }

    // If past end date, stop
    if (endDate && dueObj.getTime() > endDate.getTime()) {
      break;
    }

    // If this date is strictly after lastGeneratedDate (or there was no lastGeneratedDate)
    if (!rule.lastGeneratedDate || currentDue > rule.lastGeneratedDate) {
      dueDates.push(currentDue);
    }

    // Advance to next due date
    const next = computeNextDueDate(rule, currentDue);
    if (next <= currentDue) {
      // Guard against non-advancing dates
      currentDue = formatDate(addDays(dueObj, 1));
    } else {
      currentDue = next;
    }

    iterations++;
  }

  return dueDates;
}

/**
 * Construct an automated transaction from a recurring rule on a given execution date
 */
export function createTransactionFromRecurring(
  rule: RecurringMovement,
  dateStr: string
): Omit<Transaction, 'id' | 'createdAt'> & { id: string; createdAt: string } {
  const cleanTags = Array.from(new Set([...(rule.tags || []), 'recurring']));

  return {
    id: `tx-rec-${rule.id}-${dateStr}`,
    type: rule.type,
    amount: rule.amount,
    date: dateStr,
    accountId: rule.accountId,
    toAccountId: rule.type === 'transfer' ? rule.toAccountId : undefined,
    categoryId: rule.categoryId,
    subcategoryId: rule.subcategoryId,
    groupId: rule.groupId,
    occasionGroupId: rule.occasionGroupId,
    note: rule.note || (rule.type === 'transfer' ? 'Scheduled Transfer' : 'Recurring Movement'),
    notes: rule.notes,
    tags: cleanTags,
    recurringRuleId: rule.id,
    createdAt: new Date().toISOString(),
  };
}

/**
 * Format natural language frequency description
 */
export function formatFrequencyLabel(rule: RecurringMovement, language: AppLanguage = 'en'): string {
  const interval = rule.interval || 1;
  const daysOfWeek =
    language === 'it'
      ? ['domenica', 'lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato']
      : ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

  switch (rule.frequency) {
    case 'daily':
      if (language === 'it') {
        return interval === 1 ? 'Ogni giorno' : `Ogni ${interval} giorni`;
      }
      return interval === 1 ? 'Every day' : `Every ${interval} days`;

    case 'weekly':
      if (rule.dayOfWeek !== undefined && daysOfWeek[rule.dayOfWeek]) {
        if (language === 'it') {
          return interval === 1
            ? `Ogni settimana (${daysOfWeek[rule.dayOfWeek]})`
            : `Ogni ${interval} settimane (${daysOfWeek[rule.dayOfWeek]})`;
        }
        return interval === 1
          ? `Weekly on ${daysOfWeek[rule.dayOfWeek]}`
          : `Every ${interval} weeks on ${daysOfWeek[rule.dayOfWeek]}`;
      }
      if (language === 'it') {
        return interval === 1 ? 'Ogni settimana' : `Ogni ${interval} settimane`;
      }
      return interval === 1 ? 'Every week' : `Every ${interval} weeks`;

    case 'monthly': {
      if (language === 'it') {
        const day = rule.dayOfMonth || 1;
        return interval === 1
          ? `Ogni mese il ${day}`
          : `Ogni ${interval} mesi il ${day}`;
      }
      const daySuffix = getDayOrdinal(rule.dayOfMonth || 1);
      return interval === 1
        ? `Monthly on the ${daySuffix}`
        : `Every ${interval} months on the ${daySuffix}`;
    }

    case 'yearly': {
      if (rule.startDate) {
        try {
          const d = parseDate(rule.startDate);
          const monthName = d.toLocaleDateString(language === 'it' ? 'it-IT' : 'en-GB', { month: 'short' });
          const day = d.getDate();
          if (language === 'it') {
            return interval === 1
              ? `Ogni anno il ${day} ${monthName}`
              : `Ogni ${interval} anni il ${day} ${monthName}`;
          }
          return interval === 1 ? `Yearly on ${day} ${monthName}` : `Every ${interval} years on ${day} ${monthName}`;
        } catch {}
      }
      if (language === 'it') {
        return interval === 1 ? 'Ogni anno' : `Ogni ${interval} anni`;
      }
      return interval === 1 ? 'Every year' : `Every ${interval} years`;
    }

    case 'custom':
      return language === 'it' ? `Ogni ${interval} giorni` : `Every ${interval} days`;

    default:
      return language === 'it' ? 'Programmato' : 'Scheduled';
  }
}

function getDayOrdinal(n: number): string {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

/**
 * Calculate estimated monthly total run-rate for active recurring rules
 */
export function estimateMonthlyCost(rules: RecurringMovement[]): {
  monthlyExpenses: number;
  monthlyIncome: number;
  monthlyTransfers: number;
  netScheduled: number;
  activeCount: number;
} {
  let monthlyExpenses = 0;
  let monthlyIncome = 0;
  let monthlyTransfers = 0;
  let activeCount = 0;

  for (const rule of rules) {
    if (!rule.isActive) continue;
    activeCount++;

    const amt = Number(rule.amount) || 0;
    const interval = Math.max(1, rule.interval || 1);
    let monthlyWeight = 0;

    switch (rule.frequency) {
      case 'daily':
        monthlyWeight = (365 / 12) / interval;
        break;
      case 'weekly':
        monthlyWeight = (52 / 12) / interval;
        break;
      case 'monthly':
        monthlyWeight = 1 / interval;
        break;
      case 'yearly':
        monthlyWeight = (1 / 12) / interval;
        break;
      case 'custom':
        monthlyWeight = (365 / 12) / interval;
        break;
      default:
        monthlyWeight = 1;
    }

    const monthlyAmount = amt * monthlyWeight;

    if (rule.type === 'expense') {
      monthlyExpenses += monthlyAmount;
    } else if (rule.type === 'income') {
      monthlyIncome += monthlyAmount;
    } else if (rule.type === 'transfer') {
      monthlyTransfers += monthlyAmount;
    }
  }

  return {
    monthlyExpenses,
    monthlyIncome,
    monthlyTransfers,
    netScheduled: monthlyIncome - monthlyExpenses,
    activeCount,
  };
}
