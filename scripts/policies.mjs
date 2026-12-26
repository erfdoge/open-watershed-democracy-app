// The part of the terms and of the privacy policy that is the same for everything stands once, in the folder content. This puts it into a page, and writes the list of contents from the page's own headings.
import { readFileSync } from 'node:fs';
export function policy(name, html) {
  const all = html.replace('{{GENERAL}}', () => readFileSync(new URL(`../content/general-${name}.html`, import.meta.url), 'utf8').trim());
  return all.replace('{{LIST}}', () => `<details class="list"><summary>What is on this page</summary><ul>${[...all.matchAll(/<h2 id="([^"]+)">(.*?)<\/h2>/g)].map(([, id, title]) => `<li><a href="#${id}">${title}</a></li>`).join('')}</ul></details>`);
}
