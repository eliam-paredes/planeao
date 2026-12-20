import type { MarkdownConfig, InlineContext } from '@lezer/markdown';

/**
 * Obsidian-flavoured inline syntax on top of GFM:
 *  - [[Note]] / [[Note|alias]]  wikilinks between notes
 *  - ==text==                   highlights
 *  - #tag                       tags
 */

const EQUALS = 61;   // =
const BRACKET = 91;  // [
const HASH = 35;     // #

const HighlightDelim = { resolve: 'Highlight', mark: 'HighlightMark' };

const isSpace = (ch: string) => ch === '' || /\s/.test(ch);

export const Highlight: MarkdownConfig = {
    defineNodes: ['Highlight', 'HighlightMark'],
    parseInline: [{
        name: 'Highlight',
        parse(cx: InlineContext, next: number, pos: number) {
            if (next !== EQUALS || cx.char(pos + 1) !== EQUALS || cx.char(pos + 2) === EQUALS) return -1;
            const before = cx.slice(pos - 1, pos);
            const after = cx.slice(pos + 2, pos + 3);
            return cx.addDelimiter(HighlightDelim, pos, pos + 2, !isSpace(after), !isSpace(before));
        },
        after: 'Emphasis'
    }]
};

export const WikiLink: MarkdownConfig = {
    defineNodes: ['WikiLink', 'WikiLinkMark'],
    parseInline: [{
        name: 'WikiLink',
        parse(cx: InlineContext, next: number, pos: number) {
            if (next !== BRACKET || cx.char(pos + 1) !== BRACKET) return -1;
            const match = /^\[\[([^[\]\n]+)\]\]/.exec(cx.slice(pos, cx.end));
            if (!match) return -1;
            const end = pos + match[0].length;
            return cx.addElement(cx.elt('WikiLink', pos, end, [
                cx.elt('WikiLinkMark', pos, pos + 2),
                cx.elt('WikiLinkMark', end - 2, end)
            ]));
        },
        before: 'Link'
    }]
};

export const Tag: MarkdownConfig = {
    defineNodes: ['Tag'],
    parseInline: [{
        name: 'Tag',
        parse(cx: InlineContext, next: number, pos: number) {
            if (next !== HASH) return -1;
            if (!isSpace(cx.slice(pos - 1, pos))) return -1;
            const match = /^#([\p{L}\p{N}_/-]+)/u.exec(cx.slice(pos, cx.end));
            // Obsidian needs at least one non-digit (so "#123" is not a tag)
            if (!match || /^\d+$/.test(match[1])) return -1;
            return cx.addElement(cx.elt('Tag', pos, pos + match[0].length));
        }
    }]
};

export const obsidianSyntax = [Highlight, WikiLink, Tag];

/** Splits the inside of a wikilink: "Note#Heading|alias" → { target: "Note", alias: "alias" } */
export const parseWikiTarget = (inner: string) => {
    const pipe = inner.indexOf('|');
    const rawTarget = pipe >= 0 ? inner.slice(0, pipe) : inner;
    const alias = pipe >= 0 ? inner.slice(pipe + 1) : undefined;
    const target = rawTarget.split('#')[0].trim();
    return { target, rawTarget, alias };
};
