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

export interface Transaction {
    id: string;
    type: TransactionType;
    amount: number;
    date: string; // YYYY-MM-DD (local)
    categoryId: string;
    note: string;
    createdAt: number;
}

export interface Budget {
    categoryId: string;
    limit: number; // monthly limit
}

export interface FinanceSettings {
    currency: string;
}

export interface FinancesData {
    transactions: Transaction[];
    categories: FinanceCategory[];
    budgets: Budget[];
    settings: FinanceSettings;
}
