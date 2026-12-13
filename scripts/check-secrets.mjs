#!/usr/bin/env node
/**
 * TC-23 guard: fails if tracked files or the public build contain credentials,
 * mock/demo data, development-only login, or calls to paid APIs.
 */
import { execSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const SECRET_PATTERNS = [
  [/\b(secret_[A-Za-z0-9]{30,}|ntn_[A-Za-z0-9]{30,})/, 'Notion token'],
  [/GOCSPX-[A-Za-z0-9_-]{10,}/, 'Google OAuth client secret'],
  [/\bya29\.[A-Za-z0-9_-]{20,}/, 'Google access token'],
  [/\b1\/\/0[A-Za-z0-9_-]{30,}/, 'Google refresh token'],
  [/-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY-----/, 'private key'],
  [/\bsk-(proj-)?[A-Za-z0-9]{20,}/, 'OpenAI key'],
  [/\bAKIA[0-9A-Z]{16}\b/, 'AWS key'],
  [/\bghp_[A-Za-z0-9]{30,}/, 'GitHub token'],
  [/eyJ[A-Za-z0-9_-]{20,}\.eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}/, 'JWT'],
];
const BUILD_ONLY = [
  [/개발용 로그인|mock-calendar-token/, 'development-only mock login in production bundle'],
  [/서버 장애 원인 보고|엘리베이터 수리 견적|관리비 집행 점검/, 'demo data in production bundle'],
  [/api\.openai\.com|api\.anthropic\.com/, 'paid AI API call'],
];

const problems = [];
const scan = (file, text, rules) => {
  for (const [re, what] of rules) if (re.test(text)) problems.push(`${file}: ${what}`);
};

const tracked = execSync('git ls-files', { encoding: 'utf8' }).split('\n').filter(Boolean);
for (const f of tracked) {
  if (f.endsWith('package-lock.json') || !existsSync(f) || statSync(f).size > 2_000_000) continue;
  if (f === 'scripts/check-secrets.mjs') continue;
  scan(f, readFileSync(f, 'utf8'), SECRET_PATTERNS);
  if (/^\.dev\.vars|\.env(\.|$)/.test(f.split('/').pop())) problems.push(`${f}: environment file is tracked`);
}

const dist = 'web/dist';
if (existsSync(dist)) {
  const walk = (d) => readdirSync(d).flatMap((n) => (statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : [join(d, n)]));
  for (const f of walk(dist)) {
    const text = readFileSync(f, 'utf8');
    scan(f, text, [...SECRET_PATTERNS, ...BUILD_ONLY]);
  }
} else {
  console.warn('web/dist not found: run the build first to scan the public bundle.');
}

if (problems.length) {
  console.error('Secret / public-bundle check FAILED:\n' + problems.map((p) => ' - ' + p).join('\n'));
  process.exit(1);
}
console.log(`Secret / public-bundle check passed (${tracked.length} tracked files${existsSync(dist) ? ' + web/dist' : ''}).`);
