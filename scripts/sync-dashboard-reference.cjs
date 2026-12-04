/* Manual design import. Production builds never read the ignored artifacts folder. */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const postcss = require('postcss');
const selectors = require('postcss-selector-parser');
const source = path.resolve('artifacts/dashboard-hydrilla-v1');
const html = fs.readFileSync(path.join(source, 'index.html'), 'utf8');
const payload = JSON.parse(html.match(/<script id="preview-data" type="application\/json">([\s\S]*?)<\/script>/)[1]);
const destination = 'components/dashboard/reference';
fs.mkdirSync(destination, { recursive: true });
fs.mkdirSync('public/assets/dashboard', { recursive: true });
payload.assets.covers.forEach((data, index) => fs.writeFileSync(`public/assets/dashboard/cover-${'ABCD'[index]}.webp`, Buffer.from(data.split(',')[1], 'base64')));
for (const [from, to] of [['LUCIDE-LICENSE.txt', 'lucide-license.txt'], ['references/ink-bleed/LICENSE', 'ink-bleed-license.txt']]) fs.copyFileSync(path.join(source, from), `public/assets/dashboard/${to}`);
const between = (start, end) => html.slice(html.indexOf(start), html.indexOf(end, html.indexOf(start)));
const fragments = {
  sidebar: between('<aside class="sidebar"', '<div class="workspace">').trim(),
  topbar: between('<header class="topbar">', '  <main id="main"').trim(),
  pageHeader: between('<div class="page-header">', '    <div id="overview-view">').trim(),
  overview: between('<div id="overview-view">', '    <div id="detail-view"').trim(),
  footer: between('<footer class="page-footer">', '\n  </main>').trim(),
};
fs.writeFileSync(`${destination}/markup.ts`, '// Imported verbatim from dashboard-hydrilla-v1/index.html. Do not redesign these fragments.\nexport const referenceMarkup = ' + JSON.stringify(fragments, null, 2) + ' as const\n');
const css = postcss.parse(html.match(/<style>([\s\S]*?)<\/style>/)[1]);
css.walkRules(rule => {
  if (rule.parent.type === 'atrule' && /keyframes$/.test(rule.parent.name)) return;
  rule.selector = selectors(root => root.each(selector => {
    const raw = selector.toString().trim();
    let next;
    if (/^::view-transition/.test(raw)) next = `html:has(#wiit-dashboard)${raw}`;
    else if (/^html/.test(raw)) {
      if (/^html(?:\[|\.)[^ ]* /.test(raw)) next = raw.replace(/^(html[^ ]*) /, '$1 #wiit-dashboard ');
      else if (/^html(?:\[|\.)/.test(raw)) next = `${raw} #wiit-dashboard`;
      else next = raw.replace(/^html/, 'html:has(#wiit-dashboard)');
    } else if (/^:root/.test(raw)) next = raw.replace(/^:root/, '#wiit-dashboard');
    else if (/^body(?:\b|:)/.test(raw)) next = raw.replace(/^body/, '#wiit-dashboard');
    else next = `#wiit-dashboard ${raw}`;
    selector.replaceWith(selectors().astSync(next).first);
  })).processSync(rule.selector);
});
// The legacy app globally forces letter spacing. Keep each reference value exact.
css.walkDecls('letter-spacing', declaration => { declaration.important = true });
const reset = `/* Exact approved dashboard. Isolated from the legacy marketing/menu styles. */
@import '../../components/marketing/marketing-font.css';
@font-face{font-family:Newsreader;font-style:normal;font-weight:400 500;font-display:swap;src:url('/fonts/dashboard/newsreader-latin.woff2') format('woff2')}
@font-face{font-family:Newsreader;font-style:italic;font-weight:400;font-display:swap;src:url('/fonts/dashboard/newsreader-italic-latin.woff2') format('woff2')}
html:has(#wiit-dashboard){background:#f5f8fd;scrollbar-gutter:stable}
html[data-theme=dark]:has(#wiit-dashboard){background:#0b1220}
body:has(#wiit-dashboard){margin:0;background:transparent;min-width:0}
#wiit-dashboard,#wiit-dashboard :where(*:not(.live-route,.live-route *,svg,svg *,img)){all:revert;box-sizing:border-box}
#wiit-dashboard{min-height:100vh;letter-spacing:normal!important}
#wiit-dashboard :where(*:not(.live-route,.live-route *)){letter-spacing:inherit!important}
#wiit-dashboard :where(.reference-surface,.reference-surface *):where(:not(svg,svg *,img)){all:revert;box-sizing:border-box;letter-spacing:inherit!important}
#wiit-dashboard .reference-slot{display:contents}
`;
fs.writeFileSync('app/dashboard/dashboard-reference.css', reset + css.toString());
fs.writeFileSync(`${destination}/provenance.json`, JSON.stringify({ source: 'artifacts/dashboard-hydrilla-v1/index.html', sha256: crypto.createHash('sha256').update(html).digest('hex'), note: 'Exact source styles, inline Lucide icons and template artwork. Scoped to the authenticated dashboard.' }, null, 2) + '\n');
console.log('Imported approved dashboard markup, styles, four covers and license notices.');
