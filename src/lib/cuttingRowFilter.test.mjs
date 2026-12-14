// Run:  npm test            (node --test, no extra dependencies)
// The scenarios are the ones reported on 2026-12-14 (SP74003, colour 31).
import test from 'node:test';
import assert from 'node:assert/strict';

import { localDateStr, localDateOf } from './localDate.js';
import {
  splitCuttingRows, finishedStage, rowSheetTotals, resolveCutterName, apiErrorText,
} from './cuttingRowFilter.js';

const draft = (o = {}) => ({ row_id: 'r', status: 'DRAFT', article: '450 MADRAS', colour: '31', work_date: '2026-12-11', ...o });
const approved = (o = {}) => draft({ status: 'APPROVED', approved_at: '2026-12-14T06:07:17.907743Z', ...o });
const logged = (o = {}) => approved({ status: 'LOGGED', logged_at: '2026-12-14T09:00:00Z', ...o });
const ids = (list) => list.map((r) => r.row_id);

test('localDateStr is the LOCAL calendar day, not the UTC one', () => {
  const d = new Date(2026, 11, 14, 0, 30); // 00:30 local on 14-Dec
  assert.equal(localDateStr(d), '2026-12-14');
});

test('evening in Canada / early morning in India stays on the LOCAL day', () => {
  // The reported bug: at 20:00 on 13-Dec in Canada the old toISOString() day
  // was already the 14th; at 02:00 on 14-Dec in India it was still the 13th.
  const evening = new Date(2026, 11, 13, 20, 0);
  const early = new Date(2026, 11, 14, 2, 0);
  assert.equal(localDateStr(evening), '2026-12-13');
  assert.equal(localDateStr(early), '2026-12-14');
  const offsetMin = evening.getTimezoneOffset();
  if (offsetMin > 0) {          // west of UTC (Canada): the old code said tomorrow
    assert.equal(evening.toISOString().slice(0, 10), '2026-12-14');
  } else if (offsetMin <= -180) { // well east of UTC (India): the old code said yesterday
    assert.equal(early.toISOString().slice(0, 10), '2026-12-13');
  }
});

test('localDateOf converts a UTC server timestamp to the local day it fell on', () => {
  const ts = '2026-12-13T20:00:00Z';
  const expected = localDateStr(new Date(ts));
  assert.equal(localDateOf(ts), expected);
  assert.equal(localDateOf(''), '');
  assert.equal(localDateOf(null), '');
});

test('drafts go to OPEN, approved + completed go to FINISHED, cancelled to neither', () => {
  const rows = [
    draft({ row_id: 'd1' }),
    approved({ row_id: 'a1' }),
    logged({ row_id: 'l1' }),
    draft({ row_id: 'x1', status: 'CANCELLED' }),
    draft({ row_id: 'r1', status: 'REOPENED' }),
  ];
  const { open, finished } = splitCuttingRows(rows);
  assert.deepEqual(ids(open), ['d1', 'r1']);
  assert.deepEqual(ids(finished).sort(), ['a1', 'l1']);
});

test('EVERY finished row of the style shows — old ones are not hidden by any date', () => {
  // The reported bug: rows approved on earlier days vanished while the header
  // was on today. The split takes no date at all.
  const rows = [
    approved({ row_id: 'old', work_date: '2026-11-02', approved_at: '2026-11-03T05:00:00Z' }),
    logged({ row_id: 'older', work_date: '2026-10-01', logged_at: '2026-10-02T05:00:00Z' }),
    approved({ row_id: 'today' }),
  ];
  assert.equal(splitCuttingRows(rows).finished.length, 3);
});

test('finished rows are listed newest first (logged, else approved, else work date)', () => {
  const rows = [
    approved({ row_id: 'mid', approved_at: '2026-12-10T05:00:00Z' }),
    logged({ row_id: 'newest', logged_at: '2026-12-13T05:00:00Z', approved_at: '2026-12-01T05:00:00Z' }),
    approved({ row_id: 'oldest', approved_at: null, work_date: '2026-11-20' }),
  ];
  assert.deepEqual(ids(splitCuttingRows(rows).finished), ['newest', 'mid', 'oldest']);
});

test('open rows keep the backend order (size, then created)', () => {
  const rows = [draft({ row_id: 'b' }), draft({ row_id: 'a' }), draft({ row_id: 'c' })];
  assert.deepEqual(ids(splitCuttingRows(rows).open), ['b', 'a', 'c']);
});

test('article and colour filters are case-insensitive and apply to both sections', () => {
  const rows = [draft({ row_id: 'd' }), logged({ row_id: 'l' })];
  assert.equal(splitCuttingRows(rows, { colour: '42' }).open.length, 0);
  assert.equal(splitCuttingRows(rows, { colour: '42' }).finished.length, 0);
  assert.equal(splitCuttingRows(rows, { article: '450 madras' }).finished.length, 1);
  assert.equal(splitCuttingRows(rows, { article: 'GOAT SUEDE' }).open.length, 0);
});

test('badge: LOGGED is Completed (no reopen), APPROVED is Approved (reopenable)', () => {
  assert.deepEqual(
    [finishedStage(logged()).key, finishedStage(logged()).canReopen], ['completed', false]);
  assert.deepEqual(
    [finishedStage(approved()).key, finishedStage(approved()).canReopen], ['approved', true]);
});

test('rowSheetTotals counts hides and sums their dcm', () => {
  assert.deepEqual(rowSheetTotals({ sheets: [{ dcm: 12.5 }, { dcm: '13' }, { dcm: null }] }), { count: 3, dcm: 25.5 });
  assert.deepEqual(rowSheetTotals({}), { count: 0, dcm: 0 });
});

test('cutter name falls back to the id lookup when the cutter is absent today', () => {
  const names = new Map([['e1', 'Kumar']]);
  assert.equal(resolveCutterName({ cutter_name: 'Ravi', cutter_employee_id: 'e1' }, names), 'Ravi');
  assert.equal(resolveCutterName({ cutter_name: null, cutter_employee_id: 'e1' }, names), 'Kumar');
  assert.equal(resolveCutterName({ cutter_employee_id: 'e1' }, { e1: { name: 'Kumar' } }), 'Kumar');
  assert.equal(resolveCutterName({ cutter_employee_id: 'e9' }, names), '');
  assert.equal(resolveCutterName({}, names), '');
});

test('apiErrorText reads FastAPI detail (string or list), then message', () => {
  assert.equal(apiErrorText({ data: { detail: 'This row is APPROVED' } }), 'This row is APPROVED');
  assert.equal(apiErrorText({ data: { detail: [{ msg: 'Field required' }, { msg: 'bad uuid' }] } }), 'Field required; bad uuid');
  assert.equal(apiErrorText({ data: { message: 'm' } }), 'm');
  assert.equal(apiErrorText({}, 'fallback'), 'fallback');
});
