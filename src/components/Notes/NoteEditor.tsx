import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import ReactMarkdown, { defaultUrlTransform, type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Compartment, EditorState } from '@codemirror/state';
import { EditorView, keymap, drawSelection, dropCursor, placeholder } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { syntaxHighlighting, indentUnit } from '@codemirror/language';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { languages } from '@codemirror/language-data';
import { autocompletion, completionKeymap } from '@codemirror/autocomplete';
import { search, searchKeymap, highlightSelectionMatches } from '@codemirror/search';
import GoogleIcon from '../GoogleIcon';
import { obsidianSyntax, parseWikiTarget } from './editor/obsidianSyntax';
import { livePreview, livePreviewEnabled, wikiResolver } from './editor/livePreview';
import { formattingKeymap, wikiLinkCompletion } from './editor/commands';
import { noteEditorTheme, noteHighlightStyle } from './editor/theme';

export type EditorMode = 'live' | 'source' | 'reading';

const MODE_KEY = 'planeao-note-editor-mode';
const loadMode = (): EditorMode => {
    const saved = localStorage.getItem(MODE_KEY);
    return saved === 'source' || saved === 'reading' ? saved : 'live';
};

const countWords = (text: string) => (text.match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu) || []).length;

/** [[Note|alias]] → [alias](wiki:Note) so react-markdown renders them as links */
const wikiToLinks = (md: string) =>
    md.replace(/(!?)\[\[([^[\]\n]+)\]\]/g, (whole, bang: string, inner: string) => {
        if (bang) return whole;
        const { target, alias } = parseWikiTarget(inner);
        return `[${(alias ?? inner).replace(/[[\]]/g, '')}](wiki:${encodeURIComponent(target)})`;
    });

interface MdNode { type: string; value?: string; children?: MdNode[]; data?: Record<string, unknown> }

/** remark plugin: ==text== → <mark>text</mark> */
const remarkHighlight = () => (tree: MdNode) => {
    const walk = (node: MdNode) => {
        if (!node.children || node.type === 'code' || node.type === 'inlineCode') return;
        node.children = node.children.flatMap(child => {
            if (child.type !== 'text' || !child.value?.includes('==')) {
                walk(child);
                return [child];
            }
            const parts = child.value.split(/==([^=\n]+)==/g);
            return parts.map((part, i): MdNode => i % 2
                ? { type: 'highlight', data: { hName: 'mark' }, children: [{ type: 'text', value: part }] }
                : { type: 'text', value: part }
            ).filter(n => n.type !== 'text' || n.value);
        });
    };
    walk(tree);
};

interface NoteEditorProps {
    /** Read once on mount: re-mount (change `key`) to load different content. */
    initialValue: string;
    onPersist: (markdown: string) => void;
    /** Names of the other notes, for [[ autocompletion */
    noteNames: string[];
    onOpenWikiLink: (target: string) => void;
}

const PERSIST_DELAY = 500;

