// Prints the unit test coverage totals as a Markdown table (CI writes it to the run summary).
import { existsSync, readFileSync } from 'node:fs';

const file = new URL('../coverage/coverage-summary.json', import.meta.url);
if (existsSync(file)) {
  const total = JSON.parse(readFileSync(file, 'utf8')).total;
  const row = (kind) => `| ${kind} | ${total[kind].pct}% | ${total[kind].covered} of ${total[kind].total} |`;
  console.log(
    [
      '### Unit test coverage',
      '',
      '| | Covered | Count |',
      '| --- | --- | --- |',
      ...['lines', 'statements', 'functions', 'branches'].map(row),
    ].join('\n'),
  );
}
