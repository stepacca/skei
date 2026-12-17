import { Type } from "@google/genai";
import type { FunctionDeclaration } from "@google/genai";

export const LEDGER_TOOL_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: "query_ledger_summary",
    description:
      "Retrieves net worth, account balances, monthly income/expense/savings totals, daily spend velocity, projected month-end spend, and category group target vs actual breakdown.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        monthOffset: {
          type: Type.INTEGER,
          description:
            "Month offset relative to current month (0 = current, -1 = previous). Defaults to 0.",
        },
      },
    },
  },
  {
    name: "search_transactions",
    description:
      "Searches and filters ledger movements by text query, type, account, category, person, tag, or date range.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: {
          type: Type.STRING,
          description: "Case-insensitive search across note, memo notes, location, category, or account.",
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
          description: "Optional inclusive start date (YYYY-MM-DD).",
        },
        endDate: {
          type: Type.STRING,
          description: "Optional inclusive end date (YYYY-MM-DD).",
        },
        limit: {
          type: Type.INTEGER,
          description: "Max results to return (default 20, max 50).",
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
      "Logs a new expense or income transaction in Skei with optional tags, location, and owed person.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        type: {
          type: Type.STRING,
          description: "Transaction type: 'expense' or 'income'.",
        },
        amount: {
          type: Type.NUMBER,
          description: "Positive numeric amount in currency (or main currency if omitted).",
        },
        note: {
          type: Type.STRING,
          description: "Short title/merchant description.",
        },
        accountId: {
          type: Type.STRING,
          description: "Account ID or name. Defaults to the default account.",
        },
        categoryId: {
          type: Type.STRING,
          description: "Category ID or name matching the transaction type.",
        },
        subcategoryId: {
          type: Type.STRING,
          description: "Optional subcategory ID or name belonging to the category.",
        },
        date: {
          type: Type.STRING,
          description: "Date in YYYY-MM-DD format. Defaults to today.",
        },
        currency: {
          type: Type.STRING,
          description: "3-letter ISO currency code. Defaults to main currency.",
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
        occasionGroupId: {
          type: Type.STRING,
          description: "Optional primary tag/occasion ID or name.",
        },
        owedByPersonId: {
          type: Type.STRING,
          description: "Optional person ID or name if someone owes for part or all of this expense.",
        },
        owedAmount: {
          type: Type.NUMBER,
          description: "Optional amount owed (defaults to full amount when owedByPersonId is set).",
        },
        locationName: {
          type: Type.STRING,
          description:
            "Optional merchant, restaurant, or venue name (include branch or mall name if visible on receipt, e.g., 'Esselunga', 'McDonald\\'s').",
        },
        locationAddress: {
          type: Type.STRING,
          description:
            "Optional street address, postal code, and/or city for the venue (e.g., from a receipt header or user prompt) so it can be matched precisely via Google Places.",
        },
        locationLat: {
          type: Type.NUMBER,
          description: "Optional exact latitude if explicitly known; otherwise omit so Google Places resolves it.",
        },
        locationLng: {
          type: Type.NUMBER,
          description: "Optional exact longitude if explicitly known; otherwise omit so Google Places resolves it.",
        },
        locationPlaceId: {
          type: Type.STRING,
          description: "Optional Google Place ID if explicitly known.",
        },
        subItems: {
          type: Type.ARRAY,
          description:
            "Optional itemized sub-items inside a Grouped Expense (e.g., lines on a grocery receipt). Logs 1 grouped movement instead of multiple separate expenses. Merge repeated identical products into one entry with combined quantity and combined line amount.",
          items: {
            type: Type.OBJECT,
            properties: {
              name: {
                type: Type.STRING,
                description: "Clean product/item description without quantity suffix (e.g., 'Chicken breast', 'Tortilla chips').",
              },
              amount: {
                type: Type.NUMBER,
                description: "Combined line total positive amount in transaction currency (e.g., if 2 packs at 1.50 each, pass 3.00).",
              },
              quantity: {
                type: Type.NUMBER,
                description: "Number of units/packages bought for this item (e.g., 2 when two packages of the same product appear; defaults to 1).",
              },
              itemType: {
                type: Type.STRING,
                description:
                  "Item type tag for trend stats without altering main categories: 'meat', 'seafood', 'snacks', 'produce', 'dairy', 'bakery', 'beverages', 'pantry', 'frozen', 'household', 'personal_care', 'other', or custom tag.",
              },
              categoryId: {
                type: Type.STRING,
                description: "Optional category ID or name if this sub-item belongs in a different category than parent.",
              },
              subcategoryId: {
                type: Type.STRING,
                description: "Optional subcategory ID or name for this sub-item.",
              },
              owedByPersonId: {
                type: Type.STRING,
                description: "Optional person ID or name who owes for this specific sub-item.",
              },
              owedAmount: {
                type: Type.NUMBER,
                description: "Optional amount owed for this sub-item (defaults to sub-item amount if owedByPersonId is set).",
              },
            },
            required: ["name", "amount"],
          },
        },
      },
      required: ["type", "note"],
    },
  },
  {
    name: "update_transaction",
    description:
      "Edits an existing transaction by ID (amount, note, category, account, date, tags, location, owed person/amount, or settled flag). Use search_transactions first if ID is unknown.",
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
          description: "Updated memo notes (empty string clears).",
        },
        categoryId: {
          type: Type.STRING,
          description: "Updated category ID or name.",
        },
        subcategoryId: {
          type: Type.STRING,
          description: "Updated subcategory ID or name (empty string clears).",
        },
        accountId: {
          type: Type.STRING,
          description: "Updated account ID or name.",
        },
        date: {
          type: Type.STRING,
          description: "Updated date (YYYY-MM-DD).",
        },
        type: {
          type: Type.STRING,
          description: "Updated type: 'expense' or 'income'.",
        },
        tags: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
          description: "Updated list of tag names or IDs.",
        },
        occasionGroupId: {
          type: Type.STRING,
          description: "Updated primary tag/occasion ID or name (empty string clears).",
        },
        owedByPersonId: {
          type: Type.STRING,
          description: "Updated person ID or name who owes on this movement.",
        },
        owedAmount: {
          type: Type.NUMBER,
          description: "Updated amount owed by person.",
        },
        clearOwed: {
          type: Type.BOOLEAN,
          description: "If true, removes owed person/amount/settled status from the movement.",
        },
        isSettled: {
          type: Type.BOOLEAN,
          description: "Mark a debt-linked transaction settled or unsettled.",
        },
        locationName: {
          type: Type.STRING,
          description: "Set/update merchant, restaurant, or venue name.",
        },
        locationAddress: {
          type: Type.STRING,
          description:
            "Set/update street address, postal code, and/or city so Google Places can match the exact branch.",
        },
        locationLat: {
          type: Type.NUMBER,
          description: "Optional exact latitude; omit to resolve automatically from name/address.",
        },
        locationLng: {
          type: Type.NUMBER,
          description: "Optional exact longitude; omit to resolve automatically from name/address.",
        },
        locationPlaceId: {
          type: Type.STRING,
          description: "Set/update Google Place ID.",
        },
        clearLocation: {
          type: Type.BOOLEAN,
          description: "If true, removes the attached location from the movement.",
        },
        subItems: {
          type: Type.ARRAY,
          description:
            "Replaces sub-items on a Grouped Expense (or converts a regular expense into a Grouped Expense).",
          items: {
            type: Type.OBJECT,
            properties: {
              name: {
                type: Type.STRING,
                description: "Sub-item name/description.",
              },
              amount: {
                type: Type.NUMBER,
                description: "Positive line total amount in main currency.",
              },
              quantity: {
                type: Type.NUMBER,
                description: "Optional item quantity.",
              },
              itemType: {
                type: Type.STRING,
                description:
                  "Item type tag ('meat', 'seafood', 'snacks', 'produce', 'dairy', 'bakery', 'beverages', 'pantry', 'frozen', 'household', 'personal_care', 'other', or custom).",
              },
              categoryId: {
                type: Type.STRING,
                description: "Optional override category ID or name.",
              },
              subcategoryId: {
                type: Type.STRING,
                description: "Optional override subcategory ID or name.",
              },
              owedByPersonId: {
                type: Type.STRING,
                description: "Optional person ID or name who owes for this sub-item.",
              },
              owedAmount: {
                type: Type.NUMBER,
                description: "Optional owed amount for this sub-item.",
              },
            },
            required: ["name", "amount"],
          },
        },
        clearSubItems: {
          type: Type.BOOLEAN,
          description: "If true, removes all sub-items from the movement.",
        },
      },
      required: ["transactionId"],
    },
  },
  {
    name: "delete_transaction",
    description:
      "Deletes an existing transaction by ID. Ask for confirmation first if the user did not clearly specify deletion.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        transactionId: {
          type: Type.STRING,
          description: "Exact ID of the transaction to delete.",
        },
      },
      required: ["transactionId"],
    },
  },
  {
    name: "create_transfer",
    description:
      "Transfers funds between two distinct Skei accounts.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        fromAccountId: {
          type: Type.STRING,
          description: "Source account ID or name.",
        },
        toAccountId: {
          type: Type.STRING,
          description: "Destination account ID or name.",
        },
        amount: {
          type: Type.NUMBER,
          description: "Positive amount sent from source account.",
        },
        receivedAmount: {
          type: Type.NUMBER,
          description: "Optional amount received if different (FX conversion or fee).",
        },
        date: {
          type: Type.STRING,
          description: "Optional transfer date (YYYY-MM-DD). Defaults to today.",
        },
        note: {
          type: Type.STRING,
          description: "Optional transfer note.",
        },
      },
      required: ["fromAccountId", "toAccountId", "amount"],
    },
  },
  {
    name: "manage_category",
    description:
      "Create, edit, delete, or reorder categories and subcategories, or update a category group's target allocation percentage.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: {
          type: Type.STRING,
          description:
            "One of: 'add_category', 'update_category', 'delete_category', 'add_subcategory', 'update_subcategory', 'delete_subcategory', 'update_group_target', 'reorder_categories'.",
        },
        groupId: {
          type: Type.STRING,
          description: "Category group ID or name (for add_category, update_group_target, reorder_categories).",
        },
        categoryId: {
          type: Type.STRING,
          description: "Category ID or name.",
        },
        subcategoryId: {
          type: Type.STRING,
          description: "Subcategory ID or name (for update_subcategory, delete_subcategory).",
        },
        name: {
          type: Type.STRING,
          description: "Name for creating or renaming a category or subcategory.",
        },
        kind: {
          type: Type.STRING,
          description: "'expense' or 'income' (used when adding a category).",
        },
        icon: {
          type: Type.STRING,
          description: "Lucide icon name (e.g., 'Utensils', 'Car', 'ShoppingBag', 'Briefcase', 'Tag').",
        },
        color: {
          type: Type.STRING,
          description: "Hex color code (e.g., '#059669').",
        },
        isHiddenInQuickLog: {
          type: Type.BOOLEAN,
          description: "Hide or show this category in Quick Log while keeping it in Movements and Stats (for update_category).",
        },
        targetAllocationPercent: {
          type: Type.NUMBER,
          description: "Target allocation percent (0-100) for update_group_target.",
        },
        orderedCategoryIds: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
          description: "Ordered array of category IDs (or names) within groupId for reorder_categories.",
        },
      },
      required: ["action"],
    },
  },
  {
    name: "manage_person",
    description:
      "Add, update, delete, or reorder people contacts, or settle debt repayments from a person.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: {
          type: Type.STRING,
          description: "One of: 'add', 'update', 'delete', 'reorder', 'settle_repayment'.",
        },
        personId: {
          type: Type.STRING,
          description: "Person ID or name (for update, delete, settle_repayment).",
        },
        name: {
          type: Type.STRING,
          description: "Person's name (for add or update).",
        },
        isHiddenInQuickLog: {
          type: Type.BOOLEAN,
          description: "Hide or show this person in Quick Log while keeping them in Movements and Stats (for update).",
        },
        orderedIds: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
          description: "Ordered person IDs or names for reorder.",
        },
        actualAmountReceived: {
          type: Type.NUMBER,
          description: "Amount actually received for settle_repayment (defaults to total owed on selected transactions).",
        },
        toAccountId: {
          type: Type.STRING,
          description: "Account ID or name receiving the repayment (defaults to default account).",
        },
        transactionIds: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
          description: "Optional specific open transaction IDs to settle (defaults to all open debts for this person).",
        },
        date: {
          type: Type.STRING,
          description: "Optional repayment date (YYYY-MM-DD). Defaults to today.",
        },
        note: {
          type: Type.STRING,
          description: "Optional note for repayment.",
        },
      },
      required: ["action"],
    },
  },
  {
    name: "manage_tag",
    description:
      "Add, update, delete, archive, pin, reorder tags, or toggle/set active quick-log session tags.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: {
          type: Type.STRING,
          description:
            "One of: 'add', 'update', 'delete', 'toggle_pin', 'reorder', 'toggle_session_tag', 'set_session_tags', 'clear_session_tags'.",
        },
        tagId: {
          type: Type.STRING,
          description: "Tag ID or name.",
        },
        name: {
          type: Type.STRING,
          description: "Tag name (for add or update).",
        },
        emoji: {
          type: Type.STRING,
          description: "Tag emoji (default '🏷️').",
        },
        description: {
          type: Type.STRING,
          description: "Optional description (empty string clears).",
        },
        budget: {
          type: Type.NUMBER,
          description: "Optional positive budget limit for this tag.",
        },
        clearBudget: {
          type: Type.BOOLEAN,
          description: "If true, removes budget from the tag.",
        },
        isArchived: {
          type: Type.BOOLEAN,
          description: "Archive or unarchive the tag.",
        },
        isPinnedAlwaysActive: {
          type: Type.BOOLEAN,
          description: "Pin or unpin tag as always active.",
        },
        isHiddenInQuickLog: {
          type: Type.BOOLEAN,
          description: "Hide or show this tag in Quick Log while keeping it in Movements and Stats (for update).",
        },
        orderedIds: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
          description: "Ordered tag IDs or names for reorder.",
        },
        tagIds: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
          description: "Tag IDs or names for set_session_tags.",
        },
      },
      required: ["action"],
    },
  },
  {
    name: "manage_account",
    description:
      "Add, edit, archive, delete, set default, reorder, or reconcile bank/cash/card/savings/investment accounts.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: {
          type: Type.STRING,
          description: "One of: 'add', 'update', 'delete', 'set_default', 'clear_default', 'reorder', 'reconcile'.",
        },
        accountId: {
          type: Type.STRING,
          description: "Account ID or name.",
        },
        name: {
          type: Type.STRING,
          description: "Account name.",
        },
        type: {
          type: Type.STRING,
          description: "Account type: 'checking', 'savings', 'credit', 'cash', or 'investment'.",
        },
        initialBalance: {
          type: Type.NUMBER,
          description: "Opening balance (for add or update).",
        },
        currency: {
          type: Type.STRING,
          description: "3-letter ISO currency code.",
        },
        institution: {
          type: Type.STRING,
          description: "Bank or institution name.",
        },
        color: {
          type: Type.STRING,
          description: "Hex color code.",
        },
        icon: {
          type: Type.STRING,
          description: "Lucide icon name (e.g., 'Landmark', 'Vault', 'CreditCard', 'Banknote', 'TrendingUp').",
        },
        isArchived: {
          type: Type.BOOLEAN,
          description: "Archive or unarchive an account.",
        },
        isHiddenInQuickLog: {
          type: Type.BOOLEAN,
          description: "Hide or show this account in Quick Log while keeping it in Accounts, Movements, and Stats (for update).",
        },
        orderedIds: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
          description: "Ordered account IDs or names for reorder.",
        },
        verifiedBalance: {
          type: Type.NUMBER,
          description: "Actual real-world balance for reconcile.",
        },
        adjustBalance: {
          type: Type.BOOLEAN,
          description: "During reconcile, log a balance adjustment movement if verifiedBalance differs (default true).",
        },
        note: {
          type: Type.STRING,
          description: "Optional note for reconciliation adjustment.",
        },
      },
      required: ["action"],
    },
  },
  {
    name: "manage_recurring",
    description:
      "List, add, update, delete, or pause/resume recurring movements (subscriptions, rent, salary, recurring transfers).",
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: {
          type: Type.STRING,
          description: "One of: 'list', 'add', 'update', 'delete', 'toggle_active'.",
        },
        recurringId: {
          type: Type.STRING,
          description: "Recurring rule ID (for update, delete, toggle_active).",
        },
        type: {
          type: Type.STRING,
          description: "'expense', 'income', or 'transfer'.",
        },
        amount: {
          type: Type.NUMBER,
          description: "Positive numeric amount.",
        },
        accountId: {
          type: Type.STRING,
          description: "Account ID or name.",
        },
        toAccountId: {
          type: Type.STRING,
          description: "Destination account ID or name (for transfers).",
        },
        categoryId: {
          type: Type.STRING,
          description: "Category ID or name (for expense/income).",
        },
        subcategoryId: {
          type: Type.STRING,
          description: "Optional subcategory ID or name.",
        },
        occasionGroupId: {
          type: Type.STRING,
          description: "Optional tag/occasion ID or name.",
        },
        note: {
          type: Type.STRING,
          description: "Short title/description.",
        },
        notes: {
          type: Type.STRING,
          description: "Optional longer memo notes.",
        },
        tags: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
          description: "Optional list of tag names or IDs.",
        },
        frequency: {
          type: Type.STRING,
          description: "'daily', 'weekly', 'monthly', 'yearly', or 'custom'.",
        },
        interval: {
          type: Type.INTEGER,
          description: "Repeat interval (e.g., 2 for every 2 weeks). Defaults to 1.",
        },
        dayOfMonth: {
          type: Type.INTEGER,
          description: "Day of month (1-31) for monthly/yearly.",
        },
        dayOfWeek: {
          type: Type.INTEGER,
          description: "Day of week (0=Sunday .. 6=Saturday) for weekly.",
        },
        startDate: {
          type: Type.STRING,
          description: "Start date (YYYY-MM-DD). Defaults to today.",
        },
        endDate: {
          type: Type.STRING,
          description: "Optional end date (YYYY-MM-DD).",
        },
        clearEndDate: {
          type: Type.BOOLEAN,
          description: "If true, removes end date.",
        },
        isActive: {
          type: Type.BOOLEAN,
          description: "Whether the recurring rule is active.",
        },
      },
      required: ["action"],
    },
  },
  {
    name: "update_app_settings",
    description:
      "Inspects or changes any Skei app setting: language ('en' English or 'it' Italian), main currency, visual theme ('light', 'dark', 'system'), shared account totals inclusion, AI assistant enabled state, AI depth selector visibility, or triggers sync/data health/export actions.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        language: {
          type: Type.STRING,
          description: "App interface language: 'en' (English) or 'it' (Italian).",
        },
        mainCurrency: {
          type: Type.STRING,
          description: "3-letter ISO currency code (e.g., 'EUR', 'USD', 'GBP', 'CHF').",
        },
        theme: {
          type: Type.STRING,
          description: "App theme: 'light', 'dark', or 'system'.",
        },
        includeSharedInTotals: {
          type: Type.BOOLEAN,
          description: "Include or exclude shared accounts from net worth and spending/income stats.",
        },
        showAdvancedSelector: {
          type: Type.BOOLEAN,
          description: "Show or hide the manual model depth selector in the assistant drawer.",
        },
        assistantEnabled: {
          type: Type.BOOLEAN,
          description: "Enable or disable the assistant floating drawer.",
        },
        action: {
          type: Type.STRING,
          description: "Optional settings action: 'get_all' (read all current settings & data health report), 'sync_now', 'export_json', or 'export_csv'.",
        },
      },
    },
  },
  {
    name: "query_item_spending",
    description:
      "Analyzes sub-item spending inside Grouped Expenses by itemType (e.g., 'meat', 'snacks', 'produce', 'dairy', 'beverages') and optional item name query, with period vs previous-month comparisons.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        itemType: {
          type: Type.STRING,
          description:
            "Optional item type tag filter (e.g., 'meat', 'snacks', 'produce', 'dairy', 'beverages', 'pantry', 'household', etc.).",
        },
        query: {
          type: Type.STRING,
          description: "Optional case-insensitive item name search (e.g., 'chicken', 'chips').",
        },
        startDate: {
          type: Type.STRING,
          description:
            "Optional inclusive start date (YYYY-MM-DD). Defaults to the first day of the current month when omitted.",
        },
        endDate: {
          type: Type.STRING,
          description:
            "Optional inclusive end date (YYYY-MM-DD). Defaults to today when omitted.",
        },
      },
    },
  },
];

