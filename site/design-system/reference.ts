import { COLOR_USES, LAYER_COLORS, MORE_LAYER_COLORS, PALETTES, RADIUS, SPACE, TYPE, type Palette } from '../../src/design/tokens.ts';
import { samples } from './samples.ts';

const kebab = (s: string) => s.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
const escape = (s: string) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');

function colors(): string {
  const rows = (Object.keys(COLOR_USES) as (keyof Palette)[]).map((k) => `<tr><th scope="row"><code>--${kebab(k)}</code></th>
    ${(['light', 'dark', 'eink'] as const).map((p) => `<td><span class="chip" style="background:${PALETTES[p][k]}"></span>${PALETTES[p][k]}</td>`).join('')}<td class="soft">${COLOR_USES[k]}</td></tr>`).join('');
  return `<div class="table" tabindex="0"><table><thead><tr><th>Variable</th><th>Light</th><th>Dark</th><th>E-ink</th><th>Used for</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

const layers = () => `<ul class="layers">${[...Object.entries(LAYER_COLORS).map(([n, c]) => [n[0].toUpperCase() + n.slice(1), c]), ...MORE_LAYER_COLORS.map((c) => ['', c])]
  .map(([n, c]) => `<li><span class="swatch block" style="--swatch:${c}"></span>${n ? `${n} ` : ''}<span class="soft">${c}</span></li>`).join('')}</ul>`;

const type = () => Object.entries(TYPE).map(([k, t]) => `<div class="style"><p style="font:var(--type-${k})">Lisbon and Porto</p><p><code>--type-${k}</code> <span class="soft">${t.use}</span></p></div>`).join('');

const measures = () => `<div class="measures"><ul>${SPACE.map((px, i) => `<li><code>--space-${i + 1}</code><span class="length" style="width:${px}px"></span><span class="soft">${px}px</span></li>`).join('')}</ul>
  <ul>${Object.entries(RADIUS).map(([k, px]) => `<li><code>--radius-${k}</code><span class="corner" style="border-top-left-radius:${px}px"></span><span class="soft">${px}px, ${k === 'small' ? 'controls' : 'panels'}</span></li>`).join('')}</ul></div>`;

const components = () => samples.map((s) => `<section id="${s.id}"><h3>${s.title}</h3><p>${s.text}</p>
  <div class="sample">${s.html}</div><details><summary>Markup</summary><pre tabindex="0"><code>${escape(s.html.trim())}</code></pre></details></section>`).join('');

const parts: Record<string, () => string> = { colors, layers, type, measures, components, 'component links': () => samples.map((s) => `<li><a href="#${s.id}">${s.title}</a></li>`).join('') };

/** Fills the design system page from the tokens and components themselves, so it always shows what the app uses. */
export const reference = (page: string) => page.replace(/<!-- show (.+?) -->/g, (_, name: string) => {
  if (!parts[name]) throw new Error(`The design system page asks for "${name}", which does not exist.`);
  return parts[name]();
});
