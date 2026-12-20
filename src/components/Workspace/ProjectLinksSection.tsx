import React from 'react';
import { useNavigate } from 'react-router-dom';
import GoogleIcon from '../GoogleIcon';
import { getCardGradient } from './ItemCard';
import { useWork } from '../../context/WorkContext';

interface ProjectLinksSectionProps {
    /** Count shown on each card, e.g. whiteboards or notes of the project. */
    countFor: (projectId: string) => number;
    countLabel: (count: number) => string;
}

/** Cards linking to each project in Work (shown on top of Whiteboards and Notas). */
const ProjectLinksSection: React.FC<ProjectLinksSectionProps> = ({ countFor, countLabel }) => {
    const navigate = useNavigate();
    const { projects } = useWork();

    return (
        <section className="whiteboards-section">
            <div className="whiteboards-section-header">
                <h2 className="whiteboards-section-title">
                    <GoogleIcon name="folder" size={22} style={{ color: 'var(--color-primary)' }} />
                    Proyectos
                    <span className="count-badge">{projects.length}</span>
                </h2>
            </div>

            {projects.length === 0 ? (
                <div className="whiteboards-empty-state">
                    <GoogleIcon name="folder_open" size={40} />
                    <p>Aún no tienes proyectos. Crea uno en la sección de Work para agrupar tus whiteboards y notas.</p>
                    <button className="btn-new-project" onClick={() => navigate('/')} style={{ marginTop: '0.5rem' }}>
                        <GoogleIcon name="work" size={18} /> Ir a Work
                    </button>
                </div>
            ) : (
                <div className="whiteboards-grid">
                    {projects.map(project => (
                        <div
                            key={project.id}
                            className="whiteboard-card"
                            onClick={() => navigate(`/?project=${project.id}`)}
                            title={`Abrir ${project.name} en Work`}
                        >
                            <div className="whiteboard-card-image" style={{ background: getCardGradient(project.name) }}>
                                <GoogleIcon name="folder" size={44} style={{ opacity: 0.85 }} />
                                <GoogleIcon name="open_in_new" size={18} className="card-corner-icon" />
                            </div>
                            <div className="whiteboard-card-content">
                                <h3 className="whiteboard-card-title">{project.name}</h3>
                                <div className="whiteboard-card-meta">
                                    <span className={`project-status ${project.isPaused ? 'status-paused' : 'status-active'}`}>
                                        {project.isPaused ? 'Pausado' : 'Activo'}
                                    </span>
                                    <span>{countLabel(countFor(project.id))}</span>
                                </div>
                            </div>
                        </div>
                    ))}
                </div>
            )}
        </section>
    );
};

export default ProjectLinksSection;
