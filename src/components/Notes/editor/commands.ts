import { EditorSelection, type ChangeSpec } from '@codemirror/state';
import type { EditorView, KeyBinding } from '@codemirror/view';
import type { CompletionContext, CompletionResult, Completion } from '@codemirror/autocomplete';

/** Wraps/unwraps each selection with `marker` (Ctrl+B → **, Ctrl+I → *, ...) */
export const toggleWrap = (marker: string) => (view: EditorView): boolean => {
    const { state } = view;
    const len = marker.length;
    const tr = state.changeByRange(range => {
        const before = state.sliceDoc(range.from - len, range.from);
        const after = state.sliceDoc(range.to, range.to + len);
        // Already wrapped around the selection → unwrap
        if (before === marker && after === marker) {
            return {
                changes: [
                    { from: range.from - len, to: range.from },
                    { from: range.to, to: range.to + len }
                ],
                range: EditorSelection.range(range.from - len, range.to - len)
            };
        }
        const selected = state.sliceDoc(range.from, range.to);
        // Selection includes the markers → unwrap
        if (selected.length >= len * 2 && selected.startsWith(marker) && selected.endsWith(marker)) {
            return {
                changes: { from: range.from, to: range.to, insert: selected.slice(len, -len) },
                range: EditorSelection.range(range.from, range.to - len * 2)
            };
        }
        return {
            changes: [
                { from: range.from, insert: marker },
                { from: range.to, insert: marker }
            ],
            range: EditorSelection.range(range.from + len, range.to + len)
        };
    });
    view.dispatch(state.update(tr, { scrollIntoView: true, userEvent: 'input' }));
    return true;
};

/** Ctrl+K: wraps the selection as [text](url) and selects "url" */
export const insertLink = (view: EditorView): boolean => {
    const { state } = view;
    const tr = state.changeByRange(range => {
        const selected = state.sliceDoc(range.from, range.to);
        const isUrl = /^https?:\/\/\S+$/.test(selected);
        const insert = isUrl ? `[](${selected})` : `[${selected}](url)`;
        const cursor = isUrl
            ? EditorSelection.cursor(range.from + 1)
            : EditorSelection.range(range.from + selected.length + 3, range.from + selected.length + 6);
        return { changes: { from: range.from, to: range.to, insert }, range: cursor };
    });
    view.dispatch(state.update(tr, { scrollIntoView: true, userEvent: 'input' }));
    return true;
};

/** Ctrl+Enter: text → "- [ ] text", "- [ ]" ↔ "- [x]" (Obsidian's "toggle checkbox status") */
export const toggleTask = (view: EditorView): boolean => {
    const { state } = view;
    const changes: ChangeSpec[] = [];
    const seen = new Set<number>();
    for (const range of state.selection.ranges) {
        const line = state.doc.lineAt(range.head);
        if (seen.has(line.number)) continue;
        seen.add(line.number);
        const task = /^(\s*(?:[-*+]|\d+[.)])\s+)\[([ xX])\]/.exec(line.text);
        if (task) {
            const pos = line.from + task[1].length + 1;
            changes.push({ from: pos, to: pos + 1, insert: task[2] === ' ' ? 'x' : ' ' });
            continue;
        }
        const list = /^(\s*(?:[-*+]|\d+[.)])\s+)/.exec(line.text);
        if (list) {
            changes.push({ from: line.from + list[1].length, insert: '[ ] ' });
        } else {
            const indent = /^\s*/.exec(line.text)![0].length;
            changes.push({ from: line.from + indent, insert: '- [ ] ' });
        }
    }
    view.dispatch({ changes, scrollIntoView: true, userEvent: 'input' });
    return true;
};

export const formattingKeymap: KeyBinding[] = [
    { key: 'Mod-b', run: toggleWrap('**') },
    { key: 'Mod-i', run: toggleWrap('*') },
    { key: 'Mod-Shift-s', run: toggleWrap('~~') },
    { key: 'Mod-Shift-h', run: toggleWrap('==') },
    { key: 'Mod-`', run: toggleWrap('`') },
    { key: 'Mod-k', run: insertLink },
    { key: 'Mod-Enter', run: toggleTask }
];

/** Autocomplete for [[ wikilinks with the names of the other notes */
export const wikiLinkCompletion = (getNames: () => string[]) =>
    (context: CompletionContext): CompletionResult | null => {
        const match = context.matchBefore(/\[\[[^[\]\n|#]*/);
        if (!match) return null;
        const from = match.from + 2;
        const options: Completion[] = getNames().map(name => ({
            label: name,
            type: 'text',
            apply: (view, _completion, applyFrom, applyTo) => {
                const hasClosing = view.state.sliceDoc(applyTo, applyTo + 2) === ']]';
                const insert = hasClosing ? name : `${name}]]`;
                view.dispatch({
                    changes: { from: applyFrom, to: applyTo, insert },
                    selection: { anchor: applyFrom + name.length + 2 },
                    userEvent: 'input.complete'
                });
            }
        }));
        return { from, options, validFor: /^[^[\]\n|#]*$/ };
    };
