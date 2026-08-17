import { test, expect } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { auditPage } from '../src/audit';
import { toFindings, drawOverlay, countByImpact } from '../src/annotate';

const ARTEFACTS = 'report/data';

/**
 * The remediated build is the gate. The legacy build is a fixture: it exists to
 * prove the audit actually detects things, and its findings are what the
 * published report is built from.
 */

test.describe('Remediated build', () => {
  test('has no WCAG 2.2 AA violations', async ({ page }, testInfo) => {
    const results = await auditPage(page, '/');
    const findings = toFindings(results.violations);

    await persist(testInfo.project.name, 'accessible', results, findings, page);

    /* Listing the offending rules in the message turns a red build into a
       to-do list, rather than a number the reader has to go and decode. */
    expect(
      findings.map((f) => `${f.impact}: ${f.id} — ${f.selector}`),
      'the remediated build must stay clean',
    ).toEqual([]);
  });

  test('passes are recorded, not just failures', async ({ page }) => {
    const results = await auditPage(page, '/');

    /* A page with no violations because no rule applied to it is not an
       accessible page. Asserting that a meaningful number of checks actually
       ran is what stops an empty page from scoring perfectly. */
    expect(results.passes.length).toBeGreaterThan(15);
  });

  test('every form control has an accessible name', async ({ page }) => {
    await page.goto('/');
    await page.waitForSelector('body[data-render-complete="true"]');

    const unnamed = await page.evaluate(() =>
      [...document.querySelectorAll('input, select, textarea')]
        .filter((control) => {
          const el = control as HTMLInputElement;
          if (el.type === 'hidden') return false;

          const labelled = el.labels && el.labels.length > 0;
          const aria = el.getAttribute('aria-label')
            || el.getAttribute('aria-labelledby');

          return !labelled && !aria;
        })
        .map((el) => el.outerHTML.slice(0, 80)),
    );

    expect(unnamed, 'controls without a label or aria name').toEqual([]);
  });

  test('the document has exactly one h1 and no skipped heading levels', async ({ page }) => {
    await page.goto('/');
    await page.waitForSelector('body[data-render-complete="true"]');

    const levels = await page.evaluate(() =>
      [...document.querySelectorAll('h1,h2,h3,h4,h5,h6')]
        .map((h) => Number(h.tagName[1])),
    );

    expect(levels.filter((l) => l === 1)).toHaveLength(1);

    for (let i = 1; i < levels.length; i += 1) {
      expect(
        levels[i] - levels[i - 1],
        `heading jumped from h${levels[i - 1]} to h${levels[i]}`,
      ).toBeLessThanOrEqual(1);
    }
  });

  test('the primary action is reachable and operable by keyboard', async ({ page }) => {
    await page.goto('/');
    await page.waitForSelector('body[data-render-complete="true"]');

    const submit = page.getByRole('button', { name: 'Continue to evidence' });
    await submit.focus();

    await expect(submit).toBeFocused();

    /* A real <button> gets Enter and Space activation for free. A div dressed
       as one does not, which is exactly what the legacy build gets wrong. */
    const tag = await submit.evaluate((el) => el.tagName);
    expect(tag).toBe('BUTTON');
  });
});

test.describe('Legacy build', () => {
  test('is detected as inaccessible, with the expected defects', async ({ page }, testInfo) => {
    const results = await auditPage(page, '/inaccessible.html');
    const findings = toFindings(results.violations);

    await persist(testInfo.project.name, 'inaccessible', results, findings, page);

    expect(findings.length).toBeGreaterThan(8);

    /* Pinning the rule ids keeps the demonstration honest: if a defect is
       accidentally fixed, or axe stops reporting one, this fails rather than
       quietly shrinking the report the README is built on. */
    const ruleIds = new Set(findings.map((f) => f.id));

    for (const expected of [
      'image-alt',
      'label',
      'color-contrast',
      'select-name',
      'link-name',
      'aria-hidden-focus',
    ]) {
      expect([...ruleIds], `expected the legacy build to fail "${expected}"`)
        .toContain(expected);
    }
  });

  test('the fake button cannot be reached by keyboard', async ({ page }) => {
    await page.goto('/inaccessible.html');
    await page.waitForSelector('body[data-render-complete="true"]');

    const fake = page.locator('.legacy-fake-button');
    await expect(fake).toHaveText('Continue to evidence');

    /* The defect stated as a test: the control a sighted user would click is
       not in the tab order at all. */
    const focusable = await fake.evaluate(
      (el) => el.matches('a[href], button, input, select, textarea, [tabindex]'),
    );

    expect(focusable, 'the div-as-button must not be keyboard reachable').toBe(false);
  });
});

/** Writes the annotated screenshot and the JSON the report is generated from. */
async function persist(
  project: string,
  build: string,
  results: Awaited<ReturnType<typeof auditPage>>,
  findings: ReturnType<typeof toFindings>,
  page: import('@playwright/test').Page,
): Promise<void> {
  const dir = join(ARTEFACTS, project);
  await mkdir(dir, { recursive: true });

  await page.screenshot({ path: join(dir, `${build}-plain.png`), fullPage: true });

  await drawOverlay(page, findings);
  await page.screenshot({ path: join(dir, `${build}-annotated.png`), fullPage: true });

  await writeFile(
    join(dir, `${build}.json`),
    JSON.stringify(
      {
        build,
        project,
        url: results.url,
        violations: findings.length,
        passes: results.passes.length,
        incomplete: results.incomplete.length,
        byImpact: countByImpact(findings),
        findings,
      },
      null,
      2,
    ),
    'utf8',
  );
}
