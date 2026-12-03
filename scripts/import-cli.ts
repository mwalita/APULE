/**
 * Import the old workbook from the command line (useful for testing the import on a scratch database).
 *   node scripts/import-cli.ts <workbook.xlsx> <password> <database.db> [report.xlsx]
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { openDb } from '../src/server/db/db.ts';
import { importLegacyWorkbook, readWorkbook, reportToXlsx } from '../src/server/import/excel.ts';

const [file, password, dbPath, reportPath] = process.argv.slice(2);
if (!file || !password || !dbPath) {
  console.error('usage: node scripts/import-cli.ts <workbook.xlsx> <password> <database.db> [report.xlsx]');
  process.exit(2);
}

const db = openDb(dbPath);
const wb = await readWorkbook(readFileSync(file), password);
const started = Date.now();
const report = importLegacyWorkbook(db, wb, null);
const { issues, possibleDuplicates, ...summary } = report;
console.log(JSON.stringify(summary, null, 2));
console.log(`rows to review: ${issues.length}, possible duplicate groups: ${possibleDuplicates.length}, took ${Date.now() - started} ms`);
if (reportPath) {
  writeFileSync(reportPath, await reportToXlsx(report));
  console.log(`report written to ${reportPath}`);
}
db.close();
