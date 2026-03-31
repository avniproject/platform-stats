import { readFileSync, writeFileSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';
import { parse } from 'csv-parse/sync';

const __dirname = dirname(fileURLToPath(import.meta.url));

// Attempt to parse a flexible date string into a Date object
function parseDate(str) {
  if (!str) return null;
  str = str.trim();

  // DD-Mon-YYYY e.g. "31-Dec-2025"
  const dmyMatch = str.match(/^(\d{1,2})-([A-Za-z]+)-(\d{4})/);
  if (dmyMatch) {
    return new Date(`${dmyMatch[2]} ${dmyMatch[1]}, ${dmyMatch[3]}`);
  }

  // DD-Mon-YYYY HH:MM ... e.g. "31-Dec-2025 12:30 PM"
  // Already handled by the above (partial match)

  // ISO-ish: "2026-03-30 13:20:29"
  const isoMatch = str.match(/^(\d{4}-\d{2}-\d{2})/);
  if (isoMatch) {
    return new Date(str);
  }

  // "09:20:54 UTC January 23, 2026"
  const utcMatch = str.match(/(\w+ \d+, \d{4})/);
  if (utcMatch) {
    return new Date(utcMatch[1]);
  }

  const d = new Date(str);
  return isNaN(d) ? null : d;
}

function monthKey(date) {
  if (!date || isNaN(date)) return null;
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

function addTo(obj, key) {
  obj[key] = (obj[key] || 0) + 1;
}

export async function processIssues() {
  console.log('\nProcessing production issues...');

  // ── Tickets ─────────────────────────────────────────────────────────────────
  const ticketsPath = resolve(__dirname, '../input/tickets.csv');
  const ticketRows = parse(readFileSync(ticketsPath, 'utf8'), {
    columns: true,
    skip_empty_lines: true,
    trim: true,
  });

  const ticketsByMonth = {};
  const ticketsList = [];

  for (const row of ticketRows) {
    const createdDate = parseDate(row['Created time']);
    const resolvedDate = parseDate(row['Resolved time']);
    const key = monthKey(createdDate);

    const ticket = {
      id: row['Ticket ID'],
      subject: row['Subject'],
      status: row['Status'],
      priority: row['Priority'],
      type: row['Type'],
      createdAt: createdDate?.toISOString() || null,
      resolvedAt: resolvedDate?.toISOString() || null,
      tags: row['Tags'] || '',
      reportedBy: row['Full name'] || '',
    };
    ticketsList.push(ticket);

    if (key) addTo(ticketsByMonth, key);
  }

  // ── Incidents ────────────────────────────────────────────────────────────────
  const incidentsPath = resolve(__dirname, '../input/incidents.csv');
  const incidentRows = parse(readFileSync(incidentsPath, 'utf8'), {
    columns: true,
    skip_empty_lines: true,
    trim: true,
  });

  const incidentsByMonth = {};
  const incidentsList = [];

  for (const row of incidentRows) {
    const enteredDate = parseDate(row['Entered Date']);
    const startDate = parseDate(row['Incident Start Date and Time']);
    const endDate = parseDate(row['Incident End Date and Time']);
    const key = monthKey(enteredDate);

    let durationMinutes = null;
    if (startDate && endDate && !isNaN(startDate) && !isNaN(endDate) && endDate > startDate) {
      durationMinutes = Math.round((endDate - startDate) / 60000);
    }

    const incident = {
      enteredDate: enteredDate?.toISOString() || null,
      startDate: startDate?.toISOString() || null,
      endDate: endDate?.toISOString() || null,
      durationMinutes,
      reportedBy: row['Reported By'] || '',
      affectedComponents: row['Affected components'] || '',
      affectedUsers: row['Affected users/orgs'] || '',
      impact: row['User visible impact'] || '',
      status: row['Status'] || '',
      reportLink: row['Incident Report link'] || '',
    };
    incidentsList.push(incident);

    if (key) addTo(incidentsByMonth, key);
  }

  const output = {
    generatedAt: new Date().toISOString(),
    tickets: {
      total: ticketsList.length,
      byMonth: ticketsByMonth,
      list: ticketsList,
    },
    incidents: {
      total: incidentsList.length,
      byMonth: incidentsByMonth,
      list: incidentsList,
    },
  };

  const outPath = resolve(__dirname, '../data/production-issues.json');
  writeFileSync(outPath, JSON.stringify(output, null, 2));
  console.log(`  Tickets: ${ticketsList.length}, Incidents: ${incidentsList.length}`);
  console.log(`Production issues written to data/production-issues.json`);
  return output;
}
