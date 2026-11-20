import React, { useEffect, type ReactNode } from 'react';
import GoogleIcon from '../GoogleIcon';

interface FinanceModalProps {
    title: string;
    onClose: () => void;
    children: ReactNode;
}

const FinanceModal: React.FC<FinanceModalProps> = ({ title, onClose, children }) => {
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [onClose]);

    return (
        <div className="fin-modal-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
            <div className="fin-modal glass-modal-panel" role="dialog" aria-modal="true" aria-label={title}>
                <div className="fin-modal-header">
                    <h3>{title}</h3>
                    <button className="fin-icon-button" onClick={onClose} title="Cerrar">
                        <GoogleIcon name="close" size={20} />
                    </button>
                </div>
                {children}
            </div>
        </div>
    );
};

export default FinanceModal;
