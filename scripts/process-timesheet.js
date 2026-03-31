import { readFileSync, writeFileSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';
import { parse } from 'csv-parse/sync';

const __dirname = dirname(fileURLToPath(import.meta.url));

// ── Configuration ──────────────────────────────────────────────────────────────
const DEV_TASKS = new Set([
  'Development',
  'Bugs',
  'DevOps',
  'AI stream',
  'Upgrade/Migration',
  'Minor enhancements',
  'QA',
  'Dev',
  'App Dev',
  'APP Dev',
  'Deploy Release',
]);

// Tasks that should be ignored from time totals (not dev, not non-dev)
const IGNORE_TASKS = new Set(['Leave', 'Public Holiday', 'Travel for Work']);
// ──────────────────────────────────────────────────────────────────────────────

function monthKey(dateStr) {
  // Format: MM/DD/YYYY
  const [month, , year] = dateStr.split('/');
  return `${year}-${month.padStart(2, '0')}`;
}

function addTo(obj, key, hours) {
  obj[key] = (obj[key] || 0) + hours;
}

function addToNested(obj, outerKey, innerKey, hours) {
  if (!obj[outerKey]) obj[outerKey] = {};
  addTo(obj[outerKey], innerKey, hours);
}

export async function processTimesheet() {
  console.log('\nProcessing timesheet...');

  const csvPath = resolve(__dirname, '../input/timesheet.csv');
  const content = readFileSync(csvPath, 'utf8');

  const rows = parse(content, {
    columns: true,
    skip_empty_lines: true,
    trim: true,
  });

  console.log(`  Parsed ${rows.length} rows`);

  // Accumulators
  const byPerson = {};       // person → month → { total, dev, nonDev }
  const byProject = {};      // project → month → hours
  const byTask = {};         // task → month → hours
  const byTag = {};          // tag → month → hours
  const byPersonProject = {}; // person → project → month → hours

  let totalHours = 0, devHours = 0, nonDevHours = 0;

  for (const row of rows) {
    const hours = parseFloat(row['Duration (decimal)']) || 0;
    if (hours <= 0) continue;

    const person = row['User'] || 'Unknown';
    const project = row['Project'] || 'Unknown';
    const task = row['Task'] || '';
    const tagsRaw = row['Tags'] || '';
    const startDate = row['Start Date'] || '';

    if (!startDate) continue;
    const month = monthKey(startDate);

    // Skip leave/holiday from counts
    if (IGNORE_TASKS.has(task)) continue;

    const isDev = DEV_TASKS.has(task);

    totalHours += hours;
    if (isDev) devHours += hours;
    else nonDevHours += hours;

    // byPerson
    if (!byPerson[person]) byPerson[person] = {};
    if (!byPerson[person][month]) byPerson[person][month] = { total: 0, dev: 0, nonDev: 0 };
    byPerson[person][month].total += hours;
    if (isDev) byPerson[person][month].dev += hours;
    else byPerson[person][month].nonDev += hours;

    // byProject
    addToNested(byProject, project, month, hours);

    // byTask
    if (task) addToNested(byTask, task, month, hours);

    // byTag (explode comma-separated tags)
    if (tagsRaw) {
      const tags = tagsRaw.split(',').map(t => t.trim()).filter(Boolean);
      for (const tag of tags) {
        addToNested(byTag, tag, month, hours);
      }
    }

    // byPersonProject
    if (!byPersonProject[person]) byPersonProject[person] = {};
    addToNested(byPersonProject[person], project, month, hours);
  }

  // Round all hours to 2 decimal places
  function roundObj(obj) {
    if (typeof obj === 'number') return Math.round(obj * 100) / 100;
    const out = {};
    for (const [k, v] of Object.entries(obj)) {
      out[k] = typeof v === 'object' && v !== null ? roundObj(v) : Math.round(v * 100) / 100;
    }
    return out;
  }

  const output = {
    generatedAt: new Date().toISOString(),
    devTasks: [...DEV_TASKS],
    summary: {
      totalHours: Math.round(totalHours * 100) / 100,
      devHours: Math.round(devHours * 100) / 100,
      nonDevHours: Math.round(nonDevHours * 100) / 100,
      devPercent: totalHours > 0 ? Math.round((devHours / totalHours) * 1000) / 10 : 0,
    },
    byPerson: roundObj(byPerson),
    byProject: roundObj(byProject),
    byTask: roundObj(byTask),
    byTag: roundObj(byTag),
    byPersonProject: roundObj(byPersonProject),
  };

  const outPath = resolve(__dirname, '../data/timesheet.json');
  writeFileSync(outPath, JSON.stringify(output, null, 2));
  console.log(`  Summary: ${output.summary.totalHours}h total, ${output.summary.devPercent}% dev`);
  console.log(`Timesheet data written to data/timesheet.json`);
  return output;
}
