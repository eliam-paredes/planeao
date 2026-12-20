export interface WhiteboardData {
    elements?: readonly Record<string, unknown>[];
    appState?: Record<string, unknown>;
    files?: Record<string, unknown>;
    updatedAt?: number;
}

export interface StandaloneWhiteboard {
    id: string;
    name: string;
    createdAt: number;
    updatedAt: number;
    projectId?: string; // Project that groups this whiteboard (none = loose)
    whiteboardData?: WhiteboardData;
}

export interface Note {
    id: string;
    name: string;
    content: string; // Markdown
    createdAt: number;
    updatedAt: number;
    projectId?: string; // Project that groups this note (none = loose)
}

/** A project only groups whiteboards and notes. */
export interface Project {
    id: string;
    name: string;
    isPaused?: boolean;
    createdAt?: number;
    updatedAt?: number;
}
