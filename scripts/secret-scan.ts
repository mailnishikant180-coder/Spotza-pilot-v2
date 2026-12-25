import { readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, relative } from 'node:path';

const SKIP_DIRS = new Set(['node_modules', 'dist', '.git', '.aistudio']);
const SKIP_FILES = new Set(['.env.local', 'bun.lock', 'bun.lockb', 'package-lock.json']);
const TEXT_EXTS = new Set([
  '.ts', '.tsx', '.js', '.mjs', '.cjs', '.json', '.sql', '.md', '.yml', '.yaml', '.example', '.html', '.css', '.sh', '',
]);

const PATTERNS: Array<{ name: string; regex: RegExp }> = [
  { name: 'supabase-secret-key', regex: /\bsb_secret_[A-Za-z0-9_-]{12,}/ },
  { name: 'supabase-publishable-key', regex: /\bsb_publishable_[A-Za-z0-9_-]{12,}/ },
  { name: 'stripe-live-secret', regex: /\b(?:sk_live_|rk_live_)[A-Za-z0-9]{16,}/ },
  { name: 'github-pat', regex: /\b(?:ghp_|github_pat_)[A-Za-z0-9_]{20,}/ },
  { name: 'aws-access-key', regex: /\bAKIA[0-9A-Z]{16}\b/ },
  { name: 'private-key-block', regex: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/ },
  { name: 'hardcoded-jwt', regex: /\beyJ[A-Za-z0-9_-]{20,}\.eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}/ },
  { name: 'google-api-key', regex: /\bAIza[0-9A-Za-z_-]{30,}\b/ },
];

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    if (SKIP_DIRS.has(entry) || SKIP_FILES.has(entry)) continue;
    if (entry.endsWith('.zip') || entry.endsWith('.png') || entry.endsWith('.jpg') || entry.endsWith('.webp')) continue;
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      walk(full, out);
    } else if (st.size < 2_000_000 && TEXT_EXTS.has(extname(entry))) {
      out.push(full);
    }
  }
  return out;
}

const cwd = process.cwd();
const files = walk(cwd);
const findings: Array<{ file: string; line: number; rule: string }> = [];

for (const file of files) {
  const rel = relative(cwd, file).replaceAll('\\', '/');
  if (rel === 'scripts/secret-scan.ts') continue;
  const content = readFileSync(file, 'utf8');
  const lines = content.split(/\r?\n/);

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    for (const p of PATTERNS) {
      if (p.regex.test(line)) {
        findings.push({ file: rel, line: i + 1, rule: p.name });
      }
    }
  }
}

if (findings.length > 0) {
  console.error(`SPOTZA secret scan FAILED with ${findings.length} potential credential(s):`);
  for (const f of findings) {
    console.error(`  ${f.file}:${f.line} [${f.rule}]`);
  }
  process.exit(1);
}

console.log(`SPOTZA secret scan passed (${files.length} files scanned, ${PATTERNS.length} credential patterns checked).`);
