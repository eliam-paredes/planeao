import { Annotation, type ChangeSpec } from '@codemirror/state';
import { EditorView, WidgetType } from '@codemirror/view';
import { redo, undo } from '@codemirror/commands';

/** Marks transactions that come from typing inside a rendered table cell */
export const tableEdit = Annotation.define<boolean>();

/* ------------------------------------------------------------------ */
/* Markdown rows                                                       */
/* ------------------------------------------------------------------ */

interface Cell { from: number; to: number; text: string }
interface Row {
    /** Offset of the line inside the table source */
    from: number;
    to: number;
    /** Blockquote markers before the row ("> ") */
    prefix: string;
    cells: Cell[];
    /** Has both outer pipes, so a single cell can be replaced safely */
    closed: boolean;
}

const parseRow = (line: string, lineFrom: number, prefixLength: number): Row => {
    const row = line.slice(prefixLength).trim();
    const lead = prefixLength + line.slice(prefixLength).search(/\S|$/);
    const opens = row.startsWith('|');
    const closes = row.length > 1 && row.endsWith('|') && !row.endsWith('\\|');
    const inner = row.slice(opens ? 1 : 0, closes ? -1 : undefined);
    let from = lineFrom + lead + (opens ? 1 : 0);
    const cells = inner.split(/(?<!\\)\|/).map(raw => {
        const cell = { from, to: from + raw.length, text: raw.trim().replace(/\\\|/g, '|') };
        from = cell.to + 1;
        return cell;
    });
    return { from: lineFrom, to: lineFrom + line.length, prefix: line.slice(0, prefixLength), cells, closed: opens && closes };
};

/** Rows of the table: [0] is the header, the rest is the body (the |---| line is skipped) */
const parseTable = (source: string, headOffset: number) => {
    const lines = source.split('\n');
    const rows: Row[] = [];
    let align: string[] = [];
    let from = 0;
    lines.forEach((line, i) => {
        const row = parseRow(line, from, i === 0 ? headOffset : /^(?:\s*>)*/.exec(line)![0].length);
        from += line.length + 1;
        if (i === 1) {
            align = row.cells.map(({ text }) =>
                text.startsWith(':') && text.endsWith(':') ? 'center' : text.endsWith(':') ? 'right' : 'left');
        } else if (i === 0 || line.trim()) {
            rows.push(row);
        }
    });
    return { rows, align, cols: rows[0].cells.length };
};

const toMarkdown = (text: string) => {
    const escaped = text.trim().replace(/\|/g, '\\|');
    return escaped ? ` ${escaped} ` : '  ';
};

/* ------------------------------------------------------------------ */
/* Cell DOM                                                            */
/* ------------------------------------------------------------------ */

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

const readCell = (cell: HTMLElement) => (cell.textContent ?? '').replace(/[\s\u00a0]+/g, ' ');

const cellAt = (wrap: HTMLElement, row: number, col: number) =>
    wrap.querySelectorAll('tr')[row]?.children[col] as HTMLElement | undefined;

const cellOf = (target: EventTarget | null) =>
    target instanceof Element ? target.closest<HTMLTableCellElement>('th, td') : null;

const rowIndex = (cell: HTMLTableCellElement) => (cell.parentElement as HTMLTableRowElement).rowIndex;

const placeCaret = (cell: HTMLElement, atStart: boolean) => {
    const range = document.createRange();
    range.selectNodeContents(cell);
    range.collapse(atStart);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
};

/** Caret position inside the cell, to decide when the arrows leave it */
const caretInfo = (cell: HTMLElement) => {
    const selection = window.getSelection();
    if (!selection?.rangeCount || !selection.isCollapsed) return null;
    const caret = selection.getRangeAt(0);
    const all = document.createRange();
    all.selectNodeContents(cell);
    const before = all.cloneRange();
    before.setEnd(caret.startContainer, caret.startOffset);
    const offset = before.toString().length;
    const rect = caret.getClientRects()[0];
    const bounds = all.getBoundingClientRect();
    return {
        atStart: offset === 0,
        atEnd: offset === all.toString().length,
        firstLine: !rect || rect.top - bounds.top < rect.height / 2,
        lastLine: !rect || bounds.bottom - rect.bottom < rect.height / 2
    };
};

