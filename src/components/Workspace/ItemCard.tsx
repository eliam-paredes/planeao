/* eslint-disable react-refresh/only-export-components */
import React from 'react';
import GoogleIcon from '../GoogleIcon';

/** Generates a stable gradient for a card based on a name hash. */
export const getCardGradient = (name: string) => {
    let hash = 0;
    for (let i = 0; i < name.length; i++) {
        hash = name.charCodeAt(i) + ((hash << 5) - hash);
    }
    const h1 = Math.abs(hash) % 360;
    const h2 = (h1 + 40) % 360;
    return `linear-gradient(135deg, hsl(${h1}, 70%, 45%), hsl(${h2}, 80%, 25%))`;
};

export const formatDate = (timestamp?: number) => {
    if (!timestamp) return 'Sin actividad';
    return new Date(timestamp).toLocaleDateString('es-MX', {
        day: 'numeric',
        month: 'short',
        year: 'numeric'
    });
};

export const wordCountLabel = (text?: string) => {
    const words = (text || '').trim().split(/\s+/).filter(Boolean).length;
    return words ? `${words} ${words === 1 ? 'palabra' : 'palabras'}` : 'Vacía';
};

interface ItemCardProps {
    icon: string;
    title: string;
    /** Seed for the gradient; defaults to the title. */
    seed?: string;
    tag?: string;
    metaLeft: React.ReactNode;
    metaRight: React.ReactNode;
    onClick: () => void;
}

const ItemCard: React.FC<ItemCardProps> = ({ icon, title, seed, tag, metaLeft, metaRight, onClick }) => (
    <div className="whiteboard-card" onClick={onClick} title={`Abrir ${title}`}>
        <div className="whiteboard-card-image" style={{ background: getCardGradient(seed ?? title) }}>
            <GoogleIcon name={icon} size={44} style={{ opacity: 0.85 }} />
            {tag && <span className="item-card-tag">{tag}</span>}
        </div>
        <div className="whiteboard-card-content">
            <h3 className="whiteboard-card-title">{title}</h3>
            <div className="whiteboard-card-meta">
                <span>{metaLeft}</span>
                <span>{metaRight}</span>
            </div>
        </div>
    </div>
);

interface NewItemCardProps {
    label: string;
    onClick: () => void;
}

export const NewItemCard: React.FC<NewItemCardProps> = ({ label, onClick }) => (
    <div className="whiteboard-card-new" onClick={onClick}>
        <GoogleIcon name="add" size={32} />
        <span style={{ fontWeight: 600 }}>{label}</span>
    </div>
);

export default ItemCard;
