import React, { useState } from 'react';
import GoogleIcon from '../GoogleIcon';
import FinanceModal from './FinanceModal';
import { useFinances } from '../../context/FinancesContext';
import type { FinanceCategory, TransactionType } from '../../types/finance';

const ICON_OPTIONS = [
    'restaurant', 'local_cafe', 'home', 'directions_bus', 'directions_car', 'local_gas_station', 'bolt', 'wifi',
    'subscriptions', 'favorite', 'medication', 'fitness_center', 'sports_esports', 'movie', 'shopping_bag',
    'shopping_cart', 'checkroom', 'pets', 'school', 'flight', 'card_giftcard', 'build', 'more_horiz',
    'payments', 'work', 'savings', 'trending_up', 'account_balance', 'sell', 'redeem',
];

const COLOR_OPTIONS = ['#f97316', '#eab308', '#84cc16', '#22c55e', '#10b981', '#14b8a6', '#06b6d4', '#3b82f6', '#6366f1', '#a855f7', '#ec4899', '#ef4444', '#64748b'];

interface CategoryModalProps {
    category?: FinanceCategory;
    defaultType: TransactionType;
    onClose: () => void;
}

const CategoryModal: React.FC<CategoryModalProps> = ({ category, defaultType, onClose }) => {
    const { categories, transactions, addCategory, updateCategory, deleteCategory } = useFinances();
    const [name, setName] = useState(category?.name ?? '');
    const [icon, setIcon] = useState(category?.icon ?? 'sell');
    const [color, setColor] = useState(category?.color ?? COLOR_OPTIONS[7]);
    const type = category?.type ?? defaultType;

    const siblings = categories.filter(c => c.type === type && c.id !== category?.id && !c.isSavings);
    const [fallbackId, setFallbackId] = useState(siblings[siblings.length - 1]?.id ?? '');
    const usage = category
        ? transactions.filter(t => t.categoryId === category.id).length
        : 0;

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        if (!name.trim()) return;
        const input = { name: name.trim(), icon, color, type };
        if (category) updateCategory(category.id, input);
        else addCategory(input);
        onClose();
    };

    const handleDelete = () => {
        if (!category) return;
        if (siblings.length === 0) {
            alert('Debe quedar al menos una categoría de este tipo.');
            return;
        }
        const target = siblings.find(s => s.id === fallbackId);
        const msg = usage > 0
            ? `¿Eliminar "${category.name}"? Sus ${usage} movimiento(s)/pago(s) pasarán a "${target?.name}".`
            : `¿Eliminar "${category.name}"?`;
        if (window.confirm(msg)) {
            deleteCategory(category.id, fallbackId);
            onClose();
        }
    };

    return (
        <FinanceModal title={category ? 'Editar categoría' : `Nueva categoría de ${type === 'expense' ? 'gasto' : 'ingreso'}`} onClose={onClose}>
            <form className="fin-form" onSubmit={handleSubmit}>
                <div className="fin-cat-preview">
                    <span className="fin-cat-icon large" style={{ background: `${color}26`, color }}>
                        <GoogleIcon name={icon} size={28} />
                    </span>
                    <input className="glass-input" type="text" value={name} onChange={e => setName(e.target.value)} placeholder="Nombre" autoFocus required />
                </div>

                <div className="fin-field">
                    <span>Ícono</span>
                    <div className="fin-icon-picker">
                        {ICON_OPTIONS.map(i => (
                            <button type="button" key={i} className={i === icon ? 'active' : ''} onClick={() => setIcon(i)} title={i}>
                                <GoogleIcon name={i} size={20} />
                            </button>
                        ))}
                    </div>
                </div>

                <div className="fin-field">
                    <span>Color</span>
                    <div className="fin-color-picker">
                        {COLOR_OPTIONS.map(c => (
                            <button type="button" key={c} className={c === color ? 'active' : ''} style={{ background: c }} onClick={() => setColor(c)} aria-label={c} />
                        ))}
                    </div>
                </div>

                {category && usage > 0 && siblings.length > 0 && (
                    <label className="fin-field">
                        <span>Si la eliminas, mover sus {usage} registro(s) a</span>
                        <select className="glass-input" value={fallbackId} onChange={e => setFallbackId(e.target.value)}>
                            {siblings.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                        </select>
                    </label>
                )}

                <div className="fin-form-actions">
                    {category && !category.isSavings && (
                        <button type="button" className="glass-button fin-danger-button" onClick={handleDelete}>Eliminar</button>
                    )}
                    {category?.isSavings && <span className="fin-label">Categoría de ahorro: no se puede eliminar.</span>}
                    <span style={{ flex: 1 }} />
                    <button type="button" className="glass-button" onClick={onClose}>Cancelar</button>
                    <button type="submit" className="glass-button fin-primary-button" disabled={!name.trim()}>
                        {category ? 'Guardar' : 'Crear'}
                    </button>
                </div>
            </form>
        </FinanceModal>
    );
};

const CategoriesTab: React.FC = () => {
    const { categories } = useFinances();
    const [editing, setEditing] = useState<FinanceCategory | null>(null);
    const [creating, setCreating] = useState<TransactionType | null>(null);

    const renderGroup = (type: TransactionType, title: string) => (
        <section className="fin-cat-section">
            <div className="fin-cat-section-header">
                <h3>{title}</h3>
                <button className="glass-button fin-small" onClick={() => setCreating(type)}>
                    <GoogleIcon name="add" size={16} /> Nueva
                </button>
            </div>
            <div className="fin-cat-grid">
                {categories.filter(c => c.type === type).map(c => (
                    <button key={c.id} className="fin-cat-chip glass-panel" onClick={() => setEditing(c)}>
                        <span className="fin-cat-icon" style={{ background: `${c.color}26`, color: c.color }}>
                            <GoogleIcon name={c.icon} size={20} />
                        </span>
                        <span>{c.name}</span>
                    </button>
                ))}
            </div>
        </section>
    );

    return (
        <div className="fin-tab">
            {renderGroup('expense', 'Gastos')}
            {renderGroup('income', 'Ingresos')}
            {creating && <CategoryModal defaultType={creating} onClose={() => setCreating(null)} />}
            {editing && <CategoryModal category={editing} defaultType={editing.type} onClose={() => setEditing(null)} />}
        </div>
    );
};

export default CategoriesTab;
