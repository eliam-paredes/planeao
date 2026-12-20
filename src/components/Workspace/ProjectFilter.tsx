/* eslint-disable react-refresh/only-export-components */
import React from 'react';
import type { Project } from '../../types/work';

export type ProjectFilterValue = 'all' | 'none' | string;

interface ProjectFilterProps {
    projects: Project[];
    value: ProjectFilterValue;
    onChange: (value: ProjectFilterValue) => void;
    /** Item count per filter value, shown next to each chip. */
    counts: Record<string, number>;
}

/** Chips to filter a list of whiteboards/notes by project. */
const ProjectFilter: React.FC<ProjectFilterProps> = ({ projects, value, onChange, counts }) => {
    const chips: { id: ProjectFilterValue; label: string }[] = [
        { id: 'all', label: 'Todos' },
        { id: 'none', label: 'Sin proyecto' },
        ...projects.map(p => ({ id: p.id, label: p.name }))
    ];

    return (
        <div className="project-filter">
            {chips.map(chip => (
                <button
                    key={chip.id}
                    className={`project-filter-chip ${value === chip.id ? 'active' : ''}`}
                    onClick={() => onChange(chip.id)}
                >
                    {chip.label}
                    <span className="project-filter-count">{counts[chip.id] || 0}</span>
                </button>
            ))}
        </div>
    );
};

/** Filter items by the selected chip. Items of a deleted project count as "Sin proyecto". */
export function filterByProject<T extends { projectId?: string }>(
    items: T[],
    filter: ProjectFilterValue,
    projects: Project[]
): T[] {
    const ids = new Set(projects.map(p => p.id));
    if (filter === 'all') return items;
    if (filter === 'none') return items.filter(i => !i.projectId || !ids.has(i.projectId));
    return items.filter(i => i.projectId === filter);
}

export function countByProject<T extends { projectId?: string }>(items: T[], projects: Project[]) {
    const counts: Record<string, number> = { all: items.length };
    for (const p of projects) counts[p.id] = 0;
    counts.none = 0;
    for (const item of items) {
        if (item.projectId && item.projectId in counts && item.projectId !== 'all' && item.projectId !== 'none') {
            counts[item.projectId]++;
        } else {
            counts.none++;
        }
    }
    return counts;
}

export default ProjectFilter;
