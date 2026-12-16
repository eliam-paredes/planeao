import type { FinanceCategory, FinancesData, GmailSource, Transaction, TransactionType } from '../types/finance';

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
    gmailDismissed: [],
};

/** Valid Gmail sources; migrates the old single `gmailLabel` setting. */
const normalizeGmailSources = (settings: unknown): { gmailSources?: GmailSource[] } => {
    const s = (settings && typeof settings === 'object' ? settings : {}) as { gmailSources?: unknown; gmailLabel?: unknown };
    const raw: unknown[] = Array.isArray(s.gmailSources)
        ? s.gmailSources
        : typeof s.gmailLabel === 'string' ? [{ label: s.gmailLabel }] : [];
    const sources = raw
        .map(r => (r && typeof r === 'object' ? r as Partial<GmailSource> : {}))
        .filter(r => typeof r.label === 'string' && r.label.trim())
        .map(r => ({ label: r.label!.trim(), ...(typeof r.categoryId === 'string' && r.categoryId ? { categoryId: r.categoryId } : {}) }));
    return sources.length ? { gmailSources: sources } : {};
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
        gmailDismissed: arr<string>(d.gmailDismissed, []).slice(-500),
        settings: {
            currency: (CURRENCIES as readonly string[]).includes(d.settings?.currency ?? '') ? d.settings!.currency : DEFAULT_CURRENCY,
            ...normalizeGmailSources(d.settings),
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

// ── Gmail bank import: category suggestion ──────────────────────────────

const KEYWORD_CATEGORIES: { re: RegExp; categoryId: string }[] = [
    // Cash from an ATM: what it's spent on is unknown (and the ATM's name, e.g.
    // "BANCO POPULAR SIRENA", must not match the rules below).
    { re: /^retiro cajero/i, categoryId: 'exp-other' },
    { re: /netflix|spotify|disney|hbo|max\.com|prime video|youtube|apple\.com|icloud|google \*|openai|chatgpt|anthropic|claude|adobe|canva|notion|github/i, categoryId: 'exp-subs' },
    { re: /uber|indriver|didi|cabify|gasolin|shell|texaco|total ?energies|esso|sunix|isla|peaje|paso r[aá]pido|parqueo|parking|metro|omsa/i, categoryId: 'exp-transport' },
    { re: /edeeste|edesur|edenorte|caasd|coraasan|claro|altice|viva|wind|internet|luz|agua|tricom/i, categoryId: 'exp-services' },
    { re: /farmacia|carol|los hidalgos|cl[ií]nica|hospital|laboratorio|referencia|amadita|dental|m[eé]dic|seguro/i, categoryId: 'exp-health' },
    { re: /supermercado|nacional|sirena|jumbo|bravo|ol[eé]|plaza lama|carrefour|pricesmart|colmado|restaurant|rest\.|pizza|burger|mcdonald|kfc|wendy|subway|starbucks|caf[eé]|pedidosya|hugo|ubereats|uber eats|food/i, categoryId: 'exp-food' },
    { re: /cine|caribbean cinemas|palacio del cine|steam|playstation|xbox|nintendo|bar |discoteca|ticket/i, categoryId: 'exp-fun' },
    { re: /amazon|aliexpress|temu|shein|ebay|zara|tienda|store|shop|ferreter[ií]a|ikea|la curacao|corripio/i, categoryId: 'exp-shopping' },
    { re: /alquiler|renta|condominio|mantenimiento/i, categoryId: 'exp-home' },
    { re: /n[oó]mina|salario|sueldo|payroll/i, categoryId: 'inc-salary' },
    { re: /upwork|fiverr|payoneer|paypal|stripe|wise|deel/i, categoryId: 'inc-freelance' },
];

/**
 * Picks a category for an imported bank movement: first one you already used
 * for the same merchant, then keyword rules, then the "other" bucket.
 */
export const suggestCategoryId = (
    item: { type: TransactionType; merchant: string; subject: string },
    transactions: Transaction[],
    categories: FinanceCategory[],
): string => {
    const valid = (id: string | undefined) =>
        !!id && categories.some(c => c.id === id && c.type === item.type && !c.isSavings);

    const merchant = item.merchant.trim().toLowerCase();
    if (merchant) {
        const previous = [...transactions]
            .sort((a, b) => b.createdAt - a.createdAt)
            .find(t => t.type === item.type && t.note.trim().toLowerCase() === merchant);
        if (previous && valid(previous.categoryId)) return previous.categoryId;
    }

    const haystack = `${item.merchant} ${item.subject}`;
    const rule = KEYWORD_CATEGORIES.find(r => r.re.test(haystack) && valid(r.categoryId));
    if (rule) return rule.categoryId;

    const other = item.type === 'income' ? 'inc-other' : 'exp-other';
    if (valid(other)) return other;
    return categories.find(c => c.type === item.type && !c.isSavings)?.id ?? '';
};
