// Run: node --experimental-strip-types --test production/report-csv.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { reportCsv } from '../client/report-csv.ts';

const statusName = { open: 'Open', submitted: 'Submitted', approved: 'Approved' };
const report = {
  countId: 'c1', name: 'March, store "A"', status: 'approved', revision: 3,
  lines: [
    { itemId: 'c1/a', item: 'Tape', shelf: 'Aisle 2', expected: 36, packSize: 12, official: 30, variance: -6, reason: 'Damaged', recordedBy: 'counter-1' },
    { itemId: 'c1/b', item: '=HYPERLINK("x")', shelf: '+1', expected: 5, packSize: 1, official: null, variance: null, reason: null, recordedBy: null },
  ],
  audit: [{ kind: 'approve', actor: 'reviewer-1', from: 'submitted', to: 'approved', revision: 3, reason: null, at: '2026-12-05T10:00:00Z' }],
};

test('final report CSV has the lines and the audit, quoted safely', () => {
  const rows = reportCsv(report, statusName).split('\r\n');
  assert.equal(rows[0], 'Final report,"March, store ""A"""');
  assert.equal(rows[1], 'Count revision,3');
  assert.equal(rows[3], 'Item,Shelf,Expected,Official,Variance,Reason,Recorded by');
  // Numbers stay numbers (a negative variance is not treated as a formula); missing values are empty.
  assert.equal(rows[4], 'Tape,Aisle 2,36,30,-6,Damaged,counter-1');
  // Text a spreadsheet would run as a formula is made inert.
  assert.equal(rows[5], `"'=HYPERLINK(""x"")",'+1,5,,,,`);
  assert.equal(rows[7], 'Action,By,From,To,Revision,Reason,At (UTC)');
  assert.equal(rows[8], 'approve,reviewer-1,Submitted,Approved,3,,2026-12-05T10:00:00Z');
  assert.equal(rows.at(-1), '');
});
