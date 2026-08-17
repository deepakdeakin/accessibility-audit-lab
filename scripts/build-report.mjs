/**
 * Builds the published audit report from the artefacts the suite writes.
 *
 * axe emits JSON. JSON is fine for a pipeline and useless in a stand-up. This
 * turns it into one page a designer, a product owner or a delivery lead can
 * read: the annotated page, the findings ranked by severity, the WCAG criterion
 * each one breaks, and an honest note about what automation did not catch.
 *
 * Zero dependencies.
 *
 *   node scripts/build-report.mjs [dataDir] [outputDir]
 */

import { readFile, readdir, mkdir, copyFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const DATA_DIR = process.argv[2] ?? 'report/data';
const OUT_DIR = process.argv[3] ?? 'report/site';

const IMPACT_COLOURS = {
  critical: '#b3261e',
  serious: '#c2410c',
  moderate: '#8a5a00',
  minor: '#4b5563',
};

const escapeHtml = (value = '') =>
  String(value).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));

async function readJson(path) {
  try {
    return JSON.parse(await readFile(path, 'utf8'));
  } catch {
    return null;
  }
}

const projects = (await readdir(DATA_DIR, { withFileTypes: true }))
  .filter((e) => e.isDirectory())
  .map((e) => e.name);

if (projects.length === 0) {
  process.stderr.write(`No audit data under ${DATA_DIR}. Run the suite first.\n`);
  process.exit(1);
}

await mkdir(join(OUT_DIR, 'images'), { recursive: true });

const sections = [];
let headline = null;

for (const project of projects) {
  const dir = join(DATA_DIR, project);
  const legacy = await readJson(join(dir, 'inaccessible.json'));
  const fixed = await readJson(join(dir, 'accessible.json'));
  const structural = await readJson(join(DATA_DIR, `${project}-structural.json`));

  if (!legacy || !fixed) {
    continue;
  }

  headline ??= { legacy, fixed, structural };

  for (const [build, file] of [
    ['inaccessible', 'inaccessible-annotated.png'],
    ['accessible', 'accessible-annotated.png'],
  ]) {
    await copyFile(join(dir, file), join(OUT_DIR, 'images', `${project}-${build}.png`));
  }

  sections.push(`
  <section class="viewport">
    <h2 class="viewport__title">${escapeHtml(project)} viewport</h2>

    <div class="split">
      <figure class="shot">
        <figcaption class="shot__cap shot__cap--bad">
          Legacy build — ${legacy.violations} violations
        </figcaption>
        <img src="images/${project}-inaccessible.png" alt="Legacy claim form with violations outlined and numbered" loading="lazy">
      </figure>
      <figure class="shot">
        <figcaption class="shot__cap shot__cap--good">
          Remediated build — ${fixed.violations} violations
        </figcaption>
        <img src="images/${project}-accessible.png" alt="Remediated claim form with no violations" loading="lazy">
      </figure>
    </div>

    <table class="findings">
      <caption>Every automated finding on the legacy build, worst first</caption>
      <thead>
        <tr>
          <th scope="col">#</th>
          <th scope="col">Impact</th>
          <th scope="col">Rule</th>
          <th scope="col">WCAG</th>
          <th scope="col">Element</th>
        </tr>
      </thead>
      <tbody>
        ${legacy.findings.map((f) => `
        <tr>
          <th scope="row"><span class="num" style="background:${IMPACT_COLOURS[f.impact]}">${f.index}</span></th>
          <td><span class="impact" style="color:${IMPACT_COLOURS[f.impact]}">${escapeHtml(f.impact)}</span></td>
          <td>
            <a href="${escapeHtml(f.helpUrl)}" rel="noreferrer noopener">${escapeHtml(f.id)}</a>
            <span class="help">${escapeHtml(f.help)}</span>
          </td>
          <td class="wcag">${f.wcag.length ? f.wcag.map(escapeHtml).join(', ') : '—'}</td>
          <td><code>${escapeHtml(f.selector)}</code></td>
        </tr>`).join('')}
      </tbody>
    </table>
  </section>`);
}

const { legacy, fixed, structural } = headline;

const impactTiles = Object.entries(legacy.byImpact)
  .map(([impact, count]) => `
    <div class="tile">
      <p class="tile__label" style="color:${IMPACT_COLOURS[impact]}">${impact}</p>
      <p class="tile__value">${count}</p>
    </div>`).join('');

const structuralRows = (structural?.checks ?? []).map((check) => `
  <tr>
    <td>${escapeHtml(check.name)}</td>
    <td class="wcag">${escapeHtml(check.criterion)}</td>
    <td><span class="pill pill--bad">Missed by axe</span></td>
    <td><span class="pill pill--good">Caught by a written check</span></td>
  </tr>`).join('');

