import React, { useMemo } from 'react';
import GoogleIcon from '../GoogleIcon';
import ProgressRing from './ProgressRing';
import { useFinances } from '../../context/FinancesContext';
import { formatMoney, isSavingsCategory, monthKeyOf } from '../../utils/finance';

/** Share of the track width that the full budget occupies; the rest is headroom for income. */
const BUDGET_SPAN = 75;
const MIN_LABEL_SPAN = 9;

const COLOR_EXPENSE = '#f43f5e';
const COLOR_SAVINGS = '#22d3ee';
const COLOR_INCOME = '#10b981';
const COLOR_UNBUDGETED = '#94a3b8';

interface FinanceOverviewProps {
    monthKey: string;
    onOpenBudgets: () => void;
}

interface Segment {
    id: string;
    name: string;
    color: string;
    limit: number;
    spent: number;
    left: number;
    width: number;
}

const pctLabel = (value: number, total: number) => (total > 0 ? `${Math.round((value / total) * 100)}%` : '—');

const FinanceOverview: React.FC<FinanceOverviewProps> = ({ monthKey, onOpenBudgets }) => {
    const { transactions, budgets, categories, settings } = useFinances();
    const currency = settings.currency;
    const money = (v: number) => formatMoney(v, currency);

    const data = useMemo(() => {
        const spentBy = new Map<string, number>();
        let income = 0;
        let expense = 0; // everything that went out, savings included
        let saved = 0;
        for (const t of transactions) {
            if (monthKeyOf(t.date) !== monthKey) continue;
            if (t.type === 'income') {
                income += t.amount;
                continue;
            }
            expense += t.amount;
            if (isSavingsCategory(t.categoryId)) saved += t.amount;
            spentBy.set(t.categoryId, (spentBy.get(t.categoryId) ?? 0) + t.amount);
        }

        const lines = budgets
            .filter(b => b.limit > 0)
            .map(b => ({ budget: b, cat: categories.find(c => c.id === b.categoryId) }))
            .sort((a, b) => {
                const sa = isSavingsCategory(a.budget.categoryId) ? 1 : 0;
                const sb = isSavingsCategory(b.budget.categoryId) ? 1 : 0;
                return sa - sb || b.budget.limit - a.budget.limit;
            });

        const totalBudget = lines.reduce((s, l) => s + l.budget.limit, 0);
        const scale = (v: number) => (totalBudget > 0 ? (v / totalBudget) * BUDGET_SPAN : 0);

        const segments: Segment[] = [];
        for (const { budget, cat } of lines) {
            const prev = segments[segments.length - 1];
            segments.push({
                id: budget.categoryId,
                name: cat?.name ?? 'Sin categoría',
                color: cat?.color ?? COLOR_UNBUDGETED,
                limit: budget.limit,
                spent: spentBy.get(budget.categoryId) ?? 0,
                left: prev ? prev.left + prev.width : 0,
                width: scale(budget.limit),
            });
        }

        const budgetedIds = new Set(lines.map(l => l.budget.categoryId));
        let unbudgeted = 0;
        for (const [id, amount] of spentBy) if (!budgetedIds.has(id)) unbudgeted += amount;

        const savingsGoal = lines.find(l => isSavingsCategory(l.budget.categoryId))?.budget.limit ?? 0;
        const expenseLimit = totalBudget - savingsGoal;

        return {
            income,
            expense,
            saved,
            expenseOnly: expense - saved,
            expenseLimit,
            savingsGoal,
            totalBudget,
            segments,
            unbudgeted,
            unbudgetedWidth: Math.min(scale(unbudgeted), 100 - BUDGET_SPAN),
            incomeWidth: scale(income),
            balance: income - expense,
        };
    }, [transactions, budgets, categories, monthKey]);

    const hasBudget = data.totalBudget > 0;
    const incomeCovers = data.income >= data.totalBudget;

    return (
        <section className="fin-overview">
            {hasBudget ? (
                <div className="fin-ov-bars glass-panel">
                    <div className="fin-ov-track fin-ov-budget" role="img" aria-label={`Presupuesto ${money(data.totalBudget)}, gastado ${money(data.expense)}`}>
                        {data.segments.map(s => {
                            const over = s.spent > s.limit;
                            const fill = Math.min(1, s.spent / s.limit) * 100;
                            const tip = `${s.name} · ${money(s.spent)} de ${money(s.limit)} (${pctLabel(s.spent, s.limit)})${over ? ` · te pasas por ${money(s.spent - s.limit)}` : ''}`;
                            return (
                                <div
                                    key={s.id}
                                    className={`fin-ov-seg${over ? ' over' : ''}`}
                                    style={{ left: `${s.left}%`, width: `${s.width}%`, ['--seg' as string]: s.color }}
                                    title={tip}
                                >
                                    <div className="fin-ov-seg-inner">
                                        <div className="fin-ov-seg-fill" style={{ width: `${fill}%` }} />
                                        {s.width >= MIN_LABEL_SPAN && <span className="fin-ov-seg-label">{s.name}</span>}
                                    </div>
                                </div>
                            );
                        })}
                        {data.unbudgeted > 0 && (
                            <div
                                className="fin-ov-seg unbudgeted"
                                style={{ left: `${BUDGET_SPAN}%`, width: `${data.unbudgetedWidth}%`, ['--seg' as string]: COLOR_UNBUDGETED }}
                                title={`Sin presupuesto · ${money(data.unbudgeted)}`}
                            >
                                <div className="fin-ov-seg-inner">
                                    <div className="fin-ov-seg-fill" style={{ width: '100%' }} />
                                    {data.unbudgetedWidth >= MIN_LABEL_SPAN && <span className="fin-ov-seg-label">Sin presupuesto</span>}
                                </div>
                            </div>
                        )}
                    </div>

                    <div
                        className="fin-ov-track fin-ov-income"
                        role="img"
                        aria-label={`Ingresos ${money(data.income)}`}
                        title={`Ingresos · ${money(data.income)} (${pctLabel(data.income, data.totalBudget)} del presupuesto)`}
                    >
                        <div className="fin-ov-income-fill" style={{ width: `${Math.min(100, data.incomeWidth)}%` }} />
                        {data.incomeWidth > 100 && <span className="fin-ov-income-more">+</span>}
                    </div>

                    <div
                        className={`fin-ov-line ${incomeCovers ? 'ok' : 'short'}`}
                        style={{ left: `calc(var(--ov-pad) + (100% - 2 * var(--ov-pad)) * ${BUDGET_SPAN / 100})` }}
                        title={incomeCovers
                            ? `Tus ingresos cubren el presupuesto (${money(data.totalBudget)})`
                            : `Faltan ${money(data.totalBudget - data.income)} de ingresos para cubrir el presupuesto`}
                    >
                        <span className="fin-ov-line-label">Presupuesto</span>
                    </div>
                </div>
            ) : (
                <div className="fin-ov-empty glass-panel">
                    <GoogleIcon name="donut_large" size={22} />
                    <span>Define tu presupuesto para ver el plan del mes.</span>
                    <button className="glass-button fin-small" onClick={onOpenBudgets}>Ir a Presupuestos</button>
                </div>
            )}

            <div className="fin-ov-cards">
                <div className="fin-ov-card glass-panel">
                    <div className="fin-ov-card-head">
                        <span>Gastos</span>
                        {data.expenseLimit > 0 && (
                            <span className="fin-ov-ring"><ProgressRing value={data.expenseOnly / data.expenseLimit} color={COLOR_EXPENSE} />{pctLabel(data.expenseOnly, data.expenseLimit)}</span>
                        )}
                    </div>
                    <div className="fin-ov-card-value">
                        <strong className="fin-neg">{money(data.expenseOnly)}</strong>
                        {data.expenseLimit > 0 && <span>de {money(data.expenseLimit)}</span>}
                    </div>
                </div>

                <div className="fin-ov-card glass-panel">
                    <div className="fin-ov-card-head">
                        <span>Ahorro</span>
                        {data.savingsGoal > 0 && (
                            <span className="fin-ov-ring"><ProgressRing value={data.saved / data.savingsGoal} color={COLOR_SAVINGS} />{pctLabel(data.saved, data.savingsGoal)}</span>
                        )}
                    </div>
                    <div className="fin-ov-card-value">
                        <strong className="fin-sav">{money(data.saved)}</strong>
                        {data.savingsGoal > 0
                            ? <span>de {money(data.savingsGoal)}</span>
                            : <button className="fin-ov-link" onClick={onOpenBudgets}>Definir meta</button>}
                    </div>
                </div>

                <div className="fin-ov-card glass-panel">
                    <div className="fin-ov-card-head">
                        <span>Ingreso</span>
                        {hasBudget && (
                            <span className="fin-ov-ring"><ProgressRing value={data.income / data.totalBudget} color={COLOR_INCOME} />{pctLabel(data.income, data.totalBudget)}</span>
                        )}
                    </div>
                    <div className="fin-ov-card-value">
                        <strong className="fin-pos">{money(data.income)}</strong>
                        {hasBudget && <span>de {money(data.totalBudget)}</span>}
                    </div>
                </div>

                <div className="fin-ov-card glass-panel">
                    <div className="fin-ov-card-head">
                        <span>Balance</span>
                    </div>
                    <div className="fin-ov-card-value">
                        <strong className={data.balance >= 0 ? 'fin-pos' : 'fin-neg'}>
                            {data.balance >= 0 ? '+' : '−'}{money(Math.abs(data.balance))}
                        </strong>
                    </div>
                    <span className="fin-ov-card-sub">Ingresos − gastos − ahorro</span>
                </div>
            </div>
        </section>
    );
};

export default FinanceOverview;
