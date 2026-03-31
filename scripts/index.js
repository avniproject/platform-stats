import { fetchGithubStats } from './fetch-github.js';
import { fetchReleases } from './fetch-releases.js';
import { processTimesheet } from './process-timesheet.js';
import { processIssues } from './process-issues.js';
import { buildHtml } from './build.js';

const steps = [
  { name: 'GitHub stats',       fn: fetchGithubStats },
  { name: 'Release stats',      fn: fetchReleases },
  { name: 'Timesheet',          fn: processTimesheet },
  { name: 'Production issues',  fn: processIssues },
  { name: 'Build HTML',         fn: buildHtml },
];

// Allow running a single step: node index.js github | releases | timesheet | issues
const stepArg = process.argv[2];
const stepMap = {
  github:    fetchGithubStats,
  releases:  fetchReleases,
  timesheet: processTimesheet,
  issues:    processIssues,
  build:     buildHtml,
};

async function run() {
  const start = Date.now();
  console.log('=== Avni Platform Stats Collector ===');

  if (stepArg) {
    const fn = stepMap[stepArg];
    if (!fn) {
      console.error(`Unknown step "${stepArg}". Valid: ${Object.keys(stepMap).join(', ')}`);
      process.exit(1);
    }
    await fn();
  } else {
    for (const { name, fn } of steps) {
      try {
        await fn();
      } catch (err) {
        console.error(`\n✗ ${name} failed:`, err.message);
        process.exit(1);
      }
    }
  }

  const elapsed = ((Date.now() - start) / 1000).toFixed(1);
  console.log(`\n=== Done in ${elapsed}s ===`);
  console.log('Output files in data/');
}

run();