const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Accessibility audit — Meridian Claims</title>
<style>
  :root {
    color-scheme: light dark;
    --plane:#f4f5f7; --surface:#fff; --sunken:#eef0f3;
    --ink:#14181f; --ink-2:#4b5563; --ink-3:#6b7280;
    --border:#d9dde3; --accent:#1d5fbf; --good:#0f7a34; --bad:#b3261e;
  }
  @media (prefers-color-scheme: dark) {
    :root {
      --plane:#0e1116; --surface:#161a21; --sunken:#1e232b;
      --ink:#f3f5f7; --ink-2:#c3c9d4; --ink-3:#98a1af;
      --border:#2a3039; --accent:#6aa3f0; --good:#4ec06f; --bad:#ef7a72;
    }
  }
  *{box-sizing:border-box}
  body{margin:0;background:var(--plane);color:var(--ink);
    font-family:system-ui,-apple-system,"Segoe UI",sans-serif;line-height:1.55}
  a{color:var(--accent)}
  .top{background:var(--surface);border-bottom:1px solid var(--border);padding:26px 28px}
  .top__inner{max-width:1180px;margin:0 auto}
  h1{margin:0;font-size:22px;letter-spacing:-.015em}
  .top p{margin:6px 0 0;color:var(--ink-2);font-size:14px;max-width:70ch}
  main{max-width:1180px;margin:0 auto;padding:24px 28px 70px}
  .summary{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:14px;margin-bottom:26px}
  .tile{background:var(--surface);border:1px solid var(--border);border-radius:12px;padding:15px 17px}
  .tile__label{margin:0 0 4px;font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:.06em}
  .tile__value{margin:0;font-size:30px;font-weight:650;font-variant-numeric:tabular-nums}
  .tile--good .tile__value{color:var(--good)}
  .banner{display:flex;gap:12px;align-items:flex-start;background:var(--surface);
    border:1px solid var(--border);border-left:4px solid var(--accent);
    border-radius:10px;padding:15px 17px;margin-bottom:26px}
  .banner p{margin:0;font-size:14px;color:var(--ink-2)}
  .banner strong{color:var(--ink)}
  .viewport{margin-bottom:40px}
  .viewport__title{font-size:15px;text-transform:uppercase;letter-spacing:.06em;
    color:var(--ink-3);margin:0 0 12px}
  .split{display:grid;grid-template-columns:1fr 1fr;gap:16px;margin-bottom:18px}
  @media (max-width:900px){.split{grid-template-columns:1fr}}
  .shot{margin:0;background:var(--surface);border:1px solid var(--border);
    border-radius:12px;overflow:hidden}
  .shot__cap{padding:10px 14px;font-size:13px;font-weight:650;border-bottom:1px solid var(--border)}
  .shot__cap--bad{color:var(--bad)} .shot__cap--good{color:var(--good)}
  .shot img{width:100%;height:auto;display:block}
  table{width:100%;border-collapse:collapse;background:var(--surface);
    border:1px solid var(--border);border-radius:12px;overflow:hidden;font-size:13.5px}
  caption{text-align:left;padding:14px 16px 10px;color:var(--ink-2);font-size:13px}
  th,td{text-align:left;padding:10px 14px;border-bottom:1px solid var(--border);vertical-align:top}
  thead th{font-size:11.5px;text-transform:uppercase;letter-spacing:.05em;color:var(--ink-3)}
  tbody tr:last-child td,tbody tr:last-child th{border-bottom:0}
  .num{display:inline-grid;place-items:center;min-width:22px;height:22px;padding:0 6px;
    border-radius:6px;color:#fff;font-size:12.5px;font-weight:700}
  .impact{font-weight:700;text-transform:capitalize;font-size:12.5px}
  .help{display:block;color:var(--ink-2);font-size:12.5px}
  .wcag{color:var(--ink-2);font-size:12.5px;white-space:nowrap}
  code{font-family:ui-monospace,Menlo,monospace;font-size:12px;background:var(--sunken);
    padding:2px 6px;border-radius:5px;word-break:break-all}
  .pill{display:inline-block;padding:2px 10px;border-radius:999px;font-size:12px;font-weight:600}
  .pill--bad{background:rgba(179,38,30,.12);color:var(--bad)}
  .pill--good{background:rgba(15,122,52,.12);color:var(--good)}
  h2.section{font-size:17px;margin:0 0 6px}
  .section-intro{margin:0 0 14px;color:var(--ink-2);font-size:14px;max-width:80ch}
</style>
</head>
<body>
  <header class="top">
    <div class="top__inner">
      <h1>Accessibility audit — Meridian Claims</h1>
      <p>
        The same claim form, built twice. Both look alike to a sighted mouse user;
        one is unusable with a keyboard or a screen reader. Audited against
        <strong>WCAG 2.2 Level AA</strong> with axe-core, driven by Playwright.
      </p>
    </div>
  </header>

  <main>
    <div class="summary">
      ${impactTiles}
      <div class="tile tile--good">
        <p class="tile__label" style="color:var(--good)">after remediation</p>
        <p class="tile__value">${fixed.violations}</p>
      </div>
      <div class="tile">
        <p class="tile__label" style="color:var(--ink-3)">checks passed</p>
        <p class="tile__value">${fixed.passes}</p>
      </div>
    </div>

    <div class="banner">
      <p>
        <strong>Automation has a ceiling.</strong>
        axe reported ${legacy.violations} violations on the legacy build and missed
        ${structural?.brokenOnLegacy?.length ?? 0} more that a hand-written structural
        check caught — a missing <code>h1</code>, no landmark regions, an unlabelled
        radio group, an error state signalled by colour alone, and no skip link.
        A clean automated report is a floor, not a pass.
      </p>
    </div>

    ${sections.join('\n')}

    <h2 class="section">What automation missed</h2>
    <p class="section-intro">
      Every row below is a genuine WCAG failure present in the legacy build that the
      automated rules did not report. These are asserted by the suite, so the claim
      stays true as axe evolves.
    </p>
    <table>
      <thead>
        <tr>
          <th scope="col">Check</th>
          <th scope="col">Criterion</th>
          <th scope="col">axe</th>
          <th scope="col">This suite</th>
        </tr>
      </thead>
      <tbody>${structuralRows}</tbody>
    </table>
  </main>
</body>
</html>
`;

await writeFile(join(OUT_DIR, 'index.html'), html, 'utf8');

process.stdout.write(
  `Report written to ${OUT_DIR}/index.html — ${legacy.violations} legacy violations, ${fixed.violations} after remediation.\n`,
);
