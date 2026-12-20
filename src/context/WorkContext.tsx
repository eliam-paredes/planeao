/* eslint-disable react-refresh/only-export-components */
import React, { createContext, useContext, useState, useEffect, type ReactNode } from 'react';
import type { Project } from '../types/work';
import { saveToLocal, loadListFromLocal, STORAGE_KEYS } from './LocalSave';

interface WorkContextType {
    projects: Project[];
    addProject: () => Project;
    renameProject: (projectId: string, name: string) => void;
    deleteProject: (projectId: string) => void;
    toggleProjectPause: (projectId: string) => void;
    reloadProjectsFromLocal: () => void;
}

const WorkContext = createContext<WorkContextType | undefined>(undefined);

export const WorkProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
    const [projects, setProjects] = useState<Project[]>(() => {
        return loadListFromLocal<Project>(STORAGE_KEYS.WORK_PROJECTS);
    });

    const reloadProjectsFromLocal = () => {
        setProjects(loadListFromLocal<Project>(STORAGE_KEYS.WORK_PROJECTS));
    };

    useEffect(() => {
        saveToLocal(STORAGE_KEYS.WORK_PROJECTS, projects);
    }, [projects]);

    const addProject = (): Project => {
        const now = Date.now();
        const newProject: Project = {
            id: crypto.randomUUID(),
            name: 'Nuevo Proyecto',
            createdAt: now,
            updatedAt: now
        };
        setProjects(prev => [...prev, newProject]);
        return newProject;
    };

    const renameProject = (projectId: string, name: string) => {
        setProjects(prev => prev.map(p =>
            p.id === projectId ? { ...p, name, updatedAt: Date.now() } : p
        ));
    };

    const deleteProject = (projectId: string) => {
        setProjects(prev => prev.filter(p => p.id !== projectId));
    };

    const toggleProjectPause = (projectId: string) => {
        setProjects(prev => prev.map(p =>
            p.id === projectId ? { ...p, isPaused: !p.isPaused, updatedAt: Date.now() } : p
        ));
    };

    return (
        <WorkContext.Provider value={{
            projects,
            addProject,
            renameProject,
            deleteProject,
            toggleProjectPause,
            reloadProjectsFromLocal
        }}>
            {children}
        </WorkContext.Provider>
    );
};

export const useWork = () => {
    const context = useContext(WorkContext);
    if (!context) {
        throw new Error('useWork must be used within a WorkProvider');
    }
    return context;
};
