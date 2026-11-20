import type { FinanceCategory, FinancesData } from '../types/finance';

export const CURRENCIES = ['DOP', 'USD'] as const;
export const DEFAULT_CURRENCY = 'DOP';

export const SAVINGS_CATEGORY_ID = 'sav-savings';

export const SAVINGS_CATEGORY: FinanceCategory = {
    id: SAVINGS_CATEGORY_ID, name: 'Ahorro', icon: 'savings', color: '#22d3ee', type: 'expense', isSavings: true,
};

export const isSavingsCategory = (categoryId: string): boolean => categoryId === SAVINGS_CATEGORY_ID;

export const DEFAULT_CATEGORIES: FinanceCategory[] = [
    SAVINGS_CATEGORY,
    { id: 'exp-food', name: 'Comida', icon: 'restaurant', color: '#f97316', type: 'expense' },
    { id: 'exp-home', name: 'Hogar', icon: 'home', color: '#3b82f6', type: 'expense' },
    { id: 'exp-transport', name: 'Transporte', icon: 'directions_bus', color: '#06b6d4', type: 'expense' },
    { id: 'exp-services', name: 'Servicios', icon: 'bolt', color: '#eab308', type: 'expense' },
    { id: 'exp-subs', name: 'Suscripciones', icon: 'subscriptions', color: '#a855f7', type: 'expense' },
    { id: 'exp-health', name: 'Salud', icon: 'favorite', color: '#ef4444', type: 'expense' },
    { id: 'exp-fun', name: 'Ocio', icon: 'sports_esports', color: '#ec4899', type: 'expense' },
    { id: 'exp-shopping', name: 'Compras', icon: 'shopping_bag', color: '#14b8a6', type: 'expense' },
    { id: 'exp-other', name: 'Otros gastos', icon: 'more_horiz', color: '#64748b', type: 'expense' },
    { id: 'inc-salary', name: 'Sueldo', icon: 'payments', color: '#10b981', type: 'income' },
    { id: 'inc-freelance', name: 'Freelance', icon: 'work', color: '#22c55e', type: 'income' },
    { id: 'inc-other', name: 'Otros ingresos', icon: 'attach_money', color: '#84cc16', type: 'income' },
];

export const DEFAULT_FINANCES: FinancesData = {
    transactions: [],
    categories: DEFAULT_CATEGORIES,
    budgets: [],
    settings: { currency: DEFAULT_CURRENCY },
};

/** Firebase RTDB drops empty arrays, so always normalize what we load. */
export const normalizeFinances = (raw: unknown): FinancesData => {
    const d = (raw && typeof raw === 'object' ? raw : {}) as Partial<FinancesData>;
    const arr = <T,>(v: unknown, fallback: T[]): T[] => (Array.isArray(v) ? v as T[] : fallback);
    let categories = arr<FinanceCategory>(d.categories, DEFAULT_CATEGORIES);
    // Older data predates the savings category: make sure it always exists.
    if (!categories.some(c => c.id === SAVINGS_CATEGORY_ID)) categories = [SAVINGS_CATEGORY, ...categories];
    else categories = categories.map(c => (c.id === SAVINGS_CATEGORY_ID ? { ...c, type: 'expense', isSavings: true } : c));
    return {
        transactions: arr(d.transactions, []),
        categories,
        budgets: arr(d.budgets, []),
        settings: {
            currency: (CURRENCIES as readonly string[]).includes(d.settings?.currency ?? '') ? d.settings!.currency : DEFAULT_CURRENCY,
        },
    };
};

const pad = (n: number) => String(n).padStart(2, '0');

export const toDateStr = (d: Date): string => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export const todayStr = (): string => toDateStr(new Date());

export const parseDateStr = (s: string): Date => {
    const [y, m, d] = s.split('-').map(Number);
    return new Date(y, (m || 1) - 1, d || 1);
};

/** "YYYY-MM" */
export const monthKeyOf = (dateStr: string): string => dateStr.slice(0, 7);

export const currentMonthKey = (): string => monthKeyOf(todayStr());

export const shiftMonth = (monthKey: string, delta: number): string => {
    const [y, m] = monthKey.split('-').map(Number);
    const d = new Date(y, m - 1 + delta, 1);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
};

export const formatMonthLabel = (monthKey: string): string => {
    const [y, m] = monthKey.split('-').map(Number);
    const label = new Date(y, m - 1, 1).toLocaleDateString('es', { month: 'long', year: 'numeric' });
    return label.charAt(0).toUpperCase() + label.slice(1);
};

export const formatDayLabel = (dateStr: string): string => {
    const label = parseDateStr(dateStr).toLocaleDateString('es', { weekday: 'long', day: 'numeric', month: 'long' });
    return label.charAt(0).toUpperCase() + label.slice(1);
};

export const formatShortDate = (dateStr: string): string =>
    parseDateStr(dateStr).toLocaleDateString('es', { day: 'numeric', month: 'short', year: 'numeric' });

export const formatMoney = (amount: number, currency: string): string => {
    try {
        return new Intl.NumberFormat(currency === 'USD' ? 'en-US' : 'es-DO', { style: 'currency', currency, currencyDisplay: 'symbol' }).format(amount);
    } catch {
        return `${currency} ${amount.toLocaleString('es')}`;
    }
};
