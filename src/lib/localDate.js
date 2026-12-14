// THE OPERATOR'S CALENDAR DAY, as YYYY-MM-DD.
//
// `new Date().toISOString().slice(0, 10)` is the UTC day, not the local one. In
// India (UTC+5:30) it reads as YESTERDAY until 05:30 every morning; in Canada
// (UTC-5) it reads as TOMORROW from 19:00 every evening. The cutting grid used it
// as "today" for its date filter and the production logger sent it as the work
// date, so the same screen showed different rows depending on the PC's region
// and the time of day. Every "today" on the floor screens goes through this.
export function localDateStr(d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

// A server timestamp (UTC ISO, e.g. approved_at) → the LOCAL day it fell on.
// Slicing the ISO string would give the UTC day instead.
export function localDateOf(value) {
  if (!value) return '';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? String(value).slice(0, 10) : localDateStr(d);
}
