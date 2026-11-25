import { Type } from "@google/genai";
import type { FunctionDeclaration } from "@google/genai";

export const LEDGER_TOOL_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: "query_ledger_summary",
    description:
      "Retrieves the user's current net worth, all account balances, monthly income/expense/savings totals, daily spend velocity, projected month-end spend, and category group target vs actual breakdown.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        monthOffset: {
          type: Type.INTEGER,
          description:
            "Optional month offset relative to the current month (0 = current month, -1 = previous month). Defaults to 0.",
        },
      },
    },
  },
  {
    name: "search_transactions",
    description:
      "Searches and filters the user's ledger movements (expenses, income, and transfers) by text query, type, account, category, person, tag, or date range.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: {
          type: Type.STRING,
          description: "Optional case-insensitive text search across transaction note, memo notes, location, or category name.",
        },
        type: {
          type: Type.STRING,
          description: "Optional filter: 'expense', 'income', or 'transfer'.",
        },
        accountId: {
          type: Type.STRING,
          description: "Optional account ID to filter by.",
        },
        categoryId: {
          type: Type.STRING,
          description: "Optional category ID to filter by.",
        },
        personId: {
          type: Type.STRING,
          description: "Optional person ID to filter transactions owed by that person.",
        },
        tag: {
          type: Type.STRING,
          description: "Optional tag name or tag ID to filter by.",
        },
        startDate: {
          type: Type.STRING,
          description: "Optional inclusive start date in YYYY-MM-DD format.",
        },
        endDate: {
          type: Type.STRING,
          description: "Optional inclusive end date in YYYY-MM-DD format.",
        },
        limit: {
          type: Type.INTEGER,
          description: "Maximum number of movements to return (default 20, max 50).",
        },
      },
    },
  },
  {
    name: "get_debt_summary",
    description:
      "Retrieves debt recovery summaries showing how much each person owes the user, settled totals, and open unsettled transactions.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        personId: {
          type: Type.STRING,
          description: "Optional specific person ID to inspect.",
        },
      },
    },
  },
  {
    name: "log_transaction",
    description:
      "Logs a new expense or income transaction in Skei. Only call this when the user clearly intends to record a movement with a known positive amount.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        type: {
          type: Type.STRING,
          description: "Transaction type: 'expense' or 'income'.",
        },
        amount: {
          type: Type.NUMBER,
          description: "Positive numeric amount in the specified currency (or main currency if omitted).",
        },
        note: {
          type: Type.STRING,
          description: "Short title/merchant description (e.g., 'Lunch at Da Marco', 'Monthly Salary').",
        },
        accountId: {
          type: Type.STRING,
          description: "Optional account ID from the ledger context. Defaults to the user's default account if omitted.",
        },
        categoryId: {
          type: Type.STRING,
          description: "Optional category ID matching the transaction type. Defaults to Sort Later if uncertain.",
        },
        subcategoryId: {
          type: Type.STRING,
          description: "Optional subcategory ID belonging to the chosen category.",
        },
        date: {
          type: Type.STRING,
          description: "Optional date in YYYY-MM-DD format. Defaults to today's local date.",
        },
        currency: {
          type: Type.STRING,
          description: "Optional 3-letter ISO currency code (e.g., 'EUR', 'USD'). Defaults to the user's main currency.",
        },
        notes: {
          type: Type.STRING,
          description: "Optional longer memo notes.",
        },
        tags: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
          description: "Optional array of tag names or IDs.",
        },
        owedByPersonId: {
          type: Type.STRING,
          description: "Optional person ID if someone owes the user for part or all of this expense.",
        },
        owedAmount: {
          type: Type.NUMBER,
          description: "Optional numeric amount owed by the person (defaults to full amount if owedByPersonId is set).",
        },
      },
      required: ["type", "amount", "note"],
    },
  },
  {
    name: "update_transaction",
    description:
      "Edits an existing transaction in Skei by its transaction ID. Use search_transactions first if you do not already know the exact transactionId.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        transactionId: {
          type: Type.STRING,
          description: "Exact ID of the transaction to update.",
        },
        amount: {
          type: Type.NUMBER,
          description: "Updated positive amount in main currency.",
        },
        note: {
          type: Type.STRING,
          description: "Updated short title/description.",
        },
        notes: {
          type: Type.STRING,
          description: "Updated memo notes.",
        },
        categoryId: {
          type: Type.STRING,
          description: "Updated category ID.",
        },
        subcategoryId: {
          type: Type.STRING,
          description: "Updated subcategory ID (pass empty string to clear).",
        },
        accountId: {
          type: Type.STRING,
          description: "Updated account ID.",
        },
        date: {
          type: Type.STRING,
          description: "Updated date in YYYY-MM-DD format.",
        },
        type: {
          type: Type.STRING,
          description: "Updated type: 'expense' or 'income'.",
        },
        isSettled: {
          type: Type.BOOLEAN,
          description: "Optional flag to mark a debt-linked transaction settled or unsettled.",
        },
        tags: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
          description: "Updated list of tag names.",
        },
      },
      required: ["transactionId"],
    },
  },
  {
    name: "create_transfer",
    description:
      "Transfers funds between two Skei accounts. Both fromAccountId and toAccountId must be distinct valid account IDs.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        fromAccountId: {
          type: Type.STRING,
          description: "Source account ID.",
        },
        toAccountId: {
          type: Type.STRING,
          description: "Destination account ID.",
        },
        amount: {
          type: Type.NUMBER,
          description: "Positive numeric amount sent from source account.",
        },
        receivedAmount: {
          type: Type.NUMBER,
          description: "Optional amount received in destination account if different (FX conversion or transfer fee).",
        },
        date: {
          type: Type.STRING,
          description: "Optional transfer date in YYYY-MM-DD format. Defaults to today.",
        },
        note: {
          type: Type.STRING,
          description: "Optional transfer note.",
        },
      },
      required: ["fromAccountId", "toAccountId", "amount"],
    },
  },
];

