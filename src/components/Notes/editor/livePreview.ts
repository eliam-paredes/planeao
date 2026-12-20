import { Facet, StateEffect, StateField, type EditorState, type Range, type Extension } from '@codemirror/state';
import { Decoration, EditorView, WidgetType, type DecorationSet } from '@codemirror/view';
import { syntaxTree } from '@codemirror/language';
import type { SyntaxNode } from '@lezer/common';
import { parseWikiTarget } from './obsidianSyntax';

/* ------------------------------------------------------------------ */
/* Configuration                                                       */
/* ------------------------------------------------------------------ */

/** true = Live Preview (syntax hidden away from the cursor), false = Source mode */
export const livePreviewEnabled = Facet.define<boolean, boolean>({
    combine: values => values.length ? values[values.length - 1] : true
});

/** Tells whether a [[wikilink]] target exists, to dim unresolved links like Obsidian */
export const wikiResolver = Facet.define<(target: string) => boolean, (target: string) => boolean>({
    combine: values => values[values.length - 1] ?? (() => true)
});

const setFocused = StateEffect.define<boolean>();

const focusedField = StateField.define<boolean>({
    create: () => false,
    update(value, tr) {
        for (const effect of tr.effects) if (effect.is(setFocused)) value = effect.value;
        return value;
    }
});

/* ------------------------------------------------------------------ */
/* Widgets                                                             */
/* ------------------------------------------------------------------ */

class BulletWidget extends WidgetType {
    toDOM() {
        const el = document.createElement('span');
        el.className = 'cm-md-bullet';
        el.textContent = '•';
        return el;
    }
    eq() { return true; }
}

class CheckboxWidget extends WidgetType {
    readonly checked: boolean;
    constructor(checked: boolean) {
        super();
        this.checked = checked;
    }
    eq(other: CheckboxWidget) { return other.checked === this.checked; }
    toDOM(view: EditorView) {
        const box = document.createElement('input');
        box.type = 'checkbox';
        box.className = 'cm-md-checkbox';
        box.checked = this.checked;
        box.addEventListener('mousedown', e => {
            e.preventDefault();
            const pos = view.posAtDOM(box);
            const marker = view.state.sliceDoc(pos, pos + 3);
            if (!/^\[[ xX]\]$/.test(marker)) return;
            view.dispatch({ changes: { from: pos + 1, to: pos + 2, insert: this.checked ? ' ' : 'x' } });
        });
        return box;
    }
    ignoreEvent() { return true; }
}

class ImageWidget extends WidgetType {
    readonly url: string;
    readonly alt: string;
    constructor(url: string, alt: string) {
        super();
        this.url = url;
        this.alt = alt;
    }
    eq(other: ImageWidget) { return other.url === this.url && other.alt === this.alt; }
    toDOM() {
        const img = document.createElement('img');
        img.className = 'cm-md-image';
        img.src = this.url;
        img.alt = this.alt;
        img.title = this.alt;
        return img;
    }
}

class HrWidget extends WidgetType {
    toDOM() {
        const el = document.createElement('span');
        el.className = 'cm-md-hr';
        return el;
    }
    eq() { return true; }
}

class CodeLangWidget extends WidgetType {
    readonly lang: string;
    constructor(lang: string) {
        super();
        this.lang = lang;
    }
    eq(other: CodeLangWidget) { return other.lang === this.lang; }
    toDOM() {
        const el = document.createElement('span');
        el.className = 'cm-md-code-lang';
        el.textContent = this.lang;
        return el;
    }
}

const CALLOUT_ICONS: Record<string, string> = {
    note: '✎', info: 'ℹ', tip: '💡', hint: '💡', important: '❗', success: '✔', check: '✔', done: '✔',
    question: '?', help: '?', faq: '?', warning: '⚠', caution: '⚠', attention: '⚠',
    failure: '✖', fail: '✖', missing: '✖', danger: '⚡', error: '⚡', bug: '🐞',
    example: '☰', quote: '❝', cite: '❝', abstract: '☷', summary: '☷', tldr: '☷', todo: '☑'
};

class CalloutTitleWidget extends WidgetType {
    readonly type: string;
    readonly showLabel: boolean;
    constructor(type: string, showLabel: boolean) {
        super();
        this.type = type;
        this.showLabel = showLabel;
    }
    eq(other: CalloutTitleWidget) { return other.type === this.type && other.showLabel === this.showLabel; }
    toDOM() {
        const el = document.createElement('span');
        el.className = 'cm-md-callout-icon';
        el.textContent = CALLOUT_ICONS[this.type] ?? '✎';
        if (this.showLabel) {
            const label = document.createElement('span');
            label.className = 'cm-md-callout-label';
            label.textContent = this.type.charAt(0).toUpperCase() + this.type.slice(1);
            el.appendChild(label);
        }
        return el;
    }
}

