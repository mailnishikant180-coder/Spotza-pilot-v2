import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const migrationsDir = join(process.cwd(), 'supabase', 'migrations');
const files = readdirSync(migrationsDir)
  .filter((f) => f.endsWith('.sql'))
  .sort();

const errors: string[] = [];
const seenPrefixes = new Set<string>();

if (files.length === 0) {
  errors.push('No SQL migrations found in supabase/migrations.');
}

let prevNumber = 0;
for (const file of files) {
  const match = /^(\d{4})_[a-z0-9_]+\.sql$/.exec(file);
  if (!match) {
    errors.push(`${file}: invalid migration filename format (expected NNNN_description.sql).`);
    continue;
  }

  const prefix = match[1];
  if (seenPrefixes.has(prefix)) {
    errors.push(`${file}: duplicate migration prefix ${prefix}.`);
  }
  seenPrefixes.add(prefix);

  const num = Number(prefix);
  if (prevNumber > 0 && num !== prevNumber + 1) {
    errors.push(`${file}: sequence gap detected (previous ${String(prevNumber).padStart(4, '0')}, found ${prefix}).`);
  }
  prevNumber = num;

  const sql = readFileSync(join(migrationsDir, file), 'utf8');
  if (sql.trim().length === 0) {
    errors.push(`${file}: empty migration file.`);
  }

  // Enforce hardened security invariants on forward migrations 0019+
  if (num >= 19) {
    if (/FOR\s+INSERT[\s\S]{0,120}?USING\s*\(/i.test(sql)) {
      errors.push(`${file}: contains invalid FOR INSERT ... USING(...) policy syntax.`);
    }
    const createdTables = [...sql.matchAll(/CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?public\.([a-z0-9_]+)/gi)].map(
      (m) => m[1]
    );
    for (const table of createdTables) {
      const rlsRegex = new RegExp(`ALTER\\s+TABLE\\s+(?:IF\\s+EXISTS\\s+)?public\\.${table}\\s+ENABLE\\s+ROW\\s+LEVEL\\s+SECURITY`, 'i');
      if (!rlsRegex.test(sql)) {
        errors.push(`${file}: new table public.${table} does not enable ROW LEVEL SECURITY.`);
      }
    }

    const fnMatches = [...sql.matchAll(/CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+public\.([a-z0-9_]+)[\s\S]*?\$\$;/gi)];
    for (const fnMatch of fnMatches) {
      const body = fnMatch[0];
      if (/SECURITY\s+DEFINER/i.test(body) && !/SET\s+search_path\s*=/i.test(body)) {
        errors.push(`${file}: SECURITY DEFINER function public.${fnMatch[1]} is missing SET search_path.`);
      }
    }
  }

  // Strict Release 1 invariants (0021+)
  if (num >= 21) {
    if (/\bUSING\s*\(\s*true\s*\)/i.test(sql)) {
      errors.push(`${file}: contains permissive USING (true) RLS policy.`);
    }
    if (/\b(expected_cash_amount|collected_cash_amount)\b/i.test(sql)) {
      errors.push(`${file}: references non-existent cash_collection_ledger column name.`);
    }
    const createdTriggers = [...sql.matchAll(/CREATE\s+TRIGGER\s+([a-z0-9_]+)\s+[\s\S]*?\s+ON\s+(public\.[a-z0-9_]+)/gi)];
    for (const trg of createdTriggers) {
      const dropRegex = new RegExp(`DROP\\s+TRIGGER\\s+IF\\s+EXISTS\\s+${trg[1]}\\s+ON\\s+${trg[2].replace('.', '\\.')}`, 'i');
      if (!dropRegex.test(sql)) {
        errors.push(`${file}: trigger ${trg[1]} on ${trg[2]} lacks idempotent DROP TRIGGER IF EXISTS.`);
      }
    }
  }
}

if (errors.length > 0) {
  console.error(`SPOTZA SQL migration validation failed with ${errors.length} error(s):`);
  for (const err of errors) {
    console.error(`  - ${err}`);
  }
  process.exit(1);
}

console.log(`SPOTZA SQL migration validation passed (${files.length} migrations: ${files[0]} .. ${files[files.length - 1]}).`);
