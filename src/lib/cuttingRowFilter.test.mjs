// Run:  npm test            (node --test, no extra dependencies)
// The scenarios are the ones reported on 2026-12-14 (SP74003, colour 31).
import test from 'node:test';
import assert from 'node:assert/strict';

import { localDateStr, localDateOf } from './localDate.js';
import { isCuttingRowVisible, apiErrorText } from './cuttingRowFilter.js';

const draft = (o = {}) => ({ row_id: 'r', status: 'DRAFT', article: '450 MADRAS', colour: '31', work_date: '2026-12-11', ...o });
const approved = (o = {}) => draft({ status: 'APPROVED', approved_at: '2026-12-14T06:07:17.907743Z', ...o });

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

test('a draft from an earlier day is visible when the header is on today', () => {
  assert.equal(isCuttingRowVisible(draft(), { workDate: '2026-12-14', colour: '31' }), true);
});

test('drafts stay visible when the header is left on YESTERDAY (empty-grid bug)', () => {
  assert.equal(isCuttingRowVisible(draft(), { workDate: '2026-12-13', colour: '31' }), true);
});

test('re-dating a draft to another day never hides it (vanishing-row bug)', () => {
  for (const wd of ['2026-12-13', '2026-12-14', '2026-12-15']) {
    assert.equal(isCuttingRowVisible(draft({ work_date: '2026-12-14' }), { workDate: wd }), true, wd);
    assert.equal(isCuttingRowVisible(draft({ work_date: '2026-12-20' }), { workDate: wd }), true, wd);
  }
});

test('finished rows show only on the day they were dated / approved / logged', () => {
  const day = localDateOf('2026-12-14T06:07:17.907743Z');
  assert.equal(isCuttingRowVisible(approved(), { workDate: day }), true);
  assert.equal(isCuttingRowVisible(approved(), { workDate: '2026-12-11' }), true); // its work_date
  assert.equal(isCuttingRowVisible(approved(), { workDate: '2026-12-01' }), false);
  assert.equal(isCuttingRowVisible(approved({ status: 'LOGGED', logged_at: '2026-12-01T05:00:00Z' }),
    { workDate: localDateOf('2026-12-01T05:00:00Z') }), true);
});

test('article and colour filters are case-insensitive and still apply to drafts', () => {
  assert.equal(isCuttingRowVisible(draft(), { colour: '42' }), false);
  assert.equal(isCuttingRowVisible(draft(), { article: '450 madras' }), true);
  assert.equal(isCuttingRowVisible(draft(), { article: 'GOAT SUEDE' }), false);
});

test('apiErrorText reads FastAPI detail (string or list), then message', () => {
  assert.equal(apiErrorText({ data: { detail: 'This row is APPROVED' } }), 'This row is APPROVED');
  assert.equal(apiErrorText({ data: { detail: [{ msg: 'Field required' }, { msg: 'bad uuid' }] } }), 'Field required; bad uuid');
  assert.equal(apiErrorText({ data: { message: 'm' } }), 'm');
  assert.equal(apiErrorText({}, 'fallback'), 'fallback');
});
