import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import type { AxeResults } from 'axe-core';

/**
 * One place that decides what "accessible" means here, so every caller audits
 * against the same standard.
 *
 * WCAG 2.2 Level AA is the bar most public-sector and enterprise contracts in
 * Australia are written against. `best-practice` is deliberately excluded from
 * the gate: those rules are advisory, and mixing them in makes a build fail for
 * something nobody agreed to.
 */
export const WCAG_TAGS = [
  'wcag2a',
  'wcag2aa',
  'wcag21a',
  'wcag21aa',
  'wcag22aa',
];

export async function auditPage(page: Page, path: string): Promise<AxeResults> {
  await page.goto(path);

  /* The page sets this as the last statement of its render. Auditing a
     half-rendered DOM produces findings that vanish on the next run. */
  await page.waitForSelector('body[data-render-complete="true"]');

  return new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
}
