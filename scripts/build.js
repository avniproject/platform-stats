// Reads data/*.json and generates a self-contained index.html with data embedded.
// Run standalone: node scripts/build.js
// Or called automatically at the end of: node scripts/index.js
import { readFileSync, writeFileSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname, '..');

export async function buildHtml() {
  const load = (name) => readFileSync(resolve(root, 'data', name), 'utf8');

  const template = readFileSync(resolve(root, 'index.template.html'), 'utf8');
  const html = template
    .replace('__GITHUB_DATA__', load('github.json'))
    .replace('__RELEASES_DATA__', load('releases.json'))
    .replace('__TIMESHEET_DATA__', load('timesheet.json'))
    .replace('__ISSUES_DATA__', load('production-issues.json'));

  writeFileSync(resolve(root, 'index.html'), html);
  console.log('index.html generated — open it directly in a browser.');
}

// Allow running directly: node scripts/build.js
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  buildHtml();
}