const escapeHtml = (text: string) =>
    text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Tiny inline renderer for table cells */
const renderInline = (text: string) =>
    escapeHtml(text)
        .replace(/`([^`]+)`/g, '<code>$1</code>')
        .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
        .replace(/(^|[^*])\*([^*]+)\*/g, '$1<em>$2</em>')
        .replace(/~~([^~]+)~~/g, '<s>$1</s>')
        .replace(/==([^=]+)==/g, '<mark>$1</mark>')
        .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '<span class="cm-md-wikilink">$2</span>')
        .replace(/\[\[([^\]]+)\]\]/g, '<span class="cm-md-wikilink">$1</span>')
        .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<span class="cm-md-link">$1</span>');

const splitRow = (line: string) => {
    let row = line.trim();
    if (row.startsWith('|')) row = row.slice(1);
    if (row.endsWith('|') && !row.endsWith('\\|')) row = row.slice(0, -1);
    return row.split(/(?<!\\)\|/).map(cell => cell.trim().replace(/\\\|/g, '|'));
};

class TableWidget extends WidgetType {
    readonly source: string;
    constructor(source: string) {
        super();
        this.source = source;
    }
    eq(other: TableWidget) { return other.source === this.source; }
    toDOM() {
        const wrap = document.createElement('div');
        wrap.className = 'cm-md-table-wrap';
        const lines = this.source.split('\n');
        const align = lines[1] ? splitRow(lines[1]).map(cell =>
            cell.startsWith(':') && cell.endsWith(':') ? 'center' : cell.endsWith(':') ? 'right' : 'left'
        ) : [];
        const head = splitRow(lines[0]);
        const body = lines.slice(2).filter(l => l.trim()).map(splitRow);
        const cell = (tag: string, text: string, i: number) =>
            `<${tag} style="text-align:${align[i] ?? 'left'}">${renderInline(text)}</${tag}>`;
        wrap.innerHTML =
            `<table class="cm-md-table"><thead><tr>${head.map((c, i) => cell('th', c, i)).join('')}</tr></thead>` +
            `<tbody>${body.map(r => `<tr>${head.map((_, i) => cell('td', r[i] ?? '', i)).join('')}</tr>`).join('')}</tbody></table>`;
        return wrap;
    }
}

/* ------------------------------------------------------------------ */
/* Decorations                                                         */
/* ------------------------------------------------------------------ */

const hide = Decoration.replace({});
const bullet = Decoration.replace({ widget: new BulletWidget() });
const hr = Decoration.replace({ widget: new HrWidget() });

const HEADING = /^ATXHeading(\d)$/;
const SETEXT = /^SetextHeading(\d)$/;
const CALLOUT = /^(\s*>\s*)\[!(\w+)\]([+-]?)(\s*)(.*)$/;

function buildDecorations(state: EditorState): DecorationSet {
    const live = state.facet(livePreviewEnabled);
    const resolves = state.facet(wikiResolver);
    const focused = state.field(focusedField);
    const doc = state.doc;
    const ranges = state.selection.ranges;
    const decos: Range<Decoration>[] = [];

    /** Is the cursor/selection touching [from, to]? Nothing is revealed while unfocused. */
    const touches = (from: number, to: number) =>
        live && focused && ranges.some(r => r.from <= to && r.to >= from);
    const lineTouches = (from: number, to: number) =>
        touches(doc.lineAt(from).from, doc.lineAt(to).to);
    const hideRange = (from: number, to: number) => {
        if (live && to > from) decos.push(hide.range(from, to));
    };
    const lineClass = (pos: number, cls: string) =>
        decos.push(Decoration.line({ class: cls }).range(doc.lineAt(pos).from));
    const eachLine = (from: number, to: number, fn: (lineFrom: number, index: number, last: boolean) => void) => {
        const first = doc.lineAt(from).number;
        const last = doc.lineAt(to).number;
        for (let n = first; n <= last; n++) fn(doc.line(n).from, n - first, n === last);
    };
    const text = (node: { from: number; to: number }) => doc.sliceString(node.from, node.to);

    syntaxTree(state).iterate({
        enter: (ref) => {
            const { name, from, to } = ref;
            const node: SyntaxNode = ref.node;

            const match = HEADING.exec(name) || SETEXT.exec(name);
            if (match) {
                if (live) lineClass(from, `cm-md-h cm-md-h${match[1]}`);
                return;
            }

            switch (name) {
                case 'HeaderMark': {
                    if (!node.parent || !HEADING.test(node.parent.name) || lineTouches(from, to)) return;
                    const line = doc.lineAt(from);
                    if (from === line.from || /^\s*$/.test(doc.sliceString(line.from, from))) {
                        // Opening "## " (with its space)
                        hideRange(from, Math.min(to + (doc.sliceString(to, to + 1) === ' ' ? 1 : 0), line.to));
                    } else {
                        hideRange(from, to); // closing ###
                    }
                    return;
                }

                case 'EmphasisMark':
                case 'StrikethroughMark':
                case 'HighlightMark': {
                    const parent = node.parent;
                    if (parent && !touches(parent.from, parent.to)) hideRange(from, to);
                    return;
                }

                case 'Highlight':
                    decos.push(Decoration.mark({ class: 'cm-md-highlight' }).range(from, to));
                    return;

                case 'InlineCode': {
                    decos.push(Decoration.mark({ class: 'cm-md-inline-code' }).range(from, to));
                    if (!touches(from, to)) {
                        for (const mark of node.getChildren('CodeMark')) hideRange(mark.from, mark.to);
                    }
                    return false;
                }

                case 'Tag':
                    decos.push(Decoration.mark({ class: 'cm-md-tag' }).range(from, to));
                    return;

                case 'Escape':
                    if (!touches(from, to)) hideRange(from, from + 1);
                    return;

                case 'WikiLink': {
                    const inner = doc.sliceString(from + 2, to - 2);
                    const { target, rawTarget, alias } = parseWikiTarget(inner);
                    const cls = `cm-md-wikilink${resolves(target) ? '' : ' cm-md-unresolved'}`;
                    if (!live || touches(from, to)) {
                        decos.push(Decoration.mark({ class: `${cls} cm-md-wikilink-source` }).range(from, to));
                        return false;
                    }
                    const textFrom = alias !== undefined ? from + 2 + rawTarget.length + 1 : from + 2;
                    hideRange(from, textFrom);
                    hideRange(to - 2, to);
                    if (to - 2 > textFrom) {
                        decos.push(Decoration.mark({
                            class: cls,
                            attributes: { 'data-wikilink': target }
                        }).range(textFrom, to - 2));
                    }
                    return false;
                }

                case 'Link': {
                    const marks = node.getChildren('LinkMark');
                    const url = node.getChild('URL');
                    // "[text]" with no URL/reference is plain text (e.g. "[!note]" callouts)
                    if (marks.length < 2 || text(marks[0]) !== '[') return;
                    if (!url && !node.getChild('LinkLabel')) return;
                    const textFrom = marks[0].to;
                    const textTo = marks[1].from;
                    if (!live || touches(from, to)) return;
                    hideRange(from, textFrom);
                    hideRange(textTo, to);
                    if (textTo > textFrom) {
                        decos.push(Decoration.mark({
                            class: 'cm-md-link',
                            attributes: url ? { 'data-url': text(url), title: text(url) } : {}
                        }).range(textFrom, textTo));
                    }
                    return;
                }

                case 'Image': {
                    const url = node.getChild('URL');
                    const marks = node.getChildren('LinkMark');
                    if (!live || !url || touches(from, to)) return;
                    const alt = marks.length >= 2 ? doc.sliceString(marks[0].to, marks[1].from) : '';
                    decos.push(Decoration.replace({ widget: new ImageWidget(text(url), alt) }).range(from, to));
                    return false;
                }

                case 'Autolink': {
                    const url = node.getChild('URL');
                    if (!url) return;
                    if (!touches(from, to)) {
                        hideRange(from, url.from);
                        hideRange(url.to, to);
                    }
                    decos.push(Decoration.mark({ class: 'cm-md-link', attributes: { 'data-url': text(url) } }).range(url.from, url.to));
                    return false;
                }

                case 'URL': {
                    // Bare GFM autolinks (www.x.com / https://...) live directly inside text
                    const parent = node.parent?.name;
                    if (parent === 'Link' || parent === 'Image' || parent === 'Autolink' || parent === 'LinkReference') return;
                    const raw = text(node);
                    const href = /^[a-z][\w+.-]*:/i.test(raw) ? raw : raw.includes('@') ? `mailto:${raw}` : `https://${raw}`;
                    decos.push(Decoration.mark({ class: 'cm-md-link', attributes: { 'data-url': href } }).range(from, to));
                    return;
                }

                case 'ListMark': {
                    const item = node.parent;
                    const task = node.nextSibling?.name === 'Task' ? node.nextSibling : null;
                    if (task) {
                        const marker = task.getChild('TaskMarker');
                        if (marker && !touches(from, marker.to)) hideRange(from, marker.from);
                        return;
                    }
                    if (!live || item?.parent?.name !== 'BulletList' || touches(from, to + 1)) return;
                    decos.push(bullet.range(from, to));
                    return;
                }

                case 'TaskMarker': {
                    const checked = /x/i.test(text(node));
                    if (checked && live) lineClass(from, 'cm-md-task-done');
                    if (live && !touches(from, to)) {
                        decos.push(Decoration.replace({ widget: new CheckboxWidget(checked) }).range(from, to));
                    }
                    return;
                }

                case 'Blockquote': {
                    if (node.parent?.name === 'Blockquote') return;
                    const firstLine = doc.lineAt(from);
                    const callout = CALLOUT.exec(firstLine.text);
                    const base = callout ? `cm-md-quote cm-md-callout cm-md-callout-${callout[2].toLowerCase()}` : 'cm-md-quote';
                    eachLine(from, to, (lineFrom, i, last) => {
                        let cls = base;
                        if (i === 0) cls += ' cm-md-quote-first';
                        if (last) cls += ' cm-md-quote-last';
                        if (callout && i === 0) cls += ' cm-md-callout-title';
                        if (live) lineClass(lineFrom, cls);
                    });
                    if (callout && live && !lineTouches(firstLine.from, firstLine.from)) {
                        const markerFrom = firstLine.from + callout[1].length;
                        const markerTo = markerFrom + 3 + callout[2].length + callout[3].length + callout[4].length;
                        decos.push(Decoration.replace({
                            widget: new CalloutTitleWidget(callout[2].toLowerCase(), !callout[5].trim())
                        }).range(markerFrom, markerTo));
                    }
                    return;
                }

                case 'QuoteMark': {
                    if (lineTouches(from, to)) return;
                    const next = doc.sliceString(to, to + 1);
                    hideRange(from, to + (next === ' ' ? 1 : 0));
                    return;
                }

                case 'HorizontalRule':
                    if (live && !lineTouches(from, to)) decos.push(hr.range(from, to));
                    return;

                case 'FencedCode': {
                    const active = lineTouches(from, to);
                    const lastLine = doc.lineAt(to);
                    const hasClosing = lastLine.number > doc.lineAt(from).number && /^\s*(```|~~~)/.test(lastLine.text);
                    eachLine(from, to, (lineFrom, i, last) => {
                        let cls = 'cm-md-codeblock';
                        if (i === 0) cls += ' cm-md-codeblock-begin';
                        if (last) cls += ' cm-md-codeblock-end';
                        if (live) lineClass(lineFrom, cls);
                    });
                    if (live && !active) {
                        const first = doc.lineAt(from);
                        const info = node.getChild('CodeInfo');
                        if (first.to > first.from) {
                            decos.push(Decoration.replace({
                                widget: new CodeLangWidget(info ? text(info) : '')
                            }).range(first.from, first.to));
                        }
                        if (hasClosing) hideRange(lastLine.from, lastLine.to);
                    }
                    return false;
                }

                case 'Table': {
                    if (!live) return false;
                    const start = doc.lineAt(from).from;
                    const end = doc.lineAt(to).to;
                    if (touches(start, end)) return false;
                    decos.push(Decoration.replace({
                        widget: new TableWidget(doc.sliceString(start, end)),
                        block: true
                    }).range(start, end));
                    return false;
                }
            }
        }
    });

    return Decoration.set(decos, true);
}

const previewField = StateField.define<DecorationSet>({
    create: buildDecorations,
    update(decos, tr) {
        if (
            tr.docChanged ||
            tr.selection ||
            tr.reconfigured ||
            syntaxTree(tr.state) !== syntaxTree(tr.startState) ||
            tr.effects.some(e => e.is(setFocused))
        ) {
            return buildDecorations(tr.state);
        }
        return decos;
    },
    provide: field => EditorView.decorations.from(field)
});

export const livePreview = (): Extension => [
    focusedField,
    EditorView.focusChangeEffect.of((_state, focusing) => setFocused.of(focusing)),
    previewField
];
