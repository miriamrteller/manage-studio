// The nightly backup (backup-prod.yml) and what a restore needs from it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

test('a backup job finishes or fails, and never tells the public why', () => {
  const workflow = read('.github/workflows/backup-prod.yml');
  assert.doesNotMatch(workflow, /ready=false/, 'a missing secret must fail the job, not skip it');
  const checks = workflow.split('Check secrets are configured').slice(1);
  assert.equal(checks.length, 2, 'both jobs check their secrets first');
  for (const check of checks) {
    assert.match(check.split('- uses:')[0], /::error::[\s\S]*exit 1/);
  }
  // A password with a quote or a $ in it would break a script it is pasted into.
  assert.doesNotMatch(workflow, /\[ -[nz] "\$\{\{ secrets\./, 'compare secrets in env, not in the script');
  // Public repository: GitHub's email tells the owner, an issue would tell everyone.
  assert.doesNotMatch(workflow, /gh issue|issues: write/);
});

test('the uploaded backup holds everything restore.sh puts back', () => {
  const upload = read('scripts/ci/backup-prod-to-r2.sh');
  const restore = read('scripts/restore/restore.sh');
  assert.match(upload, /ci\/backup-dump\.sh/);
  for (const file of ['schema.sql', 'data.sql', 'migrations.csv', 'custom.sql', 'cron.sql', 'structure.txt']) {
    assert.ok(upload.includes(file), `${file} is uploaded`);
    assert.ok(restore.includes(file), `${file} is used by the restore`);
  }
});

test('custom.sql keeps our policies and triggers and leaves out Supabase\'s own', () => {
  const awk = read('scripts/ci/backup-dump.sh').match(/awk -v RS= '([\s\S]*?)' auth_storage\.sql/)[1];
  const input = [
    'CREATE TABLE IF NOT EXISTS "auth"."users" ();',
    'CREATE OR REPLACE TRIGGER "ours" AFTER INSERT ON "auth"."users" FOR EACH ROW EXECUTE FUNCTION "public"."handle_new_user"();',
    'CREATE OR REPLACE TRIGGER "theirs" BEFORE UPDATE ON "storage"."objects" FOR EACH ROW EXECUTE FUNCTION "storage"."update_updated_at_column"();',
    'CREATE POLICY "Admins read" ON "storage"."objects" FOR SELECT\n  USING (true);',
  ].join('\n\n\n');
  const out = execFileSync('awk', ['-v', 'RS=', awk], { input, encoding: 'utf8' });
  assert.match(out, /"ours"/);
  assert.match(out, /"Admins read"[\s\S]*USING \(true\)/);
  assert.doesNotMatch(out, /"theirs"|CREATE TABLE/);
});

test('timers are never started unless asked', () => {
  const restore = read('scripts/restore/restore.sh');
  assert.match(restore, /if \[ "\$timers" = "--start-timers" \]; then\s+echo "== timers"\s+"\$\{PSQL\[@\]\}" -f cron\.sql/);
  assert.doesNotMatch(read('scripts/restore-rehearsal.sh'), /--start-timers/);
});
