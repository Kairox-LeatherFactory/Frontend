// Pure rules for the cutting grid — no React, so they can be unit-tested
// (src/lib/cuttingRowFilter.test.mjs) under any time zone.

// A row's life on the backend (CuttingRowStatus):
//   DRAFT      still being edited — the OPEN section
//   APPROVED   signed off; hides issued; not yet cut / bundled
//   LOGGED     the cut is logged (bundles made); hides consumed — COMPLETED
//   CANCELLED  abandoned; hides went back to stock — never shown
// ISSUED is a SHEET status, not a row one, but older payloads used it on the
// row, so it is still treated as finished.
export const FINISHED_STATUSES = ['APPROVED', 'ISSUED', 'LOGGED'];

export const isFinishedRow = (row) => FINISHED_STATUSES.includes(row?.status);
export const isCompletedRow = (row) => row?.status === 'LOGGED';
export const isCancelledRow = (row) => row?.status === 'CANCELLED';

// What the finished section's badge says. Only an APPROVED row can be reopened
// — the backend refuses a LOGGED one (its hides are spent).
export function finishedStage(row) {
  if (isCompletedRow(row)) {
    return { key: 'completed', label: 'Completed', hint: 'Cut logged · bundles made', canReopen: false };
  }
  return { key: 'approved', label: 'Approved', hint: 'Waiting for cut / bundle', canReopen: true };
}

// Article & colour from the header bar (case-insensitive). A row with no
// article / colour of its own is never filtered out by them.
export function matchesHeaderFilter(row, { article, colour } = {}) {
  if (!row) return false;
  const rowArticle = row.article;
  if (article && rowArticle && String(rowArticle).toLowerCase() !== String(article).toLowerCase()) {
    return false;
  }
  const rowColour = row.colour || row.color;
  if (colour && rowColour && String(rowColour).toLowerCase() !== String(colour).toLowerCase()) {
    return false;
  }
  return true;
}

// When the row last moved forward — logged, else approved, else its own date.
// Used to list finished rows newest first. Returns ms (0 when unknown).
export function finishedAtMs(row) {
  for (const v of [row?.logged_at, row?.approved_at, row?.work_date, row?.date]) {
    if (!v) continue;
    const t = new Date(v).getTime();
    if (!Number.isNaN(t)) return t;
  }
  return 0;
}

// Split the style's rows into the two sections of the sheet.
//
// OPEN: every DRAFT / REOPENED row, in the backend's order (size, then created).
// A draft is never hidden by the header date — it is open work.
//
// FINISHED: EVERY approved / completed row of the style, whatever the header
// date says — the header date only feeds Generate. Newest first, so the latest
// cut is at the top of the history. CANCELLED rows appear in neither.
export function splitCuttingRows(rows, { article, colour } = {}) {
  const open = [];
  const finished = [];
  for (const row of Array.isArray(rows) ? rows : []) {
    if (!row || isCancelledRow(row) || !matchesHeaderFilter(row, { article, colour })) continue;
    (isFinishedRow(row) ? finished : open).push(row);
  }
  // Array.prototype.sort is stable, so equal times keep the backend order.
  finished.sort((a, b) => finishedAtMs(b) - finishedAtMs(a));
  return { open, finished };
}

// Number of hides and their total dcm on one row.
export function rowSheetTotals(row) {
  const sheets = Array.isArray(row?.sheets) ? row.sheets : [];
  const dcm = sheets.reduce((acc, s) => acc + (parseFloat(s?.dcm) || 0), 0);
  return { count: sheets.length, dcm };
}

// The cutter's name. The grid payload only names cutters who are checked in
// TODAY, so an older row's cutter comes back nameless — fall back to the
// id → name map the screen builds from the employee lookup.
export function resolveCutterName(row, nameById) {
  if (row?.cutter_name) return row.cutter_name;
  const id = row?.cutter_employee_id || row?.cutter_id;
  if (!id) return '';
  const hit = nameById && (nameById.get ? nameById.get(String(id)) : nameById[String(id)]);
  return (typeof hit === 'string' ? hit : hit?.name) || '';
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
