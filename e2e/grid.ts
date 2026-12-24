import type { Page } from '@playwright/test';

/** Steps of the spacing scale; 1 and 2 px are lines, 20 px indents lists of text. See design/README.md. */
export const SCALE = [0, 1, 2, 4, 8, 12, 16, 20, 24, 32, 48];

export interface Box { left: number; top: number; right: number; bottom: number }
export interface Flaw { rule: string; what: string; boxes: Box[] }
export interface Survey { flaws: Flaw[]; left: number; right: number; top: number }

/**
 * Looks at the open screen and tells where it leaves the grid. Everything is measured in the page itself.
 * Rules: spacing from the scale, equal gaps in a column, edges that nearly meet, common lines of neighbouring columns,
 * one height for controls in a line.
 */
export function survey(page: Page): Promise<Survey> {
  return page.evaluate((scale) => {
    const main = document.querySelector('main')!;
    const flaws: Flaw[] = [];
    const round = (n: number) => Math.round(n * 10) / 10;
    const same = (a: number, b: number) => Math.abs(a - b) <= 0.75;
    const onScale = (n: number) => scale.some((step) => same(step, n));
    const box = (el: Element): Box => {
      const { left, top, right, bottom } = el.getBoundingClientRect();
      return { left, top, right, bottom };
    };
    const nameOf = (el: Element) => {
      const text = (el.getAttribute('aria-label') ?? el.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 28);
      return `${el.tagName.toLowerCase()}${[...el.classList].map((name) => `.${name}`).join('')}${text ? ` «${text}»` : ''}`;
    };
    const flaw = (rule: string, what: string, ...boxes: Box[]) => {
      if (!flaws.some((item) => item.rule === rule && item.what === what)) flaws.push({ rule, what, boxes });
    };
    // What is drawn on a board, windows above the page and running text have rules of their own.
    const OWN = '.board, .mini, .popover-window, .toast, .transcript, .moves, .prose, .chart, .bar, svg *';
    const seen = (el: Element) => {
      const { width, height } = el.getBoundingClientRect();
      return width > 0 && height > 0 && getComputedStyle(el).visibility !== 'hidden' && !el.closest(OWN)?.contains(el.parentElement);
    };
    const elements = [...main.querySelectorAll('*')].filter(seen);
    const inFlow = (el: Element) => !['absolute', 'fixed'].includes(getComputedStyle(el).position);

    // 1. Spacing comes from the scale. A large margin is free space, not a number somebody wrote.
    //    The field leaves room for its icon, and the buttons under a board for the bar next to it.
    for (const el of elements) {
      const style = getComputedStyle(el);
      if (style.display.startsWith('inline') && !/flex|grid/.test(style.display)) continue;
      for (const key of ['paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'rowGap', 'columnGap', 'marginTop', 'marginBottom'] as const) {
        const value = Math.abs(parseFloat(style[key]) || 0);
        if (value <= 48 && !onScale(value) && !(key === 'paddingLeft' && el.matches('.search input, .toolbar'))) flaw('шкала', `${nameOf(el)}: ${key} ${round(value)}`, box(el));
      }
    }

    // 2. Blocks of one column stand at equal gaps.
    for (const el of [main, ...elements]) {
      const items = [...el.children].filter((child) => seen(child) && inFlow(child)).map((child) => ({ child, at: box(child) }));
      if (items.length < 3 || items.some(({ at }, i) => i > 0 && at.top < items[i - 1].at.bottom - 0.75)) continue;
      // A line of 36 px is moved up by 8 px where the icon or text in it has to keep the gap.
      const lift = (child: Element, side: 'marginTop' | 'marginBottom') => (parseFloat(getComputedStyle(child)[side]) === -8 ? 8 : 0);
      const gaps = items.slice(1).map(({ child, at }, i) => round(at.top - items[i].at.bottom + lift(child, 'marginTop') + lift(items[i].child, 'marginBottom')));
      // The last block may be pushed to the bottom.
      if (gaps.at(-1)! > 48) gaps.pop();
      const usual = gaps.toSorted((a, b) => a - b)[Math.floor(gaps.length / 2)];
      gaps.forEach((gap, i) => {
        if (!same(gap, usual)) flaw('промежутки', `${nameOf(el)}: ${gap} вместо ${usual} перед ${nameOf(items[i + 1].child)}`, { ...items[i].at, top: items[i].at.bottom, bottom: items[i + 1].at.top });
      });
    }

    // Marks are what the eye lines up: painted boxes, icons, fields and lines of text. The inside of a painted box is not looked into.
    interface Mark extends Box { el: Element; painted: boolean }
    const isPainted = (el: Element) => {
      const style = getComputedStyle(el);
      return el.matches('img, svg, input, select, textarea, .mini, .board, .bar, button.chip, .choice')
        || style.backgroundColor !== 'rgba(0, 0, 0, 0)' || (parseFloat(style.borderLeftWidth) > 0 && style.borderLeftColor !== 'rgba(0, 0, 0, 0)');
    };
    const collect = (root: Element, marks: Mark[] = []) => {
      for (const node of root.childNodes) {
        if (node instanceof Text && node.data.trim()) {
          const range = document.createRange();
          range.selectNodeContents(node);
          for (const line of range.getClientRects()) if (line.width > 1) marks.push({ left: line.left, top: line.top, right: line.right, bottom: line.bottom, el: root, painted: false });
        } else if (node instanceof Element && (seen(node) || getComputedStyle(node).display === 'contents')) {
          if (isPainted(node)) marks.push({ ...box(node), el: node, painted: true });
          else collect(node, marks);
        }
      }
      return marks;
    };
    // Text cut by an ellipsis ends where its box does.
    const clip = (mark: Mark): Mark => {
      const cut = mark.painted ? null : mark.el.closest('.text, .crop, th');
      return cut ? { ...mark, right: Math.min(mark.right, cut.getBoundingClientRect().right) } : mark;
    };

    // 3. Edges that nearly meet. Only what begins or ends a line of its column is compared.
    //    On a phone the board has the whole width less what makes its squares uneven, so that screen has only its panel compared.
    const full = main.matches('.board-screen') && main.getBoundingClientRect().width === innerWidth;
    const centred = (el: Element) => {
      const { flexDirection, alignItems, display } = getComputedStyle(el.parentElement!);
      return display.includes('flex') && flexDirection === 'column' && alignItems === 'center';
    };
    const regions = [...(full ? [] : [main]), ...main.querySelectorAll('.panel-body')];
    for (const region of regions) {
      const marks = collect(region).map(clip);
      const level = (a: Mark, b: Mark) => a.top < b.bottom - 2 && b.top < a.bottom - 2;
      const near = 40;
      // In a row only the first text begins a column: what follows it is set to the right.
      const later = (a: Mark) => !a.painted && !!a.el.closest('.row') && marks.some((b) => b.right <= a.left && !b.painted && b.el.closest('.row') === a.el.closest('.row'));
      const starts = marks.filter((a) => !later(a) && !marks.some((b) => b !== a && level(a, b) && b.right <= a.left + 1 && b.right > a.left - near));
      const ends = marks.filter((a) => !marks.some((b) => b !== a && level(a, b) && b.left >= a.right - 1 && b.left < a.right + near));
      for (const [rule, list, side] of [['левый край', starts, 'left'], ['правый край', ends, 'right']] as const) {
        // Text on the left ends anywhere, so on the right only boxes and what is set to the right count.
        const fixed = side === 'left' ? list.filter((mark) => mark.painted || !['center', 'right', 'end'].includes(getComputedStyle(mark.el).textAlign)).filter((mark) => !centred(mark.el))
          : list.filter((mark) => (mark.painted && !mark.el.matches('svg, .chip')) || (!mark.painted && ['right', 'end'].includes(getComputedStyle(mark.el).textAlign)));
        const lines: { at: number; marks: Mark[] }[] = [];
        for (const mark of fixed) {
          const line = lines.find((item) => same(item.at, mark[side]));
          if (line) line.marks.push(mark);
          else lines.push({ at: mark[side], marks: [mark] });
        }
        for (const line of lines) {
          const other = lines.find((item) => item !== line && item.marks.length >= line.marks.length && Math.abs(item.at - line.at) < 8 && (item.marks.length > line.marks.length || item.at < line.at));
          if (other) flaw(rule, `${nameOf(line.marks[0].el)} стоит на ${round(line.at)}, а ${nameOf(other.marks[0].el)} на ${round(other.at)}`, line.marks[0], other.marks[0]);
        }
      }
    }

    // 4. Neighbouring columns begin together, and the second blocks of a module share a line too.
    for (const el of [main, ...elements]) {
      if (!/grid|flex/.test(getComputedStyle(el).display)) continue;
      const columns = [...el.children].filter((child) => seen(child) && inFlow(child) && child.getBoundingClientRect().height > 100);
      if (columns.length !== 2 || el.children.length !== 2) continue;
      const [a, b] = columns.map((column) => {
        if (isPainted(column)) return [[{ ...box(column), el: column, painted: true } as Mark]];
        const bands: Mark[][] = [];
        for (const mark of collect(column).toSorted((x, y) => x.top - y.top)) {
          const band = bands.at(-1);
          if (band && mark.top < Math.max(...band.map((item) => item.bottom)) - 1) band.push(mark);
          else bands.push([mark]);
        }
        return bands;
      });
      if (box(columns[0]).right > box(columns[1]).left + 1) continue;
      // Of a trimmed title the box is the letters; the text line is taller.
      const lines = (mark: Mark) => {
        const own = mark.painted ? mark : box(mark.el);
        const list = mark.el.closest('.rows');
        const row = mark.el.closest('.row');
        return [[own.top, ...(list && row === list.firstElementChild ? [box(list).top] : [])], [(own.top + own.bottom) / 2], [own.bottom]];
      };
      for (const i of [0, 1]) {
        if (!a[i] || !b[i] || (i === 1 && !(el.matches('.module') && a[0].some((mark) => mark.el.matches('.choice, input'))))) continue;
        const shared = a[i].some((x) => b[i].some((y) => lines(x).some((kind, k) => kind.some((n) => lines(y)[k].some((m) => same(n, m))))));
        if (!shared) flaw('общая строка', `${nameOf(a[i][0].el)} и ${nameOf(b[i][0].el)} не на одной линии`, a[i][0], b[i][0]);
      }
      // The switch or the search on top of a side column has equal room above and below.
      const [first, second] = a;
      const above = el.previousElementSibling;
      if (above && second && first.some((mark) => mark.el.matches('.choice, input'))) {
        const [over, under] = [box(columns[0]).top - box(above).bottom, Math.min(...second.map((mark) => mark.top)) - Math.max(...first.map((mark) => mark.bottom))].map(round);
        if (!same(over, under)) flaw('промежутки', `Над ${nameOf(first[0].el)} ${over}, а под ним ${under}`, first[0], second[0]);
      }
    }

    // 5. Controls standing side by side have one height.
    for (const el of elements) {
      const controls = [...el.children].filter((child) => seen(child) && child.matches('button, .button, input:not([type=checkbox]), select, .choice, .search') && !child.matches('.move, .move-link'));
      const level = controls.filter((item) => same((box(item).top + box(item).bottom) / 2, (box(controls[0]).top + box(controls[0]).bottom) / 2));
      const odd = level.find((item) => !same(item.getBoundingClientRect().height, level[0].getBoundingClientRect().height));
      if (odd) flaw('высота', `${nameOf(odd)} ниже или выше соседей`, box(odd), box(level[0]));
    }

    const all: Box[] = [...collect(main), ...[...main.querySelectorAll('.row')].filter(seen).map(box)];
    return { flaws, left: round(Math.min(...all.map((mark) => mark.left))), right: round(Math.max(...all.map((mark) => mark.right))), top: round(Math.min(...all.map((mark) => mark.top))) };
  }, SCALE);
}

/** Draws the flaws over the screen: a frame round each place and the vertical lines of the page. */
export async function draw(page: Page, { flaws }: Survey, edges: { left: number; right: number }) {
  await page.evaluate(({ flaws, edges }) => {
    const add = (css: string, text = '') => {
      const mark = document.createElement('i');
      mark.className = 'grid-mark';
      mark.style.cssText = `position:fixed;z-index:999;pointer-events:none;font:11px/14px sans-serif;color:#fff;${css}`;
      mark.textContent = text;
      document.body.append(mark);
    };
    for (const at of [edges.left, edges.right]) add(`left:${at}px;top:0;bottom:0;border-left:1px dashed #0af`);
    flaws.forEach(({ boxes }, i) => {
      for (const { left, top, right, bottom } of boxes) add(`left:${left}px;top:${top}px;width:${right - left}px;height:${Math.max(bottom - top, 1)}px;outline:1px solid #f0f`, String(i + 1));
    });
  }, { flaws, edges });
}
