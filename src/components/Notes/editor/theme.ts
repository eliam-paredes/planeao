import { HighlightStyle } from '@codemirror/language';
import { EditorView } from '@codemirror/view';
import { tags as t } from '@lezer/highlight';

/** Markdown + code-block highlighting, tuned to the app's dark palette */
export const noteHighlightStyle = HighlightStyle.define([
    { tag: t.heading, fontWeight: '700', color: 'var(--color-text-main)' },
    { tag: t.strong, fontWeight: '700', color: 'var(--color-text-main)' },
    { tag: t.emphasis, fontStyle: 'italic' },
    { tag: t.strikethrough, textDecoration: 'line-through', color: 'var(--color-text-muted)' },
    { tag: t.link, color: 'var(--note-link)' },
    { tag: t.url, color: 'var(--color-text-muted)' },
    { tag: t.processingInstruction, color: 'var(--note-faint)' },
    { tag: t.quote, color: 'var(--color-text-muted)' },
    { tag: t.monospace, fontFamily: 'var(--note-mono)' },
    { tag: t.contentSeparator, color: 'var(--note-faint)' },

    // Code blocks
    { tag: [t.keyword, t.operatorKeyword, t.modifier], color: '#c792ea' },
    { tag: [t.string, t.special(t.string), t.regexp], color: '#c3e88d' },
    { tag: [t.number, t.bool, t.null, t.atom], color: '#f78c6c' },
    { tag: [t.comment, t.lineComment, t.blockComment], color: '#697098', fontStyle: 'italic' },
    { tag: [t.function(t.variableName), t.function(t.propertyName)], color: '#82aaff' },
    { tag: [t.typeName, t.className, t.namespace], color: '#ffcb6b' },
    { tag: [t.propertyName, t.attributeName], color: '#89ddff' },
    { tag: [t.tagName], color: '#f07178' },
    { tag: [t.operator, t.punctuation], color: '#89ddff' },
    { tag: t.variableName, color: '#eeffff' }
]);

export const noteEditorTheme = EditorView.theme({
    '&': {
        color: 'var(--color-text-main)',
        backgroundColor: 'transparent',
        fontSize: '16px',
        height: 'auto'
    },
    '&.cm-focused': { outline: 'none' },
    '.cm-scroller': {
        fontFamily: 'inherit',
        lineHeight: '1.7',
        overflow: 'visible'
    },
    '.cm-content': {
        caretColor: 'var(--color-primary)',
        padding: '0 0 40vh'
    },
    '.cm-line': { padding: '0 4px' },
    '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--color-primary)', borderLeftWidth: '2px' },
    '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, ::selection': {
        backgroundColor: 'hsla(var(--primary-h), var(--primary-s), var(--primary-l), 0.3)'
    },
    '.cm-activeLine': { backgroundColor: 'transparent' },
    '.cm-tooltip': {
        backgroundColor: 'hsl(240, 12%, 11%)',
        border: '1px solid hsla(0, 0%, 100%, 0.1)',
        borderRadius: 'var(--radius-sm)',
        overflow: 'hidden',
        boxShadow: 'var(--shadow-md)'
    },
    '.cm-tooltip-autocomplete > ul > li': { padding: '4px 10px !important' },
    '.cm-tooltip-autocomplete > ul > li[aria-selected]': {
        backgroundColor: 'hsla(var(--primary-h), var(--primary-s), var(--primary-l), 0.3)',
        color: 'var(--color-text-main)'
    },
    '.cm-panels': { backgroundColor: 'hsl(240, 12%, 9%)', color: 'var(--color-text-main)' },
    '.cm-panels.cm-panels-top': { borderBottom: '1px solid hsla(0, 0%, 100%, 0.08)' },
    '.cm-searchMatch': { backgroundColor: 'rgba(245, 158, 11, 0.3)' },
    '.cm-searchMatch.cm-searchMatch-selected': { backgroundColor: 'rgba(245, 158, 11, 0.6)' }
}, { dark: true });
