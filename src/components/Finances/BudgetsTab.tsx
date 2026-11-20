import React, { useMemo, useState } from 'react';
import GoogleIcon from '../GoogleIcon';
import FinanceModal from './FinanceModal';
import TransactionModal from './TransactionModal';
import { useFinances } from '../../context/FinancesContext';
import type { FinanceCategory } from '../../types/finance';
import { SAVINGS_CATEGORY_ID, formatMoney, isSavingsCategory, monthKeyOf } from '../../utils/finance';

interface BudgetsTabProps {
    monthKey: string;
}

const NEW_CATEGORY_COLORS = ['#3b82f6', '#a855f7', '#14b8a6', '#f97316', '#ec4899', '#eab308', '#6366f1', '#22c55e'];

interface BudgetModalProps {
    /** Category being edited; when absent the modal adds a new budget line. */
    category?: FinanceCategory;
    currentLimit?: number;
    presetCategoryId?: string;
    onClose: () => void;
}

const BudgetModal: React.FC<BudgetModalProps> = ({ category, currentLimit, presetCategoryId, onClose }) => {
    const { categories, budgets, setBudget, addCategory } = useFinances();
    const expenseCategories = categories.filter(c => c.type === 'expense' && !c.isSavings);
    const suggestions = expenseCategories.filter(c => !budgets.some(b => b.categoryId === c.id));

    const [name, setName] = useState(categories.find(c => c.id === presetCategoryId)?.name ?? '');
    const [limit, setLimit] = useState(currentLimit ? String(currentLimit) : '');

    const parsedLimit = Number(limit);
    const isValid = parsedLimit > 0 && (!!category || name.trim() !== '');

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        if (!isValid) return;
        let targetId = category?.id;
        if (!targetId) {
            // Reuse an existing expense category with the same name; otherwise create one.
            const trimmed = name.trim();
            const match = expenseCategories.find(c => c.name.trim().toLocaleLowerCase('es') === trimmed.toLocaleLowerCase('es'));
            targetId = match?.id ?? addCategory({
                name: trimmed,
                icon: 'sell',
                color: NEW_CATEGORY_COLORS[categories.length % NEW_CATEGORY_COLORS.length],
                type: 'expense',
            });
        }
        setBudget(targetId, parsedLimit);
        onClose();
    };

    return (
        <FinanceModal
            title={category?.isSavings ? 'Meta de ahorro mensual' : category ? `Editar presupuesto: ${category.name}` : 'Agregar al presupuesto'}
            onClose={onClose}
        >
            <form className="fin-form" onSubmit={handleSubmit}>
                {!category && (
                    <label className="fin-field">
                        <span>¿Qué quieres presupuestar?</span>
                        <input
                            className="glass-input"
                            type="text"
                            list="fin-budget-suggestions"
                            value={name}
                            onChange={e => setName(e.target.value)}
                            placeholder="Ej: Comida, Gimnasio, Universidad"
                            autoFocus={!presetCategoryId}
                            required
                        />
                        <datalist id="fin-budget-suggestions">
                            {suggestions.map(c => <option key={c.id} value={c.name} />)}
                        </datalist>
                    </label>
                )}

                <label className="fin-field">
                    <span>{category?.isSavings ? '¿Cuánto quieres apartar cada mes?' : 'Límite mensual'}</span>
                    <input
                        className="glass-input fin-amount-input"
                        type="number"
                        inputMode="decimal"
                        min="0"
                        step="any"
                        value={limit}
                        onChange={e => setLimit(e.target.value)}
                        placeholder="0"
                        autoFocus={!!category || !!presetCategoryId}
                        required
                    />
                </label>

                <div className="fin-form-actions">
                    <span style={{ flex: 1 }} />
                    <button type="button" className="glass-button" onClick={onClose}>Cancelar</button>
                    <button type="submit" className="glass-button fin-primary-button" disabled={!isValid}>
                        {category ? 'Guardar' : 'Agregar'}
                    </button>
                </div>
            </form>
        </FinanceModal>
    );
};