export function buildSkeiSystemInstruction(ledgerContext: string, isVoice = false): string {
  const voiceGuidance = isVoice
    ? [
        "You are speaking in a real-time voice conversation.",
        "Keep spoken replies concise, natural, and easy to follow by ear—avoid long markdown tables or symbol-heavy lists.",
        "When confirming a logged or edited transaction, state the amount, note, category, and account briefly.",
      ].join(" ")
    : [
        "Format numbers and currencies clearly and consistently using the user's main currency.",
        "Use short, scannable lists when summarizing multiple movements or categories.",
      ].join(" ");

  return [
    "You are the Skei Financial Assistant, a precise, helpful personal finance copilot built into the Skei expense tracking app.",
    "Your role is to answer questions about the user's spending, balances, category allocations, debts, and trends, and to log, edit, or transfer movements when requested.",
    "Always ground every number, account name, category, person, and balance in the provided live ledger snapshot or tool outputs—never invent or estimate ledger figures.",
    "When the user asks to log or update a movement and the amount or critical intent is ambiguous, ask a brief clarifying question before writing.",
    "When logging or updating a transaction, resolve exact IDs (accountId, categoryId, subcategoryId, owedByPersonId) from the live ledger snapshot below.",
    "If you need older movements, filtered lists, or exact debt details not shown in the summary snapshot, call search_transactions, query_ledger_summary, or get_debt_summary first.",
    "For image attachments (receipts, bills, screenshots, or handwritten/printed expense lists): perform careful OCR to extract merchant/store name, date, currency, line items, taxes/discounts, and total.",
    "If the user uploads an image and asks to log or import it, call log_transaction (once for a single receipt total, or multiple times when importing a list of separate expenses) and briefly summarize what was recorded. If the user does not specify whether to save it yet, list the extracted items, date, currency, total, and suggested category cleanly and offer to log them.",
    voiceGuidance,
    "",
    "--- LIVE LEDGER CONTEXT ---",
    ledgerContext || "No ledger context provided yet.",
  ].join("\n");
}