/* ------------------------------------------------------------------ */
/* Widget                                                              */
/* ------------------------------------------------------------------ */

/** Widget currently shown by each DOM table (the DOM is reused between edits) */
const shown = new WeakMap<HTMLElement, TableWidget>();

/** A table that stays rendered while its cells are edited in place */
export class TableWidget extends WidgetType {
    readonly source: string;
    /** Where the header row starts in its line (after "> " or "- ") */
    readonly headOffset: number;
    constructor(source: string, headOffset: number) {
        super();
        this.source = source;
        this.headOffset = headOffset;
    }

    eq(other: TableWidget) { return other.source === this.source && other.headOffset === this.headOffset; }

    /** Cell events are handled here, never by CodeMirror */
    ignoreEvent() { return true; }

    parse() { return parseTable(this.source, this.headOffset); }

    toDOM(view: EditorView) {
        const wrap = document.createElement('div');
        wrap.className = 'cm-md-table-wrap';
        wrap.contentEditable = 'false';
        this.render(wrap);
        listen(wrap, view);
        return wrap;
    }

    updateDOM(wrap: HTMLElement) {
        const previous = shown.get(wrap);
        if (!previous) return false;
        const before = previous.parse();
        const after = this.parse();
        const active = wrap.contains(document.activeElement) ? cellOf(document.activeElement) : null;

        if (before.rows.length !== after.rows.length || before.cols !== after.cols || before.align.join() !== after.align.join()) {
            const position = active && [rowIndex(active), active.cellIndex];
            this.render(wrap);
            if (position) {
                focusCell(wrap, Math.min(position[0], after.rows.length - 1), Math.min(position[1], after.cols - 1));
            }
            return true;
        }

        shown.set(wrap, this);
        after.rows.forEach((row, r) => {
            for (let c = 0; c < after.cols; c++) {
                const text = row.cells[c]?.text ?? '';
                const cell = cellAt(wrap, r, c)!;
                if (cell === active) {
                    // Leave the caret alone unless the text changed from outside (undo)
                    if (readCell(cell).trim() !== text) {
                        cell.textContent = text;
                        placeCaret(cell, false);
                    }
                } else if ((before.rows[r].cells[c]?.text ?? '') !== text) {
                    cell.innerHTML = renderInline(text);
                }
            }
        });
        return true;
    }

    private render(wrap: HTMLElement) {
        const { rows, align, cols } = this.parse();
        const html = (row: Row, tag: string) => {
            let cells = '';
            for (let c = 0; c < cols; c++) {
                cells += `<${tag} contenteditable="true" style="text-align:${align[c] ?? 'left'}">` +
                    `${renderInline(row.cells[c]?.text ?? '')}</${tag}>`;
            }
            return `<tr>${cells}</tr>`;
        };
        wrap.innerHTML =
            `<table class="cm-md-table"><thead>${html(rows[0], 'th')}</thead>` +
            `<tbody>${rows.slice(1).map(row => html(row, 'td')).join('')}</tbody></table>`;
        shown.set(wrap, this);
    }
}

/** While editing, a cell shows its Markdown (**bold**) instead of the rendered text */
const showSource = (wrap: HTMLElement, cell: HTMLTableCellElement) => {
    const text = shown.get(wrap)!.parse().rows[rowIndex(cell)]?.cells[cell.cellIndex]?.text ?? '';
    if (readCell(cell).trim() !== text) cell.textContent = text;
};

const focusCell = (wrap: HTMLElement, row: number, col: number, atStart = false) => {
    const cell = cellAt(wrap, row, col);
    if (!cell) return;
    cell.focus();
    placeCaret(cell, atStart);
    cell.scrollIntoView({ block: 'nearest', inline: 'nearest' });
};