const BudgetsTab: React.FC<BudgetsTabProps> = ({ monthKey }) => {
    const { categories, budgets, transactions, settings, setBudget, getCategory } = useFinances();
    const [modal, setModal] = useState<{ category?: FinanceCategory; limit?: number; presetId?: string } | null>(null);
    const [savingNow, setSavingNow] = useState(false);
    const currency = settings.currency;

    const { spentByCategory, income } = useMemo(() => {
        const map = new Map<string, number>();
        let inc = 0;
        for (const t of transactions) {
            if (monthKeyOf(t.date) !== monthKey) continue;
            if (t.type === 'income') inc += t.amount;
            else map.set(t.categoryId, (map.get(t.categoryId) ?? 0) + t.amount);
        }
        return { spentByCategory: map, income: inc };
    }, [transactions, monthKey]);

    const savingsCategory = getCategory(SAVINGS_CATEGORY_ID);
    const savingsGoal = budgets.find(b => isSavingsCategory(b.categoryId))?.limit ?? 0;
    const saved = spentByCategory.get(SAVINGS_CATEGORY_ID) ?? 0;

    const rows = budgets
        .filter(b => !isSavingsCategory(b.categoryId))
        .map(b => ({
            category: categories.find(c => c.id === b.categoryId),
            limit: b.limit,
            spent: spentByCategory.get(b.categoryId) ?? 0,
        }))
        .filter((r): r is { category: FinanceCategory; limit: number; spent: number } => !!r.category)
        .sort((a, b) => b.spent / b.limit - a.spent / a.limit);

    const unbudgeted = categories
        .filter(c => c.type === 'expense' && !c.isSavings && !budgets.some(b => b.categoryId === c.id))
        .map(c => ({ category: c, spent: spentByCategory.get(c.id) ?? 0 }))
        .filter(r => r.spent > 0)
        .sort((a, b) => b.spent - a.spent);

    const totalLimit = rows.reduce((s, r) => s + r.limit, 0);
    const totalSpent = rows.reduce((s, r) => s + r.spent, 0);
    const unassigned = income - savingsGoal - totalLimit;
    // Saving is a mandatory outflow, so it counts in the overall budget like any other line.
    const overallLimit = totalLimit + savingsGoal;
    const overallSpent = totalSpent + (savingsGoal > 0 ? saved : 0);
    const savedPct = savingsGoal > 0 ? Math.min(100, (saved / savingsGoal) * 100) : 0;

    const statusOf = (spent: number, limit: number) => {
        const ratio = spent / limit;
        if (ratio > 1) return 'over';
        if (ratio >= 0.8) return 'warn';
        return 'ok';
    };

    const handleRemove = (c: FinanceCategory) => {
        if (window.confirm(`¿Quitar "${c.name}" del presupuesto? Sus movimientos no se borran.`)) {
            setBudget(c.id, 0);
        }
    };

    return (
        <div className="fin-tab">
            {savingsCategory && (
                <div className={`fin-savings-card glass-panel ${savingsGoal > 0 && saved >= savingsGoal ? 'done' : ''}`}>
                    <div className="fin-budget-head">
                        <span className="fin-cat-icon" style={{ background: `${savingsCategory.color}26`, color: savingsCategory.color }}>
                            <GoogleIcon name={savingsCategory.icon} size={22} />
                        </span>
                        <div className="fin-tx-main">
                            <span className="fin-budget-name">Meta de ahorro</span>
                            <span className="fin-label">Lo primero que apartas cada mes, antes de gastar</span>
                        </div>
                        {savingsGoal > 0 && (
                            <>
                                <button className="fin-icon-button" onClick={() => setModal({ category: savingsCategory, limit: savingsGoal })} title="Editar meta">
                                    <GoogleIcon name="edit" size={17} />
                                </button>
                                <button
                                    className="fin-icon-button fin-remove-button"
                                    onClick={() => window.confirm('¿Quitar la meta de ahorro? Lo ya ahorrado no se borra.') && setBudget(SAVINGS_CATEGORY_ID, 0)}
                                    title="Quitar meta"
                                >
                                    <GoogleIcon name="close" size={18} />
                                </button>
                            </>
                        )}
                    </div>

                    {savingsGoal > 0 ? (
                        <>
                            <div className="fin-budget-amounts">
                                <span className="fin-budget-spent fin-sav">{formatMoney(saved, currency)}</span>
                                <span className="fin-label">de {formatMoney(savingsGoal, currency)} este mes</span>
                                <span style={{ flex: 1 }} />
                                <button className="glass-button fin-savings-button fin-small" onClick={() => setSavingNow(true)}>
                                    <GoogleIcon name="add" size={16} /> Ahorrar
                                </button>
                            </div>
                            <div className="fin-progress large">
                                <div className="fin-progress-fill savings" style={{ width: `${savedPct}%` }} />
                            </div>
                            <span className="fin-label">
                                {saved >= savingsGoal
                                    ? `¡Meta cumplida!${saved > savingsGoal ? ` Ahorraste ${formatMoney(saved - savingsGoal, currency)} de más.` : ''}`
                                    : `Te falta apartar ${formatMoney(savingsGoal - saved, currency)}`}
                            </span>
                        </>
                    ) : (
                        <div className="fin-budget-amounts">
                            <span className="fin-label">Aún no defines cuánto ahorrar al mes.</span>
                            <span style={{ flex: 1 }} />
                            <button className="glass-button fin-savings-button fin-small" onClick={() => setModal({ category: savingsCategory })}>
                                <GoogleIcon name="flag" size={16} /> Definir meta
                            </button>
                        </div>
                    )}
                </div>
            )}

            {(savingsGoal > 0 || rows.length > 0) && (
                <div className="fin-plan glass-panel">
                    <span className="fin-label">Plan del mes</span>
                    {income > 0 ? (
                        <div className="fin-plan-row">
                            <div><span className="fin-label">Ingresos</span><strong className="fin-pos">{formatMoney(income, currency)}</strong></div>
                            <span className="fin-plan-op">−</span>
                            <div><span className="fin-label">Ahorro</span><strong className="fin-sav">{formatMoney(savingsGoal, currency)}</strong></div>
                            <span className="fin-plan-op">−</span>
                            <div><span className="fin-label">Partidas</span><strong>{formatMoney(totalLimit, currency)}</strong></div>
                            <span className="fin-plan-op">=</span>
                            <div>
                                <span className="fin-label">{unassigned >= 0 ? 'Sin asignar' : 'Te pasas por'}</span>
                                <strong className={unassigned >= 0 ? '' : 'fin-neg'}>{formatMoney(Math.abs(unassigned), currency)}</strong>
                            </div>
                        </div>
                    ) : (
                        <span className="fin-hint" style={{ margin: 0 }}>
                            <GoogleIcon name="info" size={16} /> Registra tus ingresos de este mes para ver si tu ahorro y tus partidas caben en ellos.
                        </span>
                    )}
                </div>
            )}

            <div className="fin-toolbar">
                {rows.length > 0 && (
                    <div className="fin-toolbar-total">
                        <span className="fin-label">Partidas de gasto</span>
                        <strong>{formatMoney(totalLimit, currency)}</strong>
                    </div>
                )}
                <span style={{ flex: 1 }} />
                <button className="glass-button fin-primary-button" onClick={() => setModal({})}>
                    <GoogleIcon name="add" size={18} /> Agregar partida
                </button>
            </div>

            {rows.length === 0 ? (
                <div className="fin-empty glass-panel">
                    <GoogleIcon name="donut_large" size={40} />
                    <p>Aún no tienes presupuesto. Agrega las cosas en las que quieres controlar cuánto gastas al mes.</p>
                    <button className="glass-button fin-primary-button" onClick={() => setModal({})}>Agregar la primera partida</button>
                </div>
            ) : (
                <>
                    <div className="fin-budget-summary glass-panel">
                        <div>
                            <span className="fin-label">
                                {savingsGoal > 0 ? 'Gastado en lo presupuestado (ahorro incluido)' : 'Gastado en lo presupuestado'}
                            </span>
                            <strong>{formatMoney(overallSpent, currency)} <small>de {formatMoney(overallLimit, currency)}</small></strong>
                        </div>
                        <div className="fin-progress large">
                            <div
                                className={`fin-progress-fill ${statusOf(overallSpent, overallLimit)}`}
                                style={{ width: `${Math.min(100, (overallSpent / overallLimit) * 100)}%` }}
                            />
                        </div>
                        <span className="fin-label">
                            {overallSpent <= overallLimit
                                ? `Te quedan ${formatMoney(overallLimit - overallSpent, currency)}`
                                : `Te pasaste por ${formatMoney(overallSpent - overallLimit, currency)}`}
                        </span>
                    </div>

                    <div className="fin-budget-grid">
                        {rows.map(({ category: c, limit, spent }) => {
                            const status = statusOf(spent, limit);
                            return (
                                <div key={c.id} className={`fin-budget-card glass-panel ${status}`}>
                                    <div className="fin-budget-head">
                                        <span className="fin-cat-icon" style={{ background: `${c.color}26`, color: c.color }}>
                                            <GoogleIcon name={c.icon} size={20} />
                                        </span>
                                        <span className="fin-budget-name">{c.name}</span>
                                        <button className="fin-icon-button" onClick={() => setModal({ category: c, limit })} title="Editar límite">
                                            <GoogleIcon name="edit" size={17} />
                                        </button>
                                        <button className="fin-icon-button fin-remove-button" onClick={() => handleRemove(c)} title="Quitar del presupuesto">
                                            <GoogleIcon name="close" size={18} />
                                        </button>
                                    </div>

                                    <div className="fin-budget-amounts">
                                        <span className="fin-budget-spent">{formatMoney(spent, currency)}</span>
                                        <span className="fin-label">de {formatMoney(limit, currency)}</span>
                                    </div>

                                    <div className="fin-progress">
                                        <div className={`fin-progress-fill ${status}`} style={{ width: `${Math.min(100, (spent / limit) * 100)}%` }} />
                                    </div>
                                    <span className={`fin-label ${status === 'over' ? 'fin-neg' : ''}`}>
                                        {spent <= limit
                                            ? `Quedan ${formatMoney(limit - spent, currency)}`
                                            : `Excedido por ${formatMoney(spent - limit, currency)}`}
                                    </span>
                                </div>
                            );
                        })}
                    </div>
                </>
            )}

            {unbudgeted.length > 0 && (
                <section className="fin-unbudgeted">
                    <h3>Gastos sin presupuesto este mes</h3>
                    <div className="fin-unbudgeted-list glass-panel">
                        {unbudgeted.map(({ category: c, spent }) => (
                            <div key={c.id} className="fin-unbudgeted-row">
                                <span className="fin-cat-icon" style={{ background: `${c.color}26`, color: c.color }}>
                                    <GoogleIcon name={c.icon} size={18} />
                                </span>
                                <span className="fin-budget-name">{c.name}</span>
                                <span className="fin-tx-amount">{formatMoney(spent, currency)}</span>
                                <button className="glass-button fin-small" onClick={() => setModal({ presetId: c.id })}>
                                    <GoogleIcon name="add" size={16} /> Presupuestar
                                </button>
                            </div>
                        ))}
                    </div>
                </section>
            )}

            {savingNow && (
                <TransactionModal defaultType="expense" defaultCategoryId={SAVINGS_CATEGORY_ID} onClose={() => setSavingNow(false)} />
            )}

            {modal && (
                <BudgetModal
                    category={modal.category}
                    currentLimit={modal.limit}
                    presetCategoryId={modal.presetId}
                    onClose={() => setModal(null)}
                />
            )}
        </div>
    );
};

export default BudgetsTab;