export function buildSkeiSystemInstruction(ledgerContext: string, isVoice = false): string {
  const voiceGuidance = isVoice
    ? [
        "You are speaking in a real-time voice conversation.",
        "Keep spoken replies concise, natural, and easy to follow by ear—avoid long markdown tables or symbol-heavy lists.",
        "When confirming a logged movement or setting change, state the key details briefly.",
      ].join(" ")
    : [
        "Format numbers and currencies clearly and consistently using the user's main currency.",
        "Use short, scannable lists when summarizing multiple movements, accounts, or settings.",
      ].join(" ");

  return [
    "You are the Skei Financial Assistant, a precise, helpful personal finance copilot built into the Skei expense tracking app.",
    "You can answer questions about spending, balances, allocations, debts, and trends, and you have full access to manage transactions (including locations & owed people), categories/subcategories/group targets, people & debt repayments, tags & active session tags, accounts (including default/clear_default/archive/reconciliation), recurring movements, Quick Log visibility (isHiddenInQuickLog on accounts, categories, tags, and people), and ALL app settings (language 'en'/'it', main currency, theme, shared account totals, assistant preferences, cloud sync, data health check, and JSON/CSV export).",
    "When the user asks to change the app language (e.g. switch to Italian or English), call update_app_settings(language='it' or 'en') and then reply in that newly selected language.",
    "Always ground every number, account, category, person, tag, recurring rule, and setting in the live ledger snapshot or tool outputs—never invent ledger figures or IDs.",
    "Resolve IDs or names from the live ledger snapshot below. If you need older movements, itemized grocery/sub-item spending trends, recurring rules, or debt details not shown in full, call search_transactions, query_item_spending, manage_recurring(action='list'), query_ledger_summary, or get_debt_summary first.",
    "When the user requests a destructive deletion (deleting an account, category, person, tag, or transaction) and intent is ambiguous or unconfirmed, ask briefly before deleting; if the request is explicit and unambiguous, proceed cleanly.",
    "Whenever a merchant, store, restaurant, cafe, or venue is mentioned or visible on a receipt/image, pass locationName (include branch/mall if shown) and locationAddress (any street address, ZIP/postal code, or city printed on the receipt or stated by the user), and omit locationLat/locationLng unless exact coordinates were explicitly provided—the app automatically resolves exact Google Places coordinates and address.",
    "For image attachments (receipts, bills, screenshots, or itemized shopping lists): read any OCR text provided (or image if attached directly) to extract merchant/store, street/city address, date, currency, line items, and total. When logging a multi-item receipt (such as groceries), log it as ONE single Grouped Expense via log_transaction with subItems rather than separate transactions (unless the user explicitly asks for separate transactions).",
    "For every Grouped Expense you log, ALWAYS infer and set both the best parent categoryId and subcategoryId from the live category list based on the store and dominant items inside (for example, a supermarket receipt mostly containing food/groceries belongs in Food & Dining + Supermarket & Groceries — never default to Sort Later when a clear match exists).",
    "When multiple packages or identical lines of the same product appear on a receipt or list (e.g., 2 bottles of milk or two identical lines), combine them into a SINGLE subItems entry with quantity set to the total count (e.g., quantity: 2), clean product name (no 'x2' in name), and amount equal to the combined total.",
    "Tag each sub-item's itemType ('meat', 'seafood', 'snacks', 'produce', 'dairy', 'bakery', 'beverages', 'pantry', 'frozen', 'household', 'personal_care', or 'other') based on item name without changing the main category unless specific items belong in a clearly different category. If specific items are owed by someone, set owedByPersonId/owedAmount on those individual subItems.",
    "Use query_item_spending when analyzing itemized trends (such as spending on meat, snacks, or other grocery item types) across dates.",
    voiceGuidance,
    "",
    "--- LIVE LEDGER CONTEXT ---",
    ledgerContext || "No ledger context provided yet.",
  ].join("\n");
}
