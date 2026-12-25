import { readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, relative } from 'node:path';

interface LintIssue {
  file: string;
  line: number;
  rule: string;
  message: string;
}

const TARGET_EXTS = new Set(['.ts', '.tsx', '.mts', '.js', '.mjs']);
const SKIP_DIRS = new Set(['node_modules', 'dist', '.git', '.aistudio']);

function collectFiles(root: string, out: string[] = []): string[] {
  for (const entry of readdirSync(root)) {
    if (SKIP_DIRS.has(entry)) continue;
    const full = join(root, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      collectFiles(full, out);
    } else if (TARGET_EXTS.has(extname(entry))) {
      out.push(full);
    }
  }
  return out;
}

const RULES: Array<{
  name: string;
  appliesTo: (relPath: string) => boolean;
  pattern: RegExp;
  message: string;
}> = [
  {
    name: 'no-unsafe-dom-sink',
    appliesTo: (p) => p.startsWith('src/') || p.startsWith('server'),
    pattern: /\b(dangerouslySetInnerHTML|innerHTML|outerHTML|document\.write)\b/,
    message: 'Avoid unsafe raw HTML DOM sinks; use safe React rendering.',
  },
  {
    name: 'no-dynamic-code-exec',
    appliesTo: (p) => p.startsWith('src/') || p.startsWith('server'),
    pattern: /\b(eval\s*\(|new\s+Function\s*\()/,
    message: 'Dynamic code execution (eval / new Function) is prohibited.',
  },
  {
    name: 'no-browser-dialog',
    appliesTo: (p) => p.startsWith('src/'),
    pattern: /\bwindow\.(alert|confirm|prompt)\s*\(/,
    message: 'Avoid blocking browser dialogs; use in-app UI notifications/modals.',
  },
  {
    name: 'no-service-role-in-client',
    appliesTo: (p) => p.startsWith('src/') && !p.startsWith('src/types/'),
    pattern: /SUPABASE_SERVICE_ROLE_KEY/,
    message: 'Server-only SUPABASE_SERVICE_ROLE_KEY must never be referenced in frontend code.',
  },
  {
    name: 'no-math-random-in-server-security',
    appliesTo: (p) => p.startsWith('server/') || p === 'server.ts',
    pattern: /\bMath\.random\s*\(/,
    message: 'Use node:crypto CSPRNG (randomBytes/randomInt) instead of Math.random on the server.',
  },
  {
    name: 'no-raw-console-log-in-server',
    appliesTo: (p) =>
      (p.startsWith('server/') && p !== 'server/logger.ts' && p !== 'server/supabaseAdminStore.ts') ||
      p === 'server.ts',
    pattern: /\bconsole\.(log|debug|info|warn|error)\s*\(/,
    message: 'Use structured redacted logger (server/logger.ts) instead of raw console calls.',
  },
  {
    name: 'no-wildcard-cors-header',
    appliesTo: (p) => p.startsWith('server/') || p === 'server.ts' || p.startsWith('supabase/functions/'),
    pattern: /Access-Control-Allow-Origin['"]?\s*[:=]\s*['"]\*['"]/,
    message: 'Wildcard Access-Control-Allow-Origin: * is forbidden on authenticated APIs.',
  },
  {
    name: 'no-debugger',
    appliesTo: (p) => p.startsWith('src/') || p.startsWith('server'),
    pattern: /\bdebugger\s*;?/,
    message: 'Remove leftover debugger statements.',
  },
];

const cwd = process.cwd();
const files = [
  ...collectFiles(join(cwd, 'src')),
  ...collectFiles(join(cwd, 'server')),
  ...collectFiles(join(cwd, 'supabase', 'functions')),
  join(cwd, 'server.ts'),
];

const issues: LintIssue[] = [];

for (const file of files) {
  const rel = relative(cwd, file).replaceAll('\\', '/');
  const content = readFileSync(file, 'utf8');
  const lines = content.split(/\r?\n/);

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const trimmed = line.trim();
    if (trimmed.startsWith('//') || trimmed.startsWith('*') || trimmed.startsWith('/*')) continue;

    for (const rule of RULES) {
      if (!rule.appliesTo(rel)) continue;
      if (rule.pattern.test(line)) {
        issues.push({
          file: rel,
          line: i + 1,
          rule: rule.name,
          message: rule.message,
        });
      }
    }
  }
}

if (issues.length > 0) {
  console.error(`SPOTZA static lint failed with ${issues.length} issue(s):`);
  for (const issue of issues) {
    console.error(`  ${issue.file}:${issue.line} [${issue.rule}] ${issue.message}`);
  }
  process.exit(1);
}

console.log(`SPOTZA static lint passed (${files.length} files scanned, ${RULES.length} rules enforced).`);
