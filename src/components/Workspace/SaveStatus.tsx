import React from 'react';
import GoogleIcon from '../GoogleIcon';

const SaveStatus: React.FC<{ cloudStatus: string; isSaving: boolean }> = ({ cloudStatus, isSaving }) => {
    if (cloudStatus === 'checking') {
        return (
            <span className="save-status saving" style={{ color: 'var(--color-primary-light, #60a5fa)' }}>
                <GoogleIcon name="cloud_sync" size={14} className="spin-icon" /> Verificando nube...
            </span>
        );
    }
    if (cloudStatus === 'cloud_updated') {
        return (
            <span className="save-status saved" style={{ color: '#10b981' }}>
                <GoogleIcon name="cloud_download" size={14} /> Versión de la nube cargada
            </span>
        );
    }
    if (isSaving) {
        return (
            <span className="save-status saving">
                <GoogleIcon name="sync" size={14} className="spin-icon" /> Guardando...
            </span>
        );
    }
    return (
        <span className="save-status saved">
            <GoogleIcon name="check_circle" size={14} /> Guardado
        </span>
    );
};

export default SaveStatus;
