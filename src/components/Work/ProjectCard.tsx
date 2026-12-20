import React from 'react';
import type { Project } from '../../types/work';
import GoogleIcon from '../GoogleIcon';
import { getCardGradient } from '../Workspace/ItemCard';

interface ProjectCardProps {
    project: Project;
    whiteboardCount: number;
    noteCount: number;
    onClick: (projectId: string) => void;
}

const ProjectCard: React.FC<ProjectCardProps> = ({ project, whiteboardCount, noteCount, onClick }) => (
    <div className="project-card" onClick={() => onClick(project.id)}>
        <div className="project-card-image" style={{ background: getCardGradient(project.name) }}>
            <GoogleIcon name="folder" size={44} style={{ opacity: 0.8 }} />
        </div>
        <div className="project-card-content">
            <h3 className="project-card-title">{project.name}</h3>
            <div className="project-card-meta">
                <span className={`project-status ${project.isPaused ? 'status-paused' : 'status-active'}`}>
                    {project.isPaused ? 'Pausado' : 'Activo'}
                </span>
                <span className="project-orders-count" title="Whiteboards · Notas">
                    <GoogleIcon name="draw" size={14} /> {whiteboardCount}
                    {'  '}
                    <GoogleIcon name="description" size={14} /> {noteCount}
                </span>
            </div>
        </div>
    </div>
);

export default ProjectCard;
