import type { Page } from '@playwright/test';
import type { Result } from 'axe-core';

/**
 * Draws the audit onto the page.
 *
 * An axe report is a list of CSS selectors and rule ids. That is precise and
 * completely unreadable to anyone who did not write it. Overlaying numbered,
 * severity-coloured outlines on the rendered page turns the same data into
 * something a designer, a product owner or a hiring manager can act on — the
 * finding and the thing it is about, in one image.
 */

export type Impact = 'critical' | 'serious' | 'moderate' | 'minor';

export interface AnnotatedFinding {
  index: number;
  id: string;
  impact: Impact;
  help: string;
  helpUrl: string;
  wcag: string[];
  selector: string;
  html: string;
  failureSummary: string;
}

/** Severity colours, chosen for contrast against the page rather than for mood. */
const IMPACT_COLOURS: Record<Impact, string> = {
  critical: '#b3261e',
  serious: '#c2410c',
  moderate: '#8a5a00',
  minor: '#4b5563',
};

/** Pulls the WCAG success criteria out of axe's tag list. */
export function wcagCriteria(tags: string[]): string[] {
  return tags
    .filter((tag) => /^wcag\d{3,}$/.test(tag))
    .map((tag) => {
      const digits = tag.replace('wcag', '');

      return digits.split('').join('.');
    });
}

/** Flattens axe's nested results into one numbered list, worst first. */
export function toFindings(violations: Result[]): AnnotatedFinding[] {
  const order: Impact[] = ['critical', 'serious', 'moderate', 'minor'];

  const flattened = violations.flatMap((violation) =>
    violation.nodes.map((node) => ({
      id: violation.id,
      impact: (violation.impact ?? 'minor') as Impact,
      help: violation.help,
      helpUrl: violation.helpUrl,
      wcag: wcagCriteria(violation.tags),
      selector: Array.isArray(node.target[0])
        ? node.target[0].join(' ')
        : String(node.target[0]),
      html: node.html,
      failureSummary: node.failureSummary ?? '',
    })),
  );

  flattened.sort((a, b) => order.indexOf(a.impact) - order.indexOf(b.impact));

  return flattened.map((finding, i) => ({ ...finding, index: i + 1 }));
}

/**
 * Injects the overlay and returns once it is painted.
 *
 * The overlay is built in the page rather than composited afterwards so the
 * boxes track the real layout — including elements that moved because of a
 * responsive breakpoint.
 */
export async function drawOverlay(
  page: Page,
  findings: AnnotatedFinding[],
): Promise<void> {
  await page.evaluate(
    ({ items, colours }) => {
      document.querySelector('#a11y-overlay')?.remove();

      const layer = document.createElement('div');
      layer.id = 'a11y-overlay';
      Object.assign(layer.style, {
        position: 'absolute',
        inset: '0',
        pointerEvents: 'none',
        zIndex: '2147483647',
      });

      for (const item of items) {
        let target: Element | null = null;

        try {
          target = document.querySelector(item.selector);
        } catch {
          target = null;
        }

        if (!target) {
          continue;
        }

        const rect = target.getBoundingClientRect();

        if (rect.width === 0 && rect.height === 0) {
          continue;
        }

        const colour = colours[item.impact];
        const top = rect.top + window.scrollY;
        const left = rect.left + window.scrollX;

        const box = document.createElement('div');
        Object.assign(box.style, {
          position: 'absolute',
          top: `${top - 3}px`,
          left: `${left - 3}px`,
          width: `${rect.width + 6}px`,
          height: `${rect.height + 6}px`,
          border: `2.5px solid ${colour}`,
          borderRadius: '5px',
          background: `${colour}14`,
          boxSizing: 'border-box',
        });

        const badge = document.createElement('span');
        badge.textContent = String(item.index);
        Object.assign(badge.style, {
          position: 'absolute',
          /* Above the box, unless the element sits at the very top of the
             document — then tuck the badge inside so it stays on canvas. */
          top: top < 26 ? `${top + 2}px` : `${top - 22}px`,
          left: `${left - 3}px`,
          minWidth: '21px',
          height: '21px',
          padding: '0 6px',
          borderRadius: '5px',
          background: colour,
          color: '#ffffff',
          font: '600 12.5px/21px system-ui, -apple-system, "Segoe UI", sans-serif',
          textAlign: 'center',
          boxShadow: '0 1px 3px rgba(0,0,0,.35)',
        });

        layer.append(box, badge);
      }

      document.body.appendChild(layer);
    },
    { items: findings, colours: IMPACT_COLOURS },
  );

  // One frame so the browser has painted before the screenshot is taken.
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => resolve(null))),
  );
}

export function countByImpact(findings: AnnotatedFinding[]): Record<Impact, number> {
  const counts: Record<Impact, number> = {
    critical: 0, serious: 0, moderate: 0, minor: 0,
  };

  for (const finding of findings) {
    counts[finding.impact] += 1;
  }

  return counts;
}

export { IMPACT_COLOURS };
