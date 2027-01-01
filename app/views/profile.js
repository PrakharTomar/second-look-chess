// Second Look: Profile: who you are here, and the way to your games, numbers and settings. License: GPL-3.0-or-later.
import { esc, avatar, ICON } from '../ui.js';
export function renderProfile({ name, sub, ratings, links }) {
  return `<section class="prof">${avatar(name)}<div><h1>${esc(name)}</h1><p>${esc(sub)}</p></div></section>
    ${ratings.length ? `<div class="rates">${ratings.map(([k, v, n]) => `<div><b class="num">${esc(v)}</b><small>${esc(k)}${n ? ` · ${esc(n)}` : ''}</small></div>`).join('')}</div>` : ''}
    <nav class="plist" aria-label="Your pages">${links.map(([href, ic, t, s]) => `<a href="${esc(href)}">${ICON[ic]}<span><b>${esc(t)}</b><small>${esc(s)}</small></span>${ICON.arrow}</a>`).join('')}</nav>`;
}