/** Obsidian-style editor: one CodeMirror document with Live Preview, Source and Reading modes. */
const NoteEditor: React.FC<NoteEditorProps> = ({ initialValue, onPersist, noteNames, onOpenWikiLink }) => {
    const hostRef = useRef<HTMLDivElement>(null);
    const viewRef = useRef<EditorView | null>(null);
    const modeCompartment = useMemo(() => new Compartment(), []);
    const [mode, setModeState] = useState<EditorMode>(loadMode);
    const [readingText, setReadingText] = useState('');
    const [stats, setStats] = useState(() => ({ words: countWords(initialValue), chars: initialValue.length }));

    // Latest props for the CodeMirror callbacks (created once)
    const propsRef = useRef({ onPersist, noteNames, onOpenWikiLink });
    useLayoutEffect(() => {
        propsRef.current = { onPersist, noteNames, onOpenWikiLink };
    });

    const timerRef = useRef<number | undefined>(undefined);
    const dirtyRef = useRef(false);
    const flush = useCallback(() => {
        window.clearTimeout(timerRef.current);
        if (!dirtyRef.current || !viewRef.current) return;
        dirtyRef.current = false;
        propsRef.current.onPersist(viewRef.current.state.doc.toString());
    }, []);

    const setMode = useCallback((next: EditorMode) => {
        localStorage.setItem(MODE_KEY, next);
        setModeState(next);
    }, []);

    // ---- Create the editor once ----
    useEffect(() => {
        if (!hostRef.current) return;
        const initialMode = loadMode();

        const resolves = (target: string) => {
            const lower = target.toLowerCase();
            return propsRef.current.noteNames.some(n => n.toLowerCase() === lower);
        };

        const view = new EditorView({
            parent: hostRef.current,
            state: EditorState.create({
                doc: initialValue,
                extensions: [
                    history(),
                    drawSelection(),
                    dropCursor(),
                    EditorView.lineWrapping,
                    EditorState.allowMultipleSelections.of(true),
                    EditorState.tabSize.of(4),
                    indentUnit.of('\t'),
                    markdown({ base: markdownLanguage, codeLanguages: languages, extensions: obsidianSyntax }),
                    syntaxHighlighting(noteHighlightStyle),
                    noteEditorTheme,
                    placeholder('Empieza a escribir… usa # para títulos, - para listas, [[ para enlazar notas'),
                    search({ top: true }),
                    highlightSelectionMatches(),
                    autocompletion({
                        override: [wikiLinkCompletion(() => propsRef.current.noteNames)],
                        icons: false
                    }),
                    keymap.of([
                        ...formattingKeymap,
                        { key: 'Mod-e', run: () => { setMode('reading'); return true; } },
                        ...completionKeymap,
                        ...searchKeymap,
                        ...historyKeymap,
                        indentWithTab,
                        ...defaultKeymap
                    ]),
                    wikiResolver.of(resolves),
                    modeCompartment.of(livePreviewEnabled.of(initialMode !== 'source')),
                    livePreview(),
                    EditorView.updateListener.of(update => {
                        if (update.docChanged) {
                            dirtyRef.current = true;
                            window.clearTimeout(timerRef.current);
                            timerRef.current = window.setTimeout(flush, PERSIST_DELAY);
                            const doc = update.state.doc.toString();
                            setStats({ words: countWords(doc), chars: doc.length });
                        }
                        if (update.focusChanged && !update.view.hasFocus) flush();
                    }),
                    EditorView.domEventHandlers({
                        mousedown: (event) => {
                            if (event.button !== 0) return false;
                            const el = (event.target as HTMLElement).closest<HTMLElement>('[data-wikilink], [data-url]');
                            if (!el) return false;
                            event.preventDefault();
                            const wiki = el.getAttribute('data-wikilink');
                            if (wiki !== null) {
                                flush();
                                propsRef.current.onOpenWikiLink(wiki);
                            } else {
                                window.open(el.getAttribute('data-url') || '', '_blank', 'noopener');
                            }
                            return true;
                        }
                    })
                ]
            })
        });
        viewRef.current = view;
        if (!initialValue.trim() && initialMode !== 'reading') view.focus();

        return () => {
            flush();
            view.destroy();
            viewRef.current = null;
        };
        // initialValue is read once on mount by design
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // ---- Mode switching ----
    useEffect(() => {
        const view = viewRef.current;
        if (!view) return;
        if (mode === 'reading') {
            flush();
            setReadingText(view.state.doc.toString());
            return;
        }
        view.dispatch({ effects: modeCompartment.reconfigure(livePreviewEnabled.of(mode === 'live')) });
        view.focus();
    }, [mode, modeCompartment, flush]);

    // Ctrl/Cmd+E returns from reading mode, like Obsidian
    useEffect(() => {
        if (mode !== 'reading') return;
        const onKey = (e: KeyboardEvent) => {
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'e') {
                e.preventDefault();
                setMode('live');
            }
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [mode, setMode]);

    const readingComponents = useMemo<Components>(() => ({
        a: ({ href, children }) => {
            if (href?.startsWith('wiki:')) {
                const target = decodeURIComponent(href.slice(5));
                const exists = noteNames.some(n => n.toLowerCase() === target.toLowerCase());
                return (
                    <a
                        href="#"
                        className={`cm-md-wikilink${exists ? '' : ' cm-md-unresolved'}`}
                        onClick={(e) => { e.preventDefault(); onOpenWikiLink(target); }}
                    >
                        {children}
                    </a>
                );
            }
            return <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>;
        }
    }), [noteNames, onOpenWikiLink]);

    return (
        <div className={`note-editor note-mode-${mode}`}>
            <div className="note-editor-toolbar">
                <div className="note-mode-switch" role="tablist">
                    <button
                        className={mode === 'live' ? 'active' : ''}
                        onClick={() => setMode('live')}
                        title="Vista previa en vivo"
                    >
                        <GoogleIcon name="edit_note" size={18} /> <span>En vivo</span>
                    </button>
                    <button
                        className={mode === 'source' ? 'active' : ''}
                        onClick={() => setMode('source')}
                        title="Modo fuente (Markdown sin renderizar)"
                    >
                        <GoogleIcon name="code" size={18} /> <span>Fuente</span>
                    </button>
                    <button
                        className={mode === 'reading' ? 'active' : ''}
                        onClick={() => setMode('reading')}
                        title="Modo lectura (Ctrl+E)"
                    >
                        <GoogleIcon name="menu_book" size={18} /> <span>Lectura</span>
                    </button>
                </div>
            </div>

            <div className="note-editor-body">
                <div ref={hostRef} className="note-cm-host" hidden={mode === 'reading'} />
                {mode === 'reading' && (
                    <div className="note-reading" onDoubleClick={() => setMode('live')}>
                        {readingText.trim() ? (
                            <ReactMarkdown
                                remarkPlugins={[remarkGfm, remarkHighlight]}
                                components={readingComponents}
                                urlTransform={(url) => url.startsWith('wiki:') ? url : defaultUrlTransform(url)}
                            >
                                {wikiToLinks(readingText)}
                            </ReactMarkdown>
                        ) : (
                            <p className="note-reading-empty">Esta nota está vacía.</p>
                        )}
                    </div>
                )}
            </div>

            <div className="note-status-bar">
                <span>{stats.words} {stats.words === 1 ? 'palabra' : 'palabras'}</span>
                <span>{stats.chars} {stats.chars === 1 ? 'carácter' : 'caracteres'}</span>
            </div>
        </div>
    );
};

export default NoteEditor;
