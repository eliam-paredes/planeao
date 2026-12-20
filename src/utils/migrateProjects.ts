import { getLocalPayload, loadListFromLocal, saveToLocal, STORAGE_KEYS } from '../context/LocalSave';
import type { Note, StandaloneWhiteboard, WhiteboardData } from '../types/work';

/**
 * Projects used to hold a single whiteboard and a markdown description.
 * They now only group whiteboards and notes, so each legacy project whiteboard
 * becomes a whiteboard and each description becomes a note, both linked to the project.
 *
 * Deterministic ids keep this idempotent: if old project data comes back from the
 * cloud (another device on an older version), nothing gets duplicated.
 */
export const migrateLegacyProjects = () => {
    const payload = getLocalPayload<Record<string, unknown>[]>(STORAGE_KEYS.WORK_PROJECTS);
    if (!payload || !Array.isArray(payload._data)) return;

    const projects = payload._data.filter(Boolean);
    const hasLegacy = projects.some(p => p && ('whiteboardData' in p || 'description' in p));
    if (!hasLegacy) return;

    const whiteboards = loadListFromLocal<StandaloneWhiteboard>(STORAGE_KEYS.STANDALONE_WHITEBOARDS);
    const notes = loadListFromLocal<Note>(STORAGE_KEYS.NOTES);
    const now = Date.now();
    let whiteboardsChanged = false;
    let notesChanged = false;

    const cleanedProjects = projects.map(p => {
        const { whiteboardData, description, ...rest } = p as {
            whiteboardData?: WhiteboardData;
            description?: string;
            id: string;
            name: string;
        };

        if (whiteboardData?.elements?.length) {
            const id = `wb-${rest.id}`;
            if (!whiteboards.some(w => w.id === id)) {
                whiteboards.push({
                    id,
                    name: rest.name || 'Whiteboard',
                    projectId: rest.id,
                    createdAt: now,
                    updatedAt: whiteboardData.updatedAt || now,
                    whiteboardData
                });
                whiteboardsChanged = true;
            }
        }

        if (typeof description === 'string' && description.trim()) {
            const id = `note-${rest.id}`;
            if (!notes.some(n => n.id === id)) {
                notes.push({
                    id,
                    name: `Información de ${rest.name || 'proyecto'}`,
                    content: description,
                    projectId: rest.id,
                    createdAt: now,
                    updatedAt: now
                });
                notesChanged = true;
            }
        }

        return rest;
    });

    if (whiteboardsChanged) saveToLocal(STORAGE_KEYS.STANDALONE_WHITEBOARDS, whiteboards);
    if (notesChanged) saveToLocal(STORAGE_KEYS.NOTES, notes);
    saveToLocal(STORAGE_KEYS.WORK_PROJECTS, cleanedProjects);
};
