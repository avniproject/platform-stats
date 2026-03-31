import { writeFileSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';
import { execSync } from './exec-utils.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

const REPOS = [
  'avni-client',
  'avni-server',
  'avni-webapp',
  'avni-infra',
  'integration-service',
  'avni-etl',
  'avni-models',
  'avni-ai',
  'avni-media',
  'rules-config',
];

const ORG = 'avniproject';
const SINCE = new Date(Date.now() - 365 * 24 * 60 * 60 * 1000); // last 12 months
const SINCE_EPOCH = Math.floor(SINCE.getTime() / 1000);
const SINCE_ISO = SINCE.toISOString();

function ghApi(endpoint, flags = '') {
  const cmd = `gh api "${endpoint}" ${flags}`;
  return JSON.parse(execSync(cmd).toString());
}

function ghApiWithRetry(endpoint, maxRetries = 8, delayMs = 10000) {
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      const cmd = `gh api "${endpoint}"`;
      const result = execSync(cmd).toString().trim();
      if (!result) {
        if (attempt < maxRetries) {
          console.log(`    Stats not ready (empty response), retrying in ${delayMs / 1000}s... (${attempt}/${maxRetries})`);
          execSync(`sleep ${delayMs / 1000}`);
          continue;
        }
        return null;
      }
      const parsed = JSON.parse(result);
      // GitHub returns [] while computing stats — retry
      if (Array.isArray(parsed) && parsed.length === 0 && attempt < maxRetries) {
        console.log(`    Stats not ready (empty array), retrying in ${delayMs / 1000}s... (${attempt}/${maxRetries})`);
        execSync(`sleep ${delayMs / 1000}`);
        continue;
      }
      return parsed;
    } catch (err) {
      // gh CLI exits non-zero on HTTP 202 (Accepted / computing)
      if (attempt < maxRetries) {
        console.log(`    Got error (likely 202 computing), retrying in ${delayMs / 1000}s... (${attempt}/${maxRetries})`);
        execSync(`sleep ${delayMs / 1000}`);
      } else {
        console.warn(`    Failed after ${maxRetries} attempts: ${err.message}`);
        return null;
      }
    }
  }
  return null;
}

function commitMonthKey(dateStr) {
  const d = new Date(dateStr);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function fetchContributorStatsViaApi(repo) {
  // Fallback: paginate commits API, count by author and bucket by month
  console.log(`    Falling back to commits API for ${repo}...`);
  // { login: { total: N, byMonth: { 'YYYY-MM': N } } }
  const byAuthor = {};
  let page = 1;

  while (true) {
    let commits;
    try {
      commits = JSON.parse(
        execSync(`gh api "repos/${ORG}/${repo}/commits?since=${SINCE_ISO}&per_page=100&page=${page}"`).toString()
      );
    } catch (err) {
      console.warn(`    Error on commits page ${page}: ${err.message}`);
      break;
    }
    if (!Array.isArray(commits) || commits.length === 0) break;

    for (const c of commits) {
      const login = c.author?.login || c.commit?.author?.name || 'unknown';
      const month = commitMonthKey(c.commit?.author?.date || c.commit?.committer?.date);
      if (!byAuthor[login]) byAuthor[login] = { total: 0, byMonth: {} };
      byAuthor[login].total++;
      byAuthor[login].byMonth[month] = (byAuthor[login].byMonth[month] || 0) + 1;
    }

    if (commits.length < 100) break;
    page++;
  }

  return Object.entries(byAuthor).map(([login, data]) => ({
    login,
    commits: data.total,
    byMonth: data.byMonth,
    additions: null,
    deletions: null,
  }));
}

function fetchContributorStats(repo) {
  console.log(`  Fetching contributor stats for ${repo}...`);
  const data = ghApiWithRetry(`repos/${ORG}/${repo}/stats/contributors`);

  if (data && Array.isArray(data) && data.length > 0) {
    return data.map((contributor) => {
      const login = contributor.author?.login || 'unknown';
      let commits = 0, additions = 0, deletions = 0;
      const byMonth = {};

      for (const week of contributor.weeks || []) {
        if (week.w >= SINCE_EPOCH) {
          commits += week.c;
          additions += week.a;
          deletions += week.d;
          if (week.c > 0) {
            const month = commitMonthKey(new Date(week.w * 1000).toISOString());
            byMonth[month] = (byMonth[month] || 0) + week.c;
          }
        }
      }

      return { login, commits, additions, deletions, byMonth };
    }).filter(c => c.commits > 0 || c.additions > 0);
  }

  // Stats API returned empty — fall back to commits API
  return fetchContributorStatsViaApi(repo);
}

function fetchClosedIssues(repo) {
  console.log(`  Fetching closed issues for ${repo}...`);
  let page = 1;
  let count = 0;
  const byMonth = {};
  let hasMore = true;

  while (hasMore) {
    let issues;
    try {
      issues = ghApi(
        `repos/${ORG}/${repo}/issues?state=closed&per_page=100&page=${page}&since=${SINCE_ISO}&filter=all`
      );
    } catch (err) {
      console.warn(`    Error fetching issues page ${page}: ${err.message}`);
      break;
    }

    if (!Array.isArray(issues) || issues.length === 0) {
      hasMore = false;
      break;
    }

    for (const issue of issues) {
      if (issue.pull_request) continue;
      if (issue.closed_at && new Date(issue.closed_at) >= SINCE) {
        count++;
        const month = commitMonthKey(issue.closed_at);
        byMonth[month] = (byMonth[month] || 0) + 1;
      }
    }

    const oldestOnPage = issues[issues.length - 1];
    if (oldestOnPage.closed_at && new Date(oldestOnPage.closed_at) < SINCE) {
      hasMore = false;
    } else if (issues.length < 100) {
      hasMore = false;
    } else {
      page++;
    }
  }

  return { total: count, byMonth };
}

export async function fetchGithubStats() {
  console.log('\nFetching GitHub stats...');

  // Trigger stats computation for all repos first (GitHub computes async)
  console.log('  Triggering stats computation for all repos...');
  for (const repo of REPOS) {
    try {
      execSync(`gh api "repos/${ORG}/${repo}/stats/contributors"`);
    } catch (_) { /* expected 202/error on first call */ }
  }
  console.log('  Waiting 30s for GitHub to compute stats...');
  execSync('sleep 30');

  const repos = {};

  for (const repo of REPOS) {
    console.log(`\nProcessing ${repo}...`);
    const contributors = fetchContributorStats(repo);
    const closedIssues = fetchClosedIssues(repo);

    // Aggregate commits per month across all contributors
    const commitsByMonth = {};
    for (const c of contributors) {
      for (const [month, n] of Object.entries(c.byMonth || {})) {
        commitsByMonth[month] = (commitsByMonth[month] || 0) + n;
      }
    }

    repos[repo] = { contributors, closedIssues, commitsByMonth };
    console.log(`  → ${contributors.length} contributors, ${closedIssues.total} closed issues`);
  }

  const output = {
    generatedAt: new Date().toISOString(),
    since: SINCE_ISO,
    repos,
  };

  const outPath = resolve(__dirname, '../data/github.json');
  writeFileSync(outPath, JSON.stringify(output, null, 2));
  console.log(`\nGitHub stats written to data/github.json`);
  return output;
}
