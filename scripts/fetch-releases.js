import { writeFileSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';
import { execSync } from './exec-utils.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

function monthKey(dateStr) {
  const d = new Date(dateStr);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function countReleaseItems(body) {
  if (!body) return 0;
  // Count non-empty lines that look like list items or headings
  return body.split('\n').filter(l => l.trim().match(/^[-*#]|^\d+\./)).length;
}

function fetchAllReleasePages() {
  const all = [];
  let page = 1;
  while (true) {
    const raw = execSync(
      `gh api "repos/avniproject/avni-product/releases?per_page=100&page=${page}"`
    ).toString();
    const batch = JSON.parse(raw);
    if (!batch.length) break;
    all.push(...batch);
    if (batch.length < 100) break;
    page++;
  }
  return all;
}

export async function fetchReleases() {
  console.log('\nFetching release stats...');

  const raw_releases = fetchAllReleasePages();
  const releases = raw_releases
    .map(r => ({
      tagName: r.tag_name,
      name: r.name,
      createdAt: r.published_at || r.created_at,
      url: r.html_url,
      body: r.body || '',
    }))
    .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));

  console.log(`  Found ${releases.length} releases`);

  // Enrich each release with derived fields
  const enriched = releases.map((r, i) => {
    const prev = releases[i - 1];
    const daysSincePrev = prev
      ? Math.round((new Date(r.createdAt) - new Date(prev.createdAt)) / (1000 * 60 * 60 * 24))
      : null;

    return {
      tagName: r.tagName,
      name: r.name,
      createdAt: r.createdAt,
      url: r.url,
      itemCount: countReleaseItems(r.body),
      daysSincePrev,
    };
  });

  // Aggregate by month
  const byMonth = {};
  for (const r of enriched) {
    const key = monthKey(r.createdAt);
    if (!byMonth[key]) byMonth[key] = { count: 0, totalItems: 0, releases: [] };
    byMonth[key].count++;
    byMonth[key].totalItems += r.itemCount;
    byMonth[key].releases.push(r.tagName);
  }

  // Compute average days between releases per month
  for (const key of Object.keys(byMonth)) {
    const monthReleases = enriched.filter(r => monthKey(r.createdAt) === key);
    const gaps = monthReleases.map(r => r.daysSincePrev).filter(d => d !== null);
    byMonth[key].avgDaysBetweenReleases = gaps.length
      ? Math.round(gaps.reduce((a, b) => a + b, 0) / gaps.length)
      : null;
  }

  const output = {
    generatedAt: new Date().toISOString(),
    totalReleases: releases.length,
    releases: enriched,
    byMonth,
  };

  const outPath = resolve(__dirname, '../data/releases.json');
  writeFileSync(outPath, JSON.stringify(output, null, 2));
  console.log(`Release stats written to data/releases.json`);
  return output;
}
