import React from 'react';
import GoogleIcon from '../GoogleIcon';
import { useWork } from '../../context/WorkContext';

interface ProjectSelectProps {
    value?: string;
    onChange: (projectId: string | undefined) => void;
}

/** Dropdown to move a whiteboard or note into a project (or out of one). */
const ProjectSelect: React.FC<ProjectSelectProps> = ({ value, onChange }) => {
    const { projects } = useWork();
    const known = !value || projects.some(p => p.id === value);

    return (
        <label className="project-select" title="Proyecto">
            <GoogleIcon name="folder" size={18} />
            <select
                value={known ? value || '' : ''}
                onChange={(e) => onChange(e.target.value || undefined)}
            >
                <option value="">Sin proyecto</option>
                {projects.map(p => (
                    <option key={p.id} value={p.id}>{p.name}</option>
                ))}
            </select>
        </label>
    );
};

export default ProjectSelect;
