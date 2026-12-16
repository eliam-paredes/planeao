export type TransactionType = 'income' | 'expense';

export interface FinanceCategory {
    id: string;
    name: string;
    icon: string; // Material Symbols name
    color: string;
    type: TransactionType;
    /** The single built-in savings category: money set aside, not spent. */
    isSavings?: boolean;
}

/** Where a transaction came from. Missing means it was entered by hand. */
export type TransactionSource = 'manual' | 'gmail';

export interface Transaction {
    id: string;
    type: TransactionType;
    amount: number;
    date: string; // YYYY-MM-DD (local)
    categoryId: string;
    note: string;
    createdAt: number;
    source?: TransactionSource;
    /** Gmail message id for imported transactions (dedupe key). */
    externalId?: string;
    /** Parser version that produced an imported transaction. */
    importVersion?: number;
    /** Category was guessed by the import (false once the user picks one). */
    categoryAuto?: boolean;
}

/** A bank movement parsed from a Gmail alert, waiting for review. */
export interface BankInboxItem {
    id: string; // Gmail message id
    type: TransactionType;
    amount: number;
    currency: string;
    date: string; // YYYY-MM-DD
    merchant: string;
    subject: string;
    receivedAt: number;
    /** Fixed category from the Gmail source, if it sets one. */
    categoryId?: string;
}

export interface Budget {
    categoryId: string;
    limit: number; // monthly limit
}

/** A Gmail label to import movements from (user data, never in code). */
export interface GmailSource {
    label: string;
    /** Category for everything under this label; omitted = guess per movement. */
    categoryId?: string;
}

export interface FinanceSettings {
    currency: string;
    gmailSources?: GmailSource[];
}

export interface FinancesData {
    transactions: Transaction[];
    categories: FinanceCategory[];
    budgets: Budget[];
    settings: FinanceSettings;
    /** Gmail message ids the user discarded, so a re-sync doesn't bring them back. */
    gmailDismissed: string[];
}
