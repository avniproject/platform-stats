import { execSync as _execSync } from 'child_process';

// Ensure homebrew bin is in PATH so gh CLI is found
const ENV = {
  ...process.env,
  PATH: `/opt/homebrew/bin:${process.env.PATH || ''}`,
};

export function execSync(cmd, opts = {}) {
  return _execSync(cmd, { env: ENV, maxBuffer: 50 * 1024 * 1024, ...opts });
}
