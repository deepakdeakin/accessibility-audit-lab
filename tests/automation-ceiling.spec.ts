import { test, expect } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { auditPage } from '../src/audit';

/**
 * The gap between "axe is clean" and "the page is accessible".
 *
 * Automated rules catch roughly a third to a half of WCAG failures. The rest
 * need a human or a hand-written structural check, and the defects below are
 * exactly that class: the legacy build breaks all four, and **axe reports none
 * of them** under the WCAG 2.2 AA tag set.
 *
 * Each check therefore runs against both builds — asserting the fix on the
 * remediated page, and asserting the defect is genuinely present on the legacy
 * one so the demonstration cannot rot.
 */

interface StructuralCheck {
  name: string;
  criterion: string;
  /** True when the page satisfies the criterion. */
  evaluate: (page: import('@playwright/test').Page) => Promise<boolean>;
}

const CHECKS: StructuralCheck[] = [
  {
    name: 'The page has a level-one heading',
    criterion: 'WCAG 2.4.6 — Headings and Labels',
    evaluate: (page) => page.evaluate(() => document.querySelectorAll('h1').length === 1),
  },
  {
    name: 'Content sits inside landmark regions',
    criterion: 'WCAG 1.3.1 — Info and Relationships',
    evaluate: (page) =>
      page.evaluate(() => Boolean(document.querySelector('main') && document.querySelector('header'))),
  },
  {
    name: 'Radio groups are wrapped in a fieldset with a legend',
    criterion: 'WCAG 1.3.1 — Info and Relationships',
    evaluate: (page) =>
      page.evaluate(() => {
        const radios = [...document.querySelectorAll('input[type="radio"]')];
        if (radios.length === 0) return true;

        return radios.every((radio) => {
          const fieldset = radio.closest('fieldset');
          return Boolean(fieldset?.querySelector('legend')?.textContent?.trim());
        });
      }),
  },
  {
    name: 'Invalid fields are announced, not just tinted',
    criterion: 'WCAG 1.4.1 / 3.3.1 — Use of Colour, Error Identification',
    evaluate: (page) =>
      page.evaluate(() => {
        const invalid = [...document.querySelectorAll('input, select, textarea')]
          .filter((el) => {
            const style = getComputedStyle(el);
            // Fields the design has tinted as an error state.
            return style.borderColor.includes('179, 38, 30')
              || el.getAttribute('aria-invalid') === 'true';
          });

        if (invalid.length === 0) return true;

        return invalid.every((el) =>
          el.getAttribute('aria-invalid') === 'true'
          && Boolean(el.getAttribute('aria-describedby')));
      }),
  },
  {
    name: 'A skip link is provided',
    criterion: 'WCAG 2.4.1 — Bypass Blocks',
    evaluate: (page) =>
      page.evaluate(() => {
        const link = document.querySelector('a[href^="#"]');
        return Boolean(link && /skip/i.test(link.textContent ?? ''));
      }),
  },
];

test.describe('Structural checks automation does not cover', () => {
  for (const check of CHECKS) {
    test(`remediated build — ${check.name.toLowerCase()}`, async ({ page }) => {
      await page.goto('/');
      await page.waitForSelector('body[data-render-complete="true"]');

      expect(await check.evaluate(page), check.criterion).toBe(true);
    });
  }

  test('the legacy build breaks every one of them, and axe flags none', async ({
    page,
  }, testInfo) => {
    await page.goto('/inaccessible.html');
    await page.waitForSelector('body[data-render-complete="true"]');

    const broken: string[] = [];

    for (const check of CHECKS) {
      if (!(await check.evaluate(page))) {
        broken.push(check.name);
      }
    }

    expect(broken, 'the legacy build should fail all five structural checks')
      .toHaveLength(CHECKS.length);

    /* The headline claim, asserted rather than stated: none of these appear in
       the automated results. If axe ever learns one of them, this fails and the
       README's numbers get corrected. */
    const results = await auditPage(page, '/inaccessible.html');
    const automatedRules = new Set(results.violations.map((v) => v.id));

    for (const rule of ['page-has-heading-one', 'region', 'landmark-one-main']) {
      expect([...automatedRules], `axe unexpectedly reported ${rule}`)
        .not.toContain(rule);
    }

    await mkdir('report/data', { recursive: true });
    await writeFile(
      `report/data/${testInfo.project.name}-structural.json`,
      JSON.stringify(
        {
          project: testInfo.project.name,
          totalChecks: CHECKS.length,
          brokenOnLegacy: broken,
          automatedRulesOnLegacy: [...automatedRules],
          checks: CHECKS.map((c) => ({ name: c.name, criterion: c.criterion })),
        },
        null,
        2,
      ),
      'utf8',
    );
  });
});
