import { readFileSync } from 'node:fs';
import { marked } from 'marked';

const REPO = 'https://github.com/artmsilva/bigcal';
const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

/** The parts of each file the guide uses: [heading in the file, heading on the page]. */
const PLAN: [group: string, file: string, sections: [string, string?][]][] = [
  ['Start', '../README.md', [['Install it on Home Assistant', 'Install on Home Assistant']]],
  ['Start', '../homeassistant/DOCS.md', [['Set up']]],
  ['Start', '../README.md', [['Run it', 'Run it without Home Assistant']]],
  ['Every day', '../README.md', [['Use it', 'Move, zoom and plan']]],
  ['Every day', '../homeassistant/DOCS.md', [['Who can see and edit'], ['On a Mac, iPhone or iPad']]],
  ['Screens', '../homeassistant/DOCS.md', [['Wall screens'], ['TRMNL and other e-ink screens']]],
  ['Screens', '../README.md', [['E-ink images without a server']]],
  ['Look after it', '../homeassistant/DOCS.md', [['Backups'], ['Network'], ['If something is wrong']]],
  ['Look after it', '../README.md', [['Limits']]],
];

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

function section(file: string, heading: string): string {
  const part = `\n${read(file)}`.split(/\n## /).slice(1).find((p) => p.startsWith(`${heading}\n`));
  if (!part) throw new Error(`The guide needs a section called "${heading}" in ${file}.`);
  return part.slice(heading.length + 1).trim();
}

/** Fills the guide page from the project's own documents, so there is one copy of every instruction. */
export function guide(page: string): string {
  const groups = new Map<string, string[]>();
  let body = '';
  for (const [group, file, sections] of PLAN) {
    for (const [heading, title = heading] of sections) {
      const id = slug(title);
      const text = section(file, heading)
        .replaceAll('Follow [homeassistant/DOCS.md](homeassistant/DOCS.md), which also covers wall screens, TRMNL and backups.', 'Continue with [Set up](#set-up).')
        // Links between files in the repository.
        .replace(/\]\((?!https?:|#)([^)]+)\)/g, `](${REPO}/blob/main/$1)`);
      const html = (marked.parse(text, { async: false }) as string).replaceAll('<table>', '<div class="scroll" tabindex="0"><table>').replaceAll('</table>', '</table></div>');
      groups.set(group, [...(groups.get(group) ?? []), `<li><a href="#${id}">${title}</a></li>`]);
      body += `<section id="${id}"><h2>${title}</h2>${html}</section>\n`;
    }
  }
  const nav = [...groups].map(([name, items]) => `<div><h2>${name}</h2><ul>${items.join('')}</ul></div>`).join('');
  return page.replace('<!-- guide nav -->', () => nav).replace('<!-- guide body -->', () => body);
}
