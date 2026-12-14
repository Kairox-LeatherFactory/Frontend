// Pure rules for the cutting grid — no React, so they can be unit-tested
// (src/lib/cuttingRowFilter.test.mjs) under any time zone.
import { localDateOf } from './localDate.js';

export const FINISHED_STATUSES = ['APPROVED', 'ISSUED', 'LOGGED'];

export const isFinishedRow = (row) => FINISHED_STATUSES.includes(row?.status);

// Is this row shown for the current header selection?
//
// A DRAFT ROW IS NEVER HIDDEN. It is open work — leather not yet signed off.
// The old rules hid drafts on any date other than "today" (and computed today
// in UTC), so the morning after, with the header still on yesterday, the grid
// was empty; and re-dating a row made the re-filter drop it the instant it
// saved.
//
// The header date only narrows FINISHED rows: they show on the day they were
// dated, approved or logged — the cutting-history view.
export function isCuttingRowVisible(row, { workDate, article, colour } = {}) {
  if (!row) return false;
  const rowArticle = row.article;
  if (article && rowArticle && rowArticle.toLowerCase() !== article.toLowerCase()) {
    return false;
  }
  const rowColour = row.colour || row.color;
  if (colour && rowColour && String(rowColour).toLowerCase() !== String(colour).toLowerCase()) {
    return false;
  }
  if (!isFinishedRow(row) || !workDate) return true;

  const rowDate = String(row.work_date || row.date || '').slice(0, 10);
  return rowDate === workDate
    || localDateOf(row.approved_at) === workDate
    || localDateOf(row.logged_at) === workDate;
}

// The human reason out of an RTK Query error. FastAPI puts it in `detail` — a
// string, or a list of validation errors — never in `message`, which is what
// most of the grid's handlers read, so the operator saw "Failed to …" instead
// of the actual reason ("This row is APPROVED…", "No leather is in stock…").
export function apiErrorText(err, fallback = 'Request failed') {
  const detail = err?.data?.detail;
  if (typeof detail === 'string' && detail) return detail;
  if (Array.isArray(detail) && detail.length) {
    return detail.map((d) => d?.msg || d?.detail || JSON.stringify(d)).join('; ');
  }
  return err?.data?.message || err?.error || err?.message || fallback;
}