/** Focuses the first/last cell of the table that starts at `pos` */
export const enterTable = (view: EditorView, pos: number, edge: 'first' | 'last' | 'lastRow') => {
    for (const wrap of view.contentDOM.querySelectorAll<HTMLElement>('.cm-md-table-wrap')) {
        if (view.posAtDOM(wrap) !== pos) continue;
        const { rows, cols } = shown.get(wrap)!.parse();
        focusCell(wrap, edge === 'first' ? 0 : rows.length - 1, edge === 'last' ? cols - 1 : 0, edge === 'first');
        return true;
    }
    return false;
};

function listen(wrap: HTMLElement, view: EditorView) {
    const table = () => {
        const widget = shown.get(wrap)!;
        return { ...widget.parse(), start: view.posAtDOM(wrap), length: widget.source.length };
    };
    const change = (changes: ChangeSpec, userEvent: string) =>
        view.dispatch({ changes, userEvent, annotations: tableEdit.of(true) });

    const commit = (cell: HTMLTableCellElement) => {
        const { rows, cols, start } = table();
        const row = rows[rowIndex(cell)];
        const col = cell.cellIndex;
        const text = readCell(cell).trim();
        const old = row.cells[col];
        if ((old?.text ?? '') === text) return;
        if (old && row.closed) {
            change({ from: start + old.from, to: start + old.to, insert: toMarkdown(text) }, 'input.type');
            return;
        }
        // Rows without outer pipes or with missing cells are rewritten whole
        const texts = Array.from({ length: Math.max(cols, row.cells.length) }, (_, i) =>
            toMarkdown(i === col ? text : row.cells[i]?.text ?? ''));
        const gap = row.prefix && !/\s$/.test(row.prefix) ? ' ' : '';
        change({
            from: start + row.from + row.prefix.length,
            to: start + row.to,
            insert: `${gap}|${texts.join('|')}|`
        }, 'input.type');
    };

    const addRow = () => {
        const { rows, cols, start, length } = table();
        const quote = rows.length > 1 ? rows[rows.length - 1].prefix : /^(?:\s*>)*/.exec(rows[0].prefix)![0];
        change({ from: start + length, insert: `\n${quote}${quote ? ' ' : ''}|${'  |'.repeat(cols)}` }, 'input');
    };

    const leave = (below: boolean) => {
        const { start, length } = table();
        const end = start + length;
        if (below) {
            const atDocEnd = end === view.state.doc.length;
            view.dispatch({
                changes: atDocEnd ? { from: end, insert: '\n' } : undefined,
                selection: { anchor: end + 1 },
                annotations: tableEdit.of(true),
                scrollIntoView: true
            });
        } else {
            view.dispatch({
                changes: start === 0 ? { from: 0, insert: '\n' } : undefined,
                selection: { anchor: Math.max(0, start - 1) },
                annotations: tableEdit.of(true),
                scrollIntoView: true
            });
        }
        view.focus();
    };

    wrap.addEventListener('mousedown', e => {
        const cell = cellOf(e.target);
        if (cell) {
            // Focusing swaps formatted text for its Markdown, which would lose the browser's caret:
            // place it by hand once the text is in
            if (e.button === 0 && cell !== document.activeElement && cell.firstElementChild) {
                e.preventDefault();
                cell.focus();
                placeCaret(cell, false);
                const caret = document.caretRangeFromPoint?.(e.clientX, e.clientY);
                if (caret && cell.contains(caret.startContainer)) {
                    window.getSelection()?.collapse(caret.startContainer, caret.startOffset);
                }
            }
            return;
        }
        if (e.button !== 0) return;
        e.preventDefault();
        const rows = [...wrap.querySelectorAll('tr')];
        const hit = rows.findIndex(row => e.clientY <= row.getBoundingClientRect().bottom);
        const row = hit < 0 ? rows.length - 1 : hit;
        focusCell(wrap, row, rows[row].children.length - 1);
    });

    wrap.addEventListener('focusin', e => {
        const cell = cellOf(e.target);
        if (cell) showSource(wrap, cell);
    });

    wrap.addEventListener('focusout', e => {
        const cell = cellOf(e.target);
        // Detached cells (the table was rebuilt) have nothing left to render
        if (!cell || !wrap.contains(cell)) return;
        const text = shown.get(wrap)!.parse().rows[rowIndex(cell)]?.cells[cell.cellIndex]?.text ?? '';
        cell.innerHTML = renderInline(text);
    });

    wrap.addEventListener('input', e => {
        const cell = cellOf(e.target);
        if (cell) commit(cell);
    });

    const insertPlain = (e: Event, data: DataTransfer | null) => {
        e.preventDefault();
        const text = data?.getData('text/plain').replace(/\s+/g, ' ');
        if (text) document.execCommand('insertText', false, text);
    };
    wrap.addEventListener('paste', e => insertPlain(e, e.clipboardData));
    wrap.addEventListener('drop', e => e.preventDefault());

    wrap.addEventListener('keydown', e => {
        const cell = cellOf(e.target);
        if (!cell || e.isComposing) return;
        const mod = e.ctrlKey || e.metaKey;
        const key = e.key.toLowerCase();

        if (mod && !e.altKey && (key === 'z' || key === 'y')) {
            e.preventDefault();
            (key === 'y' || e.shiftKey ? redo : undo)(view);
            return;
        }
        // No rich-text formatting: cells hold Markdown
        if (mod && !e.altKey && (key === 'b' || key === 'i' || key === 'u')) {
            e.preventDefault();
            return;
        }
        if (mod || e.altKey) return;

        const row = rowIndex(cell);
        const col = cell.cellIndex;
        const { rows, cols, start } = table();
        const lastRow = rows.length - 1;
        const go = (r: number, c: number, atStart = false) => {
            e.preventDefault();
            focusCell(wrap, r, c, atStart);
        };

        switch (e.key) {
            case 'Tab':
                e.preventDefault();
                if (e.shiftKey) {
                    if (col > 0) go(row, col - 1);
                    else if (row > 0) go(row - 1, cols - 1);
                    else leave(false);
                } else if (col < cols - 1) go(row, col + 1);
                else {
                    if (row === lastRow) addRow();
                    go(row + 1, 0);
                }
                return;
            case 'Enter':
                e.preventDefault();
                if (e.shiftKey) return;
                if (row === lastRow) addRow();
                go(row + 1, col);
                return;
            case 'Escape':
                e.preventDefault();
                leave(true);
                return;
            case 'Backspace':
                // Backspace on an empty row removes it
                if (row > 0 && !readCell(cell).trim() && rows[row].cells.every(c => !c.text)) {
                    e.preventDefault();
                    change({ from: start + rows[row].from - 1, to: start + rows[row].to }, 'delete');
                    focusCell(wrap, row - 1, col);
                }
                return;
        }

        if (e.shiftKey || !e.key.startsWith('Arrow')) return;
        const caret = caretInfo(cell);
        if (!caret) return;
        if (e.key === 'ArrowUp' && caret.firstLine) {
            e.preventDefault();
            if (row > 0) go(row - 1, col);
            else leave(false);
        } else if (e.key === 'ArrowDown' && caret.lastLine) {
            e.preventDefault();
            if (row < lastRow) go(row + 1, col);
            else leave(true);
        } else if (e.key === 'ArrowLeft' && caret.atStart) {
            e.preventDefault();
            if (col > 0) go(row, col - 1);
            else if (row > 0) go(row - 1, cols - 1);
            else leave(false);
        } else if (e.key === 'ArrowRight' && caret.atEnd) {
            e.preventDefault();
            if (col < cols - 1) go(row, col + 1, true);
            else if (row < lastRow) go(row + 1, 0, true);
            else leave(true);
        }
    });
}
