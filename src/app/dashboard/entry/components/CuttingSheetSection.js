'use client';

import React, { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import JsBarcode from 'jsbarcode';
import { Scissors, Loader2, FileSpreadsheet, LockOpen, Check, Barcode, Printer, ArrowUp, CheckCircle2, Clock, History, ChevronDown, ChevronUp } from 'lucide-react';

import {
  useLazyGetMaterialLotsQuery,
  useLazyGetCuttingGridQuery,
  useLazyGetCuttingSheetQuery,
  useGenerateCuttingRowsMutation,
  useAssignCuttingCuttersMutation,
  useGetEmployeeNamesQuery,
  useCreateCuttingSheetMutation,
  useUpdateCuttingSheetMutation,
  useDeleteCuttingSheetMutation,
  useUpdateCuttingRowMutation,
  useApproveCuttingRowMutation,
  useReopenCuttingRowMutation,
  useLazyGetClientStylesQuery,
  useLazyGetStyleMaterialSpecQuery,
  useLazyBarcodeResolveQuery
} from '@/store/slices/apiSlice';
import { useGetAttendanceTodayQuery } from '@/store/slices/attendanceApiSlice';
import { useDispatch } from 'react-redux';
import { setMessages } from '@/store/slices/entrySlice';
import { localDateStr } from '@/lib/localDate';
import {
  splitCuttingRows, isFinishedRow, finishedStage, rowSheetTotals, resolveCutterName, apiErrorText,
} from '@/lib/cuttingRowFilter';

const toastListeners = new Set();

// const toast = {
//   success: (msg) => toastListeners.forEach(fn => fn({ type: 'success', message: msg })),
//   error: (msg) => toastListeners.forEach(fn => fn({ type: 'error', message: msg })),
//   warning: (msg) => toastListeners.forEach(fn => fn({ type: 'warning', message: msg }))
// };
const SIZE_ORDER = ['XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL', '2XL', 'XXXL', '3XL', '4XL', '5XL'];
const sizeRank = (s) => {
  const i = SIZE_ORDER.indexOf(s);
  if (i >= 0) return i;
  const n = parseFloat(s);
  return Number.isFinite(n) ? 100 + n : 1000;
};
const sizeAnchorId = (s) => `cs-size-${String(s).replace(/[^A-Za-z0-9]/g, '_')}`;
const rowSize = (row) => String(row?.size || row?.size_name || '').toUpperCase();
const SHEET_COLUMNS = 17;

// ONE COLUMN LAYOUT FOR BOTH TABLES (table-layout: fixed). With automatic
// layout each table sized its own columns from its own content, so the OPEN
// grid and the FINISHED grid came out different widths: in the shared scroll
// pane the narrower table's pinned Action / Status column slid sideways once
// scrolled past its end, and columns jumped as rows loaded in. Now both tables
// are exactly GRID_WIDTH wide, every column lines up, and nothing reflows.
// Order: S.No, Date, Style, Article, Colour, Name, Size, R.C.No, 17 sheets,
// Total, Dcm, Action/Status. All px — and the pinned Date column's offset is
// derived from the S.No width below, in px too: a rem offset (left-12) drifts
// off a px column as soon as the browser's default font size is not 16px.
const GRID_COL_WIDTHS = [48, 124, 104, 120, 80, 132, 56, 72, ...Array(SHEET_COLUMNS).fill(52), 56, 80, 164];
const GRID_WIDTH = GRID_COL_WIDTHS.reduce((a, b) => a + b, 0);
const GRID_TABLE_STYLE = { width: GRID_WIDTH, minWidth: '100%' };
const PIN_DATE_STYLE = { left: GRID_COL_WIDTHS[0] };
// Width of the pinned bands: S.No + Date on the left, Action / Status on the right.
const PINNED_LEFT_PX = GRID_COL_WIDTHS[0] + GRID_COL_WIDTHS[1];
const PINNED_RIGHT_PX = GRID_COL_WIDTHS[GRID_COL_WIDTHS.length - 1];
const GRID_PANE_ID = 'cs-grid-top';

// Keyboard entry moves focus cell to cell (Enter / → / Tab). The browser only
// scrolls a focused cell into the SCROLL PANE's view — it does not know the
// pinned columns cover part of that view, so the next sheet cell could land
// under the pinned Action column and be typed into blind. Nudge the pane so the
// focused cell sits clear of both pinned bands.
function revealFromPinnedColumns(el) {
  const pane = el?.closest?.(`#${GRID_PANE_ID}`);
  if (!pane) return;
  const p = pane.getBoundingClientRect();
  const r = el.getBoundingClientRect();
  const visibleLeft = p.left + pane.clientLeft + PINNED_LEFT_PX;
  const visibleRight = p.left + pane.clientLeft + pane.clientWidth - PINNED_RIGHT_PX;
  if (r.left < visibleLeft) pane.scrollLeft -= (visibleLeft - r.left) + 8;
  else if (r.right > visibleRight) pane.scrollLeft += (r.right - visibleRight) + 8;
}
function GridColGroup() {
  return (
    <colgroup>
      {GRID_COL_WIDTHS.map((w, i) => <col key={i} style={{ width: w }} />)}
    </colgroup>
  );
}
// Content pinned to the visible part of the pane while the grid scrolls
// sideways (section titles, empty-state text): as wide as the pane, stuck left.
const PANE_WIDTH_STYLE = { width: 'var(--cs-pane-w, auto)' };

// "2026-12-12" or a UTC timestamp → "12 Dec 2026" on the operator's calendar.
// A bare YYYY-MM-DD is built as a LOCAL date: new Date('2026-12-12') is UTC
// midnight, which reads as the 11th anywhere west of Greenwich.
function fmtDay(value) {
  if (!value) return '';
  const s = String(value);
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  const d = m ? new Date(+m[1], +m[2] - 1, +m[3]) : new Date(s);
  if (Number.isNaN(d.getTime())) return s.slice(0, 10);
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

// Phones get cards, tablets / PCs the Excel grid. Decided in JS rather than CSS
// so only ONE editor (and one set of mutations / local cell state) exists per row.
function useIsMobile(query = '(max-width: 767px)') {
  const [isMobile, setIsMobile] = useState(false);
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mql = window.matchMedia(query);
    const update = () => setIsMobile(mql.matches);
    update();
    mql.addEventListener('change', update);
    return () => mql.removeEventListener('change', update);
  }, [query]);
  return isMobile;
}

function StageBadge({ row, size = 'sm' }) {
  const stage = finishedStage(row);
  const done = stage.key === 'completed';
  const Icon = done ? CheckCircle2 : Clock;
  const pad = size === 'lg' ? 'px-2.5 py-1 text-[11px]' : 'px-2 py-0.5 text-[10px]';
  return (
    <span
      title={stage.hint}
      className={`inline-flex items-center gap-1 rounded-full border font-black uppercase tracking-wider whitespace-nowrap ${pad} ${done
        ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
        : 'bg-amber-100 text-amber-800 border-amber-300'}`}
    >
      <Icon className="w-3 h-3" />
      {stage.label}
    </span>
  );
}

function useLoggerToast() {
  const dispatch = useDispatch();
  return useMemo(() => ({
    success: (msg) => dispatch(setMessages({ success: msg, error: '' })),
    error: (msg) => dispatch(setMessages({ error: msg, success: '' })),
  }), [dispatch]);
}

export default function CuttingSheetSection() {
  const toast = useLoggerToast();
  // -- Lazy queries: fire only when dropdown is focused/opened --
  const [fetchLots, { data: lots }] = useLazyGetMaterialLotsQuery();
  const lotsList = Array.isArray(lots) ? lots : lots?.lots || lots?.items || [];
  const [fetchStyles, { data: stylesData }] = useLazyGetClientStylesQuery();
  const stylesList = Array.isArray(stylesData) ? stylesData : stylesData?.items || [];

  // THE HEADER DATE ALWAYS OPENS ON TODAY (local). It used to be restored from
  // localStorage, so the morning after, the grid opened on YESTERDAY: the
  // past-date view, which showed no draft rows and looked like "the sheet will
  // not generate". Style / article / colour are still remembered below.
  const [workDate, setWorkDate] = useState(() => {
    try { localStorage.removeItem('cs_workDate'); } catch { /* storage blocked */ }
    return localDateStr();
  });

  const [styleId, setStyleId] = useState(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('cs_styleId') || '';
    }
    return '';
  });

  const [colour, setColour] = useState(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('cs_colour') || '';
    }
    return '';
  });

  const [selectedArticle, setSelectedArticle] = useState(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('cs_article') || '';
    }
    return '';
  });

  // Auto-fetch lots & styles on mount so options are available
  useEffect(() => {
    fetchLots();
    fetchStyles({ limit: 200 });
  }, [fetchLots, fetchStyles]);

  // Save changes to localStorage
  useEffect(() => {
    if (typeof window !== 'undefined') {
      if (styleId) localStorage.setItem('cs_styleId', styleId);
      if (colour) localStorage.setItem('cs_colour', colour);
      if (selectedArticle) localStorage.setItem('cs_article', selectedArticle);
    }
  }, [styleId, colour, selectedArticle]);

  // Material spec: fires only when a style is selected
  const [fetchSpec, { data: specData }] = useLazyGetStyleMaterialSpecQuery();

  // When styleId changes, fetch the spec
  useEffect(() => {
    if (styleId) fetchSpec(styleId);
  }, [styleId, fetchSpec]);

  const leatherLines = useMemo(() => {
    const lines = Array.isArray(specData) ? specData : specData?.lines || [];
    return lines.filter(l => l.category === 'LEATHER');
  }, [specData]);

  // Picking a style fills in the rest: article from the style itself, colour
  // from the style's leather spec line. Both stay editable. The ref drops a
  // slow spec response if the user has already switched to another style.
  const latestStyleRef = useRef(styleId);
  const handleStyleChange = async (newStyleId) => {
    latestStyleRef.current = newStyleId;
    setStyleId(newStyleId);
    const style = stylesList.find((s) => (s.id || s.style_id || s.style_code) === newStyleId);
    setSelectedArticle(style?.article || '');
    setColour('');
    if (!newStyleId) return;
    try {
      const spec = await fetchSpec(newStyleId).unwrap();
      if (latestStyleRef.current !== newStyleId) return;
      const lines = Array.isArray(spec) ? spec : spec?.lines || [];
      const leatherColour = lines
        .filter((l) => l.category === 'LEATHER')
        .map((l) => l.colour || l.color)
        .find(Boolean);
      if (leatherColour) setColour(leatherColour);
    } catch {
      // no spec yet — colour stays for a manual pick
    }
  };

  const [generateRows] = useGenerateCuttingRowsMutation();

  // 📡 GET /api/v1/cutting/grid with 50-by-50 sequential batching & 1s delay
  const [fetchCuttingGridBatch] = useLazyGetCuttingGridQuery();
  const [accumulatedGridData, setAccumulatedGridData] = useState({
    rows: [],
    total: 0,
    colours: [],
    present_cutters: []
  });
  const [isFetchingGrid, setIsFetchingGrid] = useState(false);
  const [gridError, setGridError] = useState(null);

  useEffect(() => {
    if (!styleId) {
      setAccumulatedGridData({ rows: [], total: 0, colours: [], present_cutters: [] });
      setIsFetchingGrid(false);
      setGridError(null);
      return;
    }

    let isCancelled = false;

    const fetchAllGridBatches = async () => {
      setIsFetchingGrid(true);
      setGridError(null);
      setAccumulatedGridData({ rows: [], total: 0, colours: [], present_cutters: [] });

      let currentOffset = 0;
      const batchLimit = 50;
      let hasMore = true;

      while (hasMore && !isCancelled) {
        try {
          const res = await fetchCuttingGridBatch({
            style_id: styleId,
            colour: colour || undefined,
            limit: batchLimit,
            offset: currentOffset
          }, false).unwrap();

          if (isCancelled) break;

          const batchRows = Array.isArray(res?.rows) ? res.rows : (Array.isArray(res) ? res : []);
          const totalCount = typeof res?.total === 'number' ? res.total : 0;
          const resHasMore = res?.has_more;

          setAccumulatedGridData(prev => {
            const existingIds = new Set(prev.rows.map(r => r.row_id || r.id));
            const freshRows = batchRows.filter(r => !existingIds.has(r.row_id || r.id));
            return {
              rows: [...prev.rows, ...freshRows],
              total: totalCount || (prev.rows.length + freshRows.length),
              colours: res?.colours || prev.colours || [],
              present_cutters: res?.present_cutters || prev.present_cutters || []
            };
          });

          // Check if more 50-row batches exist
          if (resHasMore !== undefined) {
            hasMore = resHasMore;
          } else if (batchRows.length < batchLimit) {
            hasMore = false;
          } else if (totalCount && (currentOffset + batchRows.length >= totalCount)) {
            hasMore = false;
          }

          if (hasMore && !isCancelled) {
            currentOffset += batchLimit;
            // ⏱ 1-second delay between 50-row batch requests
            await new Promise(resolve => setTimeout(resolve, 1000));
          }
        } catch (err) {
          if (!isCancelled) {
            console.warn('Batch fetch cutting grid error:', err);
            setGridError(err);
          }
          hasMore = false;
        }
      }

      if (!isCancelled) {
        setIsFetchingGrid(false);
      }
    };

    fetchAllGridBatches();

    return () => {
      isCancelled = true;
    };
  }, [styleId, colour, fetchCuttingGridBatch]);

  useEffect(() => {
    if (gridError) {
      console.warn('Backend Grid Error:', gridError);
    }
  }, [gridError]);


  // 📡 GET /api/v1/attendance/today
  const { data: attendanceRes } = useGetAttendanceTodayQuery();
  const presentWorkers = useMemo(() => {
    const raw = Array.isArray(attendanceRes)
      ? attendanceRes
      : (attendanceRes?.roster || attendanceRes?.items || attendanceRes?.employees || attendanceRes?.attendance || []);
    const gridCutters = Array.isArray(accumulatedGridData?.present_cutters) ? accumulatedGridData.present_cutters : [];
    const combined = [...raw, ...gridCutters];

    const uniqueMap = new Map();
    combined.forEach(w => {
      const id = w.employee_id || w.id || w.worker_id || w.employee_code;
      const name = w.employee_name || w.name || w.worker_name || w.cutter_name;
      const code = w.employee_code || w.code || '';
      if (id && name && !uniqueMap.has(String(id))) {
        uniqueMap.set(String(id), { id, name, code });
      }
    });
    return Array.from(uniqueMap.values());
  }, [attendanceRes, accumulatedGridData]);

  // CUTTER NAMES FOR EVERY ROW, not just today's. The grid only names cutters
  // who are checked in today, so a row cut last week by someone absent today
  // came back with a blank name. Look the missing ones up by id (cached).
  const missingCutterIds = useMemo(() => {
    const known = new Set(presentWorkers.map(w => String(w.id)));
    const ids = new Set();
    (accumulatedGridData?.rows || []).forEach(r => {
      const id = r.cutter_employee_id || r.cutter_id;
      if (id && !r.cutter_name && !known.has(String(id))) ids.add(String(id));
    });
    return [...ids].sort();
  }, [accumulatedGridData, presentWorkers]);
  const { data: fetchedNames } = useGetEmployeeNamesQuery(missingCutterIds, { skip: missingCutterIds.length === 0 });
  const nameById = useMemo(() => {
    const map = new Map();
    Object.entries(fetchedNames || {}).forEach(([id, v]) => map.set(String(id), v?.name || ''));
    presentWorkers.forEach(w => map.set(String(w.id), w.name));
    return map;
  }, [fetchedNames, presentWorkers]);

  const isMobile = useIsMobile();
  const [showFinished, setShowFinished] = useState(true);

  // The scroll pane's visible width, as a CSS variable, for the content that
  // must stay in view while the grid scrolls sideways. Written straight to the
  // DOM — no React state, so resizing never re-renders the grid.
  //
  // It observes a ZERO-HEIGHT SENTINEL, not the pane: writing the variable can
  // re-wrap text inside the pane and change the pane's own height, which in the
  // same observer round raises "ResizeObserver loop completed with undelivered
  // notifications" (reported to Better Stack as an uncaught error). The
  // sentinel's size depends only on the pane's width. The write is also
  // deferred a frame and skipped when nothing changed.
  const paneRef = useRef(null);
  const paneWidthSentinelRef = useRef(null);
  useEffect(() => {
    const pane = paneRef.current;
    const sentinel = paneWidthSentinelRef.current;
    if (!pane || !sentinel || typeof ResizeObserver === 'undefined') return;
    let frame = 0;
    let last = -1;
    const apply = () => {
      frame = 0;
      const w = Math.round(sentinel.getBoundingClientRect().width);
      if (w === last) return;
      last = w;
      pane.style.setProperty('--cs-pane-w', `${w}px`);
    };
    apply();
    const ro = new ResizeObserver(() => {
      if (!frame) frame = requestAnimationFrame(apply);
    });
    ro.observe(sentinel);
    return () => {
      ro.disconnect();
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);

  const availableArticles = useMemo(() => {
    const lotArticles = lotsList.map(l => l.article).filter(Boolean);
    const specArticles = leatherLines.map(l => l.article).filter(Boolean);
    const savedArticle = selectedArticle ? [selectedArticle] : [];
    return [...new Set([...specArticles, ...lotArticles, ...savedArticle])];
  }, [leatherLines, lotsList, selectedArticle]);

  const availableColours = useMemo(() => {
    const lotColours = lotsList.flatMap(l => {
      const c = l.colour || l.color || l.colours || l.colors || [];
      return Array.isArray(c) ? c : [c];
    }).filter(Boolean);

    const specColours = leatherLines.map(l => l.colour || l.color).filter(Boolean);
    const gridColours = Array.isArray(accumulatedGridData?.colours) ? accumulatedGridData.colours : (accumulatedGridData?.colour ? [accumulatedGridData.colour] : []);
    const specExtraColours = Array.isArray(specData?.colours) ? specData.colours : [];
    const savedColour = colour ? [colour] : [];

    return [...new Set([...specColours, ...gridColours, ...specExtraColours, ...lotColours, ...savedColour])];
  }, [leatherLines, lotsList, accumulatedGridData, specData, colour]);

  // THE TWO SECTIONS OF THE SHEET (rules in lib/cuttingRowFilter.js, unit-tested):
  //   rows          OPEN work — drafts, editable, in the backend's size order.
  //   finishedRows  EVERY approved / completed row of this style, newest first.
  // The header date filters NEITHER: it used to hide finished rows on any day
  // but the one they were cut / approved, so yesterday's approved work vanished
  // as soon as the header was on today. It now only feeds Generate.
  const { open: rows, finished: finishedRows } = useMemo(
    () => splitCuttingRows(accumulatedGridData?.rows, { article: selectedArticle, colour }),
    [accumulatedGridData, selectedArticle, colour]
  );
  const finishedSummary = useMemo(() => {
    let completed = 0, sheetsCount = 0, dcm = 0;
    finishedRows.forEach(r => {
      if (finishedStage(r).key === 'completed') completed++;
      const t = rowSheetTotals(r);
      sheetsCount += t.count;
      dcm += t.dcm;
    });
    return { completed, approved: finishedRows.length - completed, sheetsCount, dcm: dcm.toFixed(2) };
  }, [finishedRows]);
  const [isLooping, setIsLooping] = useState(false);

  // Size index: row count per size (sorted S → 3XL) and the first row of each
  // size, which carries the scroll anchor the right-hand panel jumps to.
  const { sizeIndex, firstRowOfSize } = useMemo(() => {
    const counts = new Map();
    const first = new Map();
    rows.forEach((r, i) => {
      const s = rowSize(r);
      if (!s) return;
      counts.set(s, (counts.get(s) || 0) + 1);
      if (!first.has(s)) first.set(s, i);
    });
    return {
      sizeIndex: [...counts.entries()]
        .map(([size, count]) => ({ size, count }))
        .sort((a, b) => sizeRank(a.size) - sizeRank(b.size)),
      firstRowOfSize: first,
    };
  }, [rows]);
  const showSizeIndex = sizeIndex.length > 1;
  const jumpTo = (id) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    // "Back to top" is the pane itself: it scrolls inside, so rewind it too.
    if (id === GRID_PANE_ID) el.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Scroll-spy: the size whose divider has most recently passed the upper
  // third of the screen is the one on view — the panel highlights it. Listens
  // in the capture phase so it catches the dashboard's own scroll container.
  const [activeSize, setActiveSize] = useState(null);
  useEffect(() => {
    if (!showSizeIndex) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      const anchors = sizeIndex
        .map(({ size }) => ({ size, el: document.getElementById(sizeAnchorId(size)) }))
        .filter((a) => a.el)
        .map((a) => ({ size: a.size, top: a.el.getBoundingClientRect().top }))
        .sort((a, b) => a.top - b.top);
      if (anchors.length === 0) return;
      const threshold = window.innerHeight * 0.35;
      let current = anchors[0].size;
      for (const a of anchors) {
        if (a.top > threshold) break;
        current = a.size;
      }
      setActiveSize(current);
    };
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(update); };
    document.addEventListener('scroll', onScroll, { capture: true, passive: true });
    window.addEventListener('resize', onScroll);
    frame = requestAnimationFrame(update);
    return () => {
      document.removeEventListener('scroll', onScroll, { capture: true });
      window.removeEventListener('resize', onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [showSizeIndex, sizeIndex]);
  const [reopenTargetRow, setReopenTargetRow] = useState(null);
  const [reopenReasonText, setReopenReasonText] = useState('');
  const [printBarcodeRow, setPrintBarcodeRow] = useState(null);
  const [isMounted, setIsMounted] = useState(false);
  const [reopenRowMutation, { isLoading: isReopeningRow }] = useReopenCuttingRowMutation();

  useEffect(() => {
    setIsMounted(true);
  }, []);

  const handleConfirmReopen = async () => {
    if (!reopenTargetRow) return;
    if (!reopenReasonText.trim()) {
      toast.error('Please enter a reason for reopening');
      return;
    }
    try {
      const rowId = reopenTargetRow.row_id || reopenTargetRow.id;
      const res = await reopenRowMutation({ row_id: rowId, reason: reopenReasonText.trim() }).unwrap();
      updateRowInState(res.row || res);
      toast.success('Row Reopened successfully');
      setReopenTargetRow(null);
      setReopenReasonText('');
    } catch (err) {
      toast.error(apiErrorText(err, 'Failed to reopen row'));
    }
  };

  const handleGenerate = async () => {
    if (!styleId) {
      toast.error('Style ID is required');
      return;
    }

    setIsLooping(true);
    let keepGenerating = true;
    let totalGenerated = 0;

    try {
      const matchingLot = lotsList.find(l => l.article === selectedArticle && (l.colour === colour || l.color === colour));
      const payload = {
        style_id: styleId,
        colour: colour || undefined,
        material_lot_id: matchingLot ? (matchingLot.lot_id || matchingLot.id) : undefined,
        work_date: workDate || undefined,
        allocate: false,
        limit: 10
      };

      let lastMessage = '';
      const allWarnings = [];

      while (keepGenerating) {
        const res = await generateRows(payload).unwrap();

        if (res.message) lastMessage = res.message;
        else if (res.detail) lastMessage = res.detail;

        if (res.rows && Array.isArray(res.rows) && res.rows.length > 0) {
          const freshEmptyRows = res.rows.map(r => ({
            ...r,
            sheets: []
          }));


          // Into the SOURCE list, not just the rendered one. Appending to `rows`
          // only meant the next re-filter (any cell edit, any header change)
          // rebuilt `rows` from the source and the new rows vanished.
          setAccumulatedGridData(prev => {
            const existingIds = new Set(prev.rows.map(r => r.row_id || r.id));
            const uniqueFresh = freshEmptyRows.filter(r => !existingIds.has(r.row_id || r.id));
            return {
              ...prev,
              rows: [...prev.rows, ...uniqueFresh],
              total: (prev.total || prev.rows.length) + uniqueFresh.length,
            };
          });

          const createdThisBatch = res.created || res.rows.length;
          totalGenerated += createdThisBatch;


          if (res.warnings && res.warnings.length > 0) {
            allWarnings.push(...res.warnings);
          }

          // If the backend returns less than what we asked for, it means it's done
          if (createdThisBatch < 10) {
            keepGenerating = false;
          } else {
            // Wait 1 second before requesting the next batch
            await new Promise(resolve => setTimeout(resolve, 1000));
          }
        } else {
          // No more rows created, we are done
          keepGenerating = false;
        }
      }

      // One toast slot — fold any warnings into the final message so they aren't lost
      const warningText = allWarnings.length > 0 ? ` ⚠ ${allWarnings.join(' · ')}` : '';
      if (totalGenerated > 0) {
        toast.success(`Generated a total of ${totalGenerated} rows successfully.${warningText}`);
      } else {
        toast.success(`${lastMessage || 'No new rows to generate.'}${warningText}`);
      }
    } catch (err) {
      console.error('Failed to generate rows:', err);
      const errorMsg =
        (typeof err?.data?.detail === 'string' && err.data.detail) ||
        (Array.isArray(err?.data?.detail) && err.data.detail.map(d => d.msg || d.detail || JSON.stringify(d)).join('; ')) ||
        err?.data?.message ||
        err?.message ||
        'Failed to generate rows';
      toast.error(errorMsg);
    } finally {
      setIsLooping(false);
    }
  };

  // One source of truth: both sections are derived from it, so an approved row
  // moves from OPEN to FINISHED (and a reopened one back) on its own.
  const updateRowInState = useCallback((updatedRow) => {
    setAccumulatedGridData(prev => ({
      ...prev,
      rows: prev.rows.map(r => {
        const rId = r.row_id || r.id;
        const uId = updatedRow.row_id || updatedRow.id;
        return rId === uId ? updatedRow : r;
      })
    }));
  }, []);

  const grandTotalSkins = rows.reduce((sum, r) => sum + (r.sheets?.length || 0), 0);
  const grandTotalSqft = rows.reduce((sum, r) => sum + (r.sheets?.reduce((acc, s) => acc + (parseFloat(s.dcm) || 0), 0) || 0), 0).toFixed(2);

  return (
    <div className="flex flex-col h-full bg-[#f8f9fa] overflow-hidden animate-fade-in text-xs">
      <style>{`
        input[type="number"]::-webkit-inner-spin-button,
        input[type="number"]::-webkit-outer-spin-button {
          -webkit-appearance: none;
          margin: 0;
        }
        input[type="number"] {
          -moz-appearance: textfield;
        }
        tr.excel-row:focus-within {
          background-color: #fefce8 !important;
          box-shadow: inset 0 0 0 2px #c8834a;
          position: relative;
          z-index: 30;
        }
        /* Only the VERTICAL lines blend into the highlight. The table is
           border-separate, so the row's bottom line is a td border too and a
           full border-color here would erase it. */
        tr.excel-row:focus-within td {
          border-right-color: #fefce8;
        }
      `}</style>

      {/* Header & Generator Bar */}
      <div className="flex-none bg-white border-b z-40 shadow-sm relative">
        <div className="px-4 py-3 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-black text-[#1e293b] flex items-center gap-2 tracking-tight">
              <span className="bg-[#c8834a]/10 p-1.5 rounded-lg text-[#c8834a]"><Scissors className="w-4 h-4" /></span>
              PTE Cutting Grid
            </h2>
            <p className="text-[10px] text-slate-400 font-bold mt-1">
              Pick a style — its article and colour fill in automatically. Then press Generate.
            </p>
          </div>

          {/* Phone: 2-column grid, Generate full width. Tablet / PC: one wrapping row. */}
          <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center sm:gap-3 bg-slate-50 p-2 rounded-xl border border-slate-200 shadow-inner">
            {isFetchingGrid && (rows.length + finishedRows.length) > 0 && (
              <div className="col-span-2 flex items-center justify-center gap-1.5 px-3 py-1.5 bg-amber-50 text-amber-800 border border-amber-300 rounded-lg text-[11px] font-bold animate-pulse whitespace-nowrap">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-600" />
                <span>Loading...</span>
              </div>
            )}
            <input
              type="date"
              value={workDate}
              onChange={(e) => setWorkDate(e.target.value)}
              title="Date given to newly generated rows"
              className="w-full sm:w-auto px-3 py-2 bg-white border border-slate-300 rounded-lg font-bold text-slate-800 text-xs outline-none focus:border-[#c8834a] focus:ring-1 focus:ring-[#c8834a] transition-all"
            />
            <select
              value={styleId}
              onChange={(e) => handleStyleChange(e.target.value)}
              onFocus={() => fetchStyles({ limit: 200 })}
              className="px-3 py-2 w-full sm:w-32 bg-white border border-slate-300 rounded-lg font-bold text-slate-800 text-xs outline-none focus:border-[#c8834a] focus:ring-1 focus:ring-[#c8834a] transition-all truncate"
            >
              <option value="">-- Style * --</option>
              {stylesList.map((s, idx) => {
                const sId = s.id || s.style_id || s.style_code;
                const label = s.style_name || s.name || s.style_code || sId;
                return <option key={`style-${sId}-${idx}`} value={sId}>{label}</option>;
              })}
            </select>
            <select
              value={selectedArticle}
              onChange={(e) => setSelectedArticle(e.target.value)}
              onFocus={() => fetchLots({ category: 'leather' })}
              className="px-3 py-2 w-full sm:w-40 bg-white border border-slate-300 rounded-lg font-bold text-slate-800 text-xs outline-none focus:border-[#c8834a] focus:ring-1 focus:ring-[#c8834a] transition-all truncate"
            >
              <option value="">-- Article --</option>
              {availableArticles.map((a, idx) => (
                <option key={`art-${a}-${idx}`} value={a}>
                  {a}
                </option>
              ))}
            </select>
            <select
              value={colour}
              onChange={(e) => setColour(e.target.value)}
              onFocus={() => fetchLots({ category: 'leather' })}
              className="px-3 py-2 w-full sm:w-28 bg-white border border-slate-300 rounded-lg font-bold text-slate-800 text-xs outline-none focus:border-[#c8834a] focus:ring-1 focus:ring-[#c8834a] transition-all"
            >
              <option value="">-- Colour --</option>
              {availableColours.map((c, idx) => (
                <option key={`col-${c}-${idx}`} value={c}>{c}</option>
              ))}
            </select>
            <button
              onClick={handleGenerate}
              disabled={isLooping || !styleId}
              className="col-span-2 flex items-center justify-center gap-2 px-6 py-2.5 sm:py-2 bg-[#1e293b] hover:bg-[#0f172a] text-white rounded-lg font-black text-xs transition-all shadow-sm active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
            >
              {isLooping ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileSpreadsheet className="w-4 h-4" />}
              {isLooping ? 'Generating...' : 'Generate'}
            </button>
          </div>
        </div>
      </div>

      {/* Scroll pane. NO HORIZONTAL PADDING ON IT: Chrome pins sticky columns
          inside a scroll container's padding, but the table itself scrolls to
          the pane's edge — so with p-4 / pr-24 the "pinned" Action and Status
          columns floated in mid-table, covering Total / Dcm with other columns
          peeking out beside them, and drifted as the grid scrolled. The gutter
          is a MARGIN now (outside the scroll area); on desktop the extra right
          margin keeps the size panel off the Action column. Same for the top:
          a padding-top would leave a strip above the sticky header row.

          TABLET / PC: A MAX HEIGHT, so the pane scrolls on both axes INSIDE the
          screen — its sideways scrollbar and the sticky header row are always in
          view. Without it the pane grew to fit every row and its only sideways
          scrollbar sat below the whole finished history. Phones keep the page
          scroll (cards never scroll sideways). */}
      <div
        id={GRID_PANE_ID}
        ref={paneRef}
        className={`flex-1 overflow-auto mx-2 md:mx-4 my-2 md:my-4 md:max-h-[calc(100dvh-8rem)] md:scroll-pt-10 z-0 relative scroll-mt-4 ${showSizeIndex ? 'lg:mr-24' : ''}`}
      >
       {/* zero-height: its width is the pane's visible width (see paneWidthSentinelRef) */}
       <div ref={paneWidthSentinelRef} aria-hidden="true" className="h-0" />
       {/* Desktop: as wide as the grid, so the titles below can stay pinned
           left while it scrolls. Phone: normal flow — cards never scroll sideways. */}
       <div className={isMobile ? 'space-y-3' : 'w-max min-w-full space-y-3'}>
        {styleId && (
          <div
            className={`flex items-center justify-between gap-2 px-1 ${isMobile ? '' : 'sticky left-0'}`}
            style={isMobile ? undefined : PANE_WIDTH_STYLE}
          >
            <h3 className="text-[11px] font-black uppercase tracking-widest text-slate-600">
              Open rows <span className="text-slate-400">({rows.length})</span>
            </h3>
            {rows.length > 0 && (
              <span className="text-[11px] font-black text-slate-500">
                {grandTotalSkins} sheets · <span className="text-[#c8834a]">{grandTotalSqft} dcm</span>
              </span>
            )}
          </div>
        )}

        {isMobile ? (
          <div className="space-y-2.5">
            {isFetchingGrid && rows.length === 0 && finishedRows.length === 0 ? (
              <div className="p-8 text-center text-slate-500 font-bold bg-white rounded-xl border border-slate-200 flex items-center justify-center gap-2">
                <Loader2 className="w-5 h-5 animate-spin text-[#c8834a]" /> Loading cutting grid...
              </div>
            ) : rows.length === 0 ? (
              <div className="p-6 text-center text-slate-400 font-bold bg-white rounded-xl border border-dashed border-slate-300">
                {finishedRows.length > 0
                  ? 'No open rows — everything below is approved or completed. Press Generate if new pieces arrived.'
                  : 'No rows found for this selection. Press Generate to create new rows.'}
              </div>
            ) : (
              rows.map((row, index) => (
                <CuttingRowCard
                  key={row.row_id || row.id || index}
                  sNo={index + 1}
                  row={row}
                  updateRowInState={updateRowInState}
                  stylesList={stylesList}
                  presentWorkers={presentWorkers}
                  nameById={nameById}
                  onOpenReopenModal={setReopenTargetRow}
                  onApproveSuccess={setPrintBarcodeRow}
                  workDate={workDate}
                />
              ))
            )}
          </div>
        ) : (
        <div className="w-max min-w-full bg-white rounded-lg shadow-sm ring-1 ring-slate-300">
          {/* Frame is a ring (box-shadow): a 1px border took layout space and
              nudged the pinned columns at the very end of the scroll.
              border-separate + spacing 0, NOT border-collapse: collapsed borders
              are painted by the table and scroll away from pinned (sticky) cells,
              leaving a see-through seam beside S.No / Date. Separate borders are
              painted by each cell and move with it — so row lines live on the
              cells ([&>td]:border-b), since separate mode ignores <tr> borders. */}
          <table className="table-fixed text-left border-separate border-spacing-0 whitespace-nowrap" style={GRID_TABLE_STYLE}>
            <GridColGroup />
            <thead>
              <tr className="bg-[#475569] text-white uppercase font-black tracking-wider">
                {/* Header row sticks to the top of the pane. Layers inside the
                    pane: body cells < pinned body cells (10 / 20) < a focused
                    row (30) < header (40) < pinned header corners (50). Every
                    th carries its own background — a sticky cell leaves the
                    row's background behind when it moves. */}
                <th className="p-2 sticky left-0 top-0 z-50 bg-[#334155] border-l border-r border-slate-400 text-center">S.No</th>
                <th className="p-2 sticky top-0 z-50 bg-[#334155] border-r border-slate-400 text-center" style={PIN_DATE_STYLE}>DATE</th>
                <th className="p-2 sticky top-0 z-40 bg-[#475569] border-r border-slate-400 text-center">Style</th>
                <th className="p-2 sticky top-0 z-40 bg-[#475569] border-r border-slate-400 text-center">Article</th>
                <th className="p-2 sticky top-0 z-40 bg-[#475569] border-r border-slate-400 text-center">Colour</th>
                <th className="p-2 sticky top-0 z-40 bg-[#475569] border-r border-slate-400 text-center">Name</th>
                <th className="p-2 sticky top-0 z-40 bg-[#475569] border-r border-slate-400 text-center">Size</th>
                <th className="p-2 sticky top-0 z-40 bg-[#475569] border-r border-slate-400 text-center">R.C.NO</th>
                {Array.from({ length: SHEET_COLUMNS }).map((_, i) => (
                  <th key={i} className="p-1 sticky top-0 z-40 text-center border-r border-slate-400 bg-[#64748b]">{i + 1}</th>
                ))}
                <th className="p-2 sticky top-0 z-40 text-center border-r border-slate-400 bg-[#334155]">Total</th>
                <th className="p-2 sticky top-0 z-40 text-center border-r border-slate-400 bg-[#334155]">Dcm</th>
                <th className="p-2 text-center sticky right-0 top-0 z-50 bg-[#334155] border-r border-slate-400 shadow-[-4px_0_10px_rgba(0,0,0,0.1)]">Action</th>
              </tr>
            </thead>
            <tbody>
              {isFetchingGrid && rows.length === 0 ? (
                <tr>
                  <td colSpan={28} className="p-0 text-slate-500 font-bold bg-slate-50">
                    <div className="sticky left-0 p-12 flex items-center justify-center gap-2" style={PANE_WIDTH_STYLE}>
                      <Loader2 className="w-5 h-5 animate-spin text-[#c8834a]" />
                      <span>Loading cutting grid...</span>
                    </div>
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={28} className="p-0 text-slate-400 font-bold bg-slate-50">
                    <div className="sticky left-0 p-12 text-center whitespace-normal" style={PANE_WIDTH_STYLE}>
                      {finishedRows.length > 0
                        ? 'No open rows — everything below is approved or completed. Click Generate if new pieces arrived.'
                        : 'No rows found for this selection. Click Generate to create new rows.'}
                    </div>
                  </td>
                </tr>
              ) : (

                rows.map((row, index) => {
                  const curSize = rowSize(row);
                  // Divider before every size group (the first one too) — it is
                  // also the jump target for the size panel on its first occurrence
                  const isNewSizeGroup = curSize && (index === 0 || curSize !== rowSize(rows[index - 1]));
                  const isAnchor = firstRowOfSize.get(curSize) === index;

                  return (
                    <React.Fragment key={row.row_id || row.id || index}>
                      {isNewSizeGroup && (
                        <tr id={isAnchor ? sizeAnchorId(curSize) : undefined} className="bg-slate-200/80 scroll-mt-4">
                          <td colSpan={28} className="p-0 border-y-2 border-slate-300 text-left font-black text-[11px] text-slate-600 bg-slate-200/70 tracking-widest uppercase">
                            {/* pinned left so the size label stays readable while scrolled sideways */}
                            <span className="sticky left-0 inline-block py-1.5 px-4">── Size: {curSize} ──</span>
                          </td>
                        </tr>
                      )}
                      <CuttingSheetRow
                        index={index}
                        sNo={index + 1}
                        row={row}
                        updateRowInState={updateRowInState}
                        stylesList={stylesList}
                        presentWorkers={presentWorkers}
                        nameById={nameById}
                        onOpenReopenModal={setReopenTargetRow}
                        onApproveSuccess={setPrintBarcodeRow}
                        workDate={workDate}
                      />
                    </React.Fragment>
                  );
                })
              )}
            </tbody>
            {rows.length > 0 && (
              <tfoot>
                <tr className="bg-[#475569] text-white font-black">
                  <td colSpan={25} className="p-2 text-right border-l border-r border-slate-500 tracking-widest text-[13px]">
                    GRAND TOTAL
                  </td>

                  <td className="py-2 px-1 text-center tabular-nums border-r border-slate-500 bg-[#334155] text-emerald-400 text-sm">
                    {grandTotalSkins}
                  </td>
                  <td className="py-2 px-1 text-center tabular-nums border-r border-slate-500 bg-[#334155] text-emerald-400 text-sm">
                    {grandTotalSqft}
                  </td>
                  <td className="p-2 bg-[#334155] sticky right-0 z-20 border-r border-slate-400 shadow-[-4px_0_10px_rgba(0,0,0,0.1)]"></td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
        )}

        {/* FINISHED ROWS — every approved / completed row of this style, newest
            first, whatever the header date. Read-only; approved ones can be
            reopened, any can reprint its label. */}
        {styleId && finishedRows.length > 0 && (
          <section aria-label="Finished cutting rows" className="space-y-2 pt-2">
            <div
              className={`flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-1 ${isMobile ? '' : 'sticky left-0'}`}
              style={isMobile ? undefined : PANE_WIDTH_STYLE}
            >
              <button
                type="button"
                onClick={() => setShowFinished(v => !v)}
                aria-expanded={showFinished}
                className="flex items-center gap-2 text-left cursor-pointer"
              >
                <span className="bg-emerald-100 text-emerald-700 p-1 rounded-md"><History className="w-3.5 h-3.5" /></span>
                <span className="text-[11px] font-black uppercase tracking-widest text-slate-600">
                  Finished rows <span className="text-slate-400">({finishedRows.length})</span>
                </span>
                {showFinished ? <ChevronUp className="w-4 h-4 text-slate-400" /> : <ChevronDown className="w-4 h-4 text-slate-400" />}
              </button>
              <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-black uppercase tracking-wider">
                <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-300">{finishedSummary.completed} completed</span>
                <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-300">{finishedSummary.approved} approved</span>
                <span className="px-2 py-0.5 rounded-full bg-white text-slate-600 border border-slate-300 normal-case tracking-normal">
                  {finishedSummary.sheetsCount} sheets · {finishedSummary.dcm} dcm
                </span>
              </div>
            </div>

            {showFinished && (isMobile ? (
              <div className="space-y-2.5">
                {finishedRows.map((row, index) => (
                  <FinishedRowCard
                    key={row.row_id || row.id || index}
                    sNo={index + 1}
                    row={row}
                    stylesList={stylesList}
                    nameById={nameById}
                    onReopen={setReopenTargetRow}
                    onPrint={setPrintBarcodeRow}
                  />
                ))}
              </div>
            ) : (
              <div className="w-max min-w-full bg-white rounded-lg shadow-sm ring-1 ring-emerald-300">
                <table className="table-fixed text-left border-separate border-spacing-0 whitespace-nowrap" style={GRID_TABLE_STYLE}>
                  <GridColGroup />
                  <thead>
                    <tr className="bg-[#166534] text-white uppercase font-black tracking-wider">
                      {/* Same layers and sticky header as the open grid. */}
                      <th className="p-2 sticky left-0 top-0 z-50 bg-[#14532d] border-l border-r border-emerald-800 text-center">S.No</th>
                      <th className="p-2 sticky top-0 z-50 bg-[#14532d] border-r border-emerald-800 text-center" style={PIN_DATE_STYLE}>DATE</th>
                      <th className="p-2 sticky top-0 z-40 bg-[#166534] border-r border-emerald-800 text-center">Style</th>
                      <th className="p-2 sticky top-0 z-40 bg-[#166534] border-r border-emerald-800 text-center">Article</th>
                      <th className="p-2 sticky top-0 z-40 bg-[#166534] border-r border-emerald-800 text-center">Colour</th>
                      <th className="p-2 sticky top-0 z-40 bg-[#166534] border-r border-emerald-800 text-center">Name</th>
                      <th className="p-2 sticky top-0 z-40 bg-[#166534] border-r border-emerald-800 text-center">Size</th>
                      <th className="p-2 sticky top-0 z-40 bg-[#166534] border-r border-emerald-800 text-center">R.C.NO</th>
                      {Array.from({ length: SHEET_COLUMNS }).map((_, i) => (
                        <th key={i} className="p-1 sticky top-0 z-40 text-center border-r border-emerald-800 bg-[#15803d]">{i + 1}</th>
                      ))}
                      <th className="p-2 sticky top-0 z-40 text-center border-r border-emerald-800 bg-[#14532d]">Total</th>
                      <th className="p-2 sticky top-0 z-40 text-center border-r border-emerald-800 bg-[#14532d]">Dcm</th>
                      <th className="p-2 text-center sticky right-0 top-0 z-50 bg-[#14532d] border-r border-emerald-800 shadow-[-4px_0_10px_rgba(0,0,0,0.1)]">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {finishedRows.map((row, index) => (
                      <FinishedRowTr
                        key={row.row_id || row.id || index}
                        sNo={index + 1}
                        row={row}
                        stylesList={stylesList}
                        nameById={nameById}
                        onReopen={setReopenTargetRow}
                        onPrint={setPrintBarcodeRow}
                      />
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="bg-[#166534] text-white font-black">
                      <td colSpan={25} className="p-2 text-right border-l border-r border-emerald-800 tracking-widest text-[13px]">
                        FINISHED TOTAL
                      </td>
                      <td className="py-2 px-1 text-center tabular-nums border-r border-emerald-800 bg-[#14532d] text-emerald-200 text-sm">{finishedSummary.sheetsCount}</td>
                      <td className="py-2 px-1 text-center tabular-nums border-r border-emerald-800 bg-[#14532d] text-emerald-200 text-sm">{finishedSummary.dcm}</td>
                      <td className="p-2 bg-[#14532d] sticky right-0 z-20 border-r border-emerald-800 shadow-[-4px_0_10px_rgba(0,0,0,0.1)]"></td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            ))}
          </section>
        )}
       </div>
      </div>

      {/* Size index — fixed to the screen's right edge (portalled so the grid's
          overflow-hidden wrapper can't clip it); click a size to jump to it */}
      {isMounted && showSizeIndex && createPortal(
        <nav
          aria-label="Jump to size"
          className="hidden lg:flex fixed right-3 top-1/2 -translate-y-1/2 z-40 flex-col items-center gap-1 p-1.5 rounded-2xl bg-white/95 backdrop-blur border shadow-lg max-h-[80vh] overflow-y-auto"
          style={{ borderColor: 'rgba(200,131,74,0.3)' }}
        >
          <button
            type="button"
            onClick={() => jumpTo('cs-grid-top')}
            title="Back to top"
            className="w-14 py-1.5 rounded-xl flex items-center justify-center transition-colors hover:bg-[#faf6f0] cursor-pointer"
            style={{ color: '#9a7a5a' }}
          >
            <ArrowUp className="w-4 h-4" />
          </button>
          <span className="text-[9px] font-black uppercase tracking-wider pb-0.5" style={{ color: '#9a7a5a' }}>Size</span>
          {sizeIndex.map(({ size, count }) => {
            const isActive = activeSize === size;
            return (
              <button
                key={size}
                type="button"
                onClick={() => { setActiveSize(size); jumpTo(sizeAnchorId(size)); }}
                title={`Jump to ${size} — ${count} row(s)`}
                aria-current={isActive ? 'true' : undefined}
                className={`w-14 py-1.5 rounded-xl border transition-all active:scale-95 cursor-pointer ${isActive ? 'shadow-md' : 'hover:bg-[#faf6f0] hover:border-[#c8834a]'}`}
                style={isActive
                  ? { background: '#c8834a', borderColor: '#c8834a' }
                  : { borderColor: 'rgba(200,131,74,0.15)' }}
              >
                <span className="block text-xs font-black" style={{ color: isActive ? '#ffffff' : '#2d1f0e' }}>{size}</span>
                <span className="block text-[9px] font-bold" style={{ color: isActive ? 'rgba(255,255,255,0.85)' : '#9a7a5a' }}>{count}</span>
              </button>
            );
          })}
        </nav>,
        document.body
      )}

      {/* Modern Responsive Reopen Modal using createPortal */}
      {isMounted && reopenTargetRow && createPortal(
        <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-900/60 backdrop-blur-sm animate-fade-in p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-md p-6 space-y-4">
            <div className="flex items-center justify-between border-b pb-3 border-slate-100">
              <h3 className="text-sm font-black text-slate-800 uppercase tracking-wider flex items-center gap-2">
                <LockOpen className="w-4 h-4 text-amber-600" /> Reopen Cutting Row #{reopenTargetRow.sNo}
              </h3>
              <button
                onClick={() => { setReopenTargetRow(null); setReopenReasonText(''); }}
                className="w-7 h-7 flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 font-bold transition-colors"
              >
                ✕
              </button>
            </div>
            <div>
              <label className="text-[11px] font-black text-slate-600 uppercase tracking-wider block mb-1.5">
                Reason for Reopening *
              </label>
              <textarea
                value={reopenReasonText}
                onChange={(e) => setReopenReasonText(e.target.value)}
                placeholder="e.g. Need to adjust sheet DCM or correct worker assignment"
                className="w-full h-24 p-3 text-xs font-semibold bg-slate-50 border border-slate-300 rounded-xl outline-none focus:ring-2 focus:ring-[#c8834a] focus:bg-white transition-all resize-none"
                autoFocus
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                onClick={() => { setReopenTargetRow(null); setReopenReasonText(''); }}
                className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 bg-slate-100 hover:bg-slate-200 transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={handleConfirmReopen}
                disabled={isReopeningRow}
                className="px-4 py-2 rounded-xl text-xs font-bold text-white bg-amber-600 hover:bg-amber-700 transition-colors flex items-center gap-1.5 shadow-sm disabled:opacity-50 cursor-pointer"
              >
                {isReopeningRow ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <LockOpen className="w-3.5 h-3.5" />}
                Confirm Reopen
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Piece Code Barcode Print Modal using createPortal */}
      {isMounted && printBarcodeRow && (
        <CuttingBarcodePrintModal
          rowData={printBarcodeRow}
          stylesList={stylesList}
          cancelling={isReopeningRow}
          onClose={() => setPrintBarcodeRow(null)}
          onCancel={async () => {
            if (printBarcodeRow?._fromApprove) {
              const rowId = printBarcodeRow.row_id || printBarcodeRow.id;
              try {
                const res = await reopenRowMutation({ row_id: rowId, reason: 'Print cancelled' }).unwrap();
                updateRowInState(res.row || res);
              } catch (err) {
                toast.error(apiErrorText(err, 'Failed to revert approval'));
              }
            }
            setPrintBarcodeRow(null);
          }}
        />
      )}

      {/* Floating UI Toast Container */}
      {isMounted && <GlobalToastContainer />}
    </div>
  );
}


// ═══════════════════════════════════════════════════════════════ open rows
// The editing logic of ONE open row, shared by the PC table row
// (CuttingSheetRow) and the phone card (CuttingRowCard) so the two can never
// disagree about how a cell is saved, cleared or approved.
function useCuttingRowEditor({ sNo, row, updateRowInState, presentWorkers = [], onOpenReopenModal, onApproveSuccess, workDate }) {
  const toast = useLoggerToast();
  const [createSheet] = useCreateCuttingSheetMutation();
  const [updateSheet] = useUpdateCuttingSheetMutation();
  const [deleteSheet] = useDeleteCuttingSheetMutation();
  const [updateRowMutation] = useUpdateCuttingRowMutation();
  const [assignCutters] = useAssignCuttingCuttersMutation();
  const [approveRow, { isLoading: isApproving }] = useApproveCuttingRowMutation();
  // const [reopenRow, { isLoading: isReopening }] = useReopenCuttingRowMutation();
  // const [fetchSheetDetail] = useLazyGetCuttingSheetQuery();

  const [localCells, setLocalCells] = useState({});
  const [loadingCells, setLoadingCells] = useState({});
  const cellRefs = useRef([]);
  const [rcNo, setRcNo] = useState(row.rc_no || row.rc_number || '');
  const [sizeVal, setSizeVal] = useState(row.size || row.size_name || '');

  const isLocked = isFinishedRow(row);

  // THE DATE CELL SHOWS WHAT IS STORED — the day this garment is/was cut (the
  // Excel's DATE column; it is printed on the sheet and not used by payroll —
  // the production log carries its own work_date). It used to DISPLAY today for
  // any older draft while the row still held the old day, and the first blur
  // then silently PATCHed today over it.
  const storedRowDate = String(row.work_date || row.date || '').slice(0, 10);
  const [dateVal, setDateVal] = useState(storedRowDate || workDate || localDateStr());

  useEffect(() => {
    setDateVal(storedRowDate || workDate || localDateStr());
  }, [storedRowDate, workDate]);

  useEffect(() => {
    setRcNo(row.rc_no || row.rc_number || '');
  }, [row.rc_no, row.rc_number]);

  useEffect(() => {
    setSizeVal(row.size || row.size_name || '');
  }, [row.size, row.size_name]);

  const sheets = row.sheets || [];

  const handleCellBlur = async (sheetIndex, value) => {
    const numValue = parseFloat(value);
    const existingSheet = sheets[sheetIndex];

    // 1. Value removed / cleared from an existing cell = the cutter HANDED THE
    //    HIDE BACK → DELETE it off the row (it returns to the shelf). This used to
    //    send PATCH with an empty body, which the backend rejects (dcm is
    //    required), so clearing a cell always failed with "Failed to clear sheet".
    if (!value || isNaN(numValue) || numValue <= 0) {
      if (!existingSheet) {
        setLocalCells(prev => { const n = { ...prev }; delete n[sheetIndex]; return n; });
        return;
      }
      await handleDeleteSheet(sheetIndex, existingSheet);
      return;
    }

    if (existingSheet && existingSheet.dcm === numValue) return; // No change

    // 2. Value entered / updated in cell: PATCH with { dcm: numValue }
    setLoadingCells(prev => ({ ...prev, [sheetIndex]: true }));
    try {
      const lotId = row.material_lot_id || row.lot_id || row.lot?.lot_id || row.lot?.id || (typeof row.lot === 'string' ? row.lot : undefined) || (existingSheet && (existingSheet.material_lot_id || existingSheet.lot_id));
      const sheetCode = (existingSheet && (existingSheet.code || existingSheet.sheet_code)) || row.sheet_code || (row.barcode ? `${row.barcode}-S${String(sheetIndex + 1).padStart(2, '0')}` : undefined);

      if (existingSheet) {
        const sheetId = existingSheet.id || existingSheet.sheet_id;
        const res = await updateSheet({
          row_id: row.row_id || row.id,
          sheet_id: sheetId,
          payload: { dcm: numValue }
        }).unwrap();
        updateRowInState(res.row || res);
        toast.success(`Sheet updated: ${numValue} dcm`);
      } else {
        const sheetPayload = {
          dcm: numValue,
        };
        if (lotId) sheetPayload.material_lot_id = lotId;
        if (sheetCode) sheetPayload.sheet_code = sheetCode;

        const res = await createSheet({ row_id: row.row_id || row.id, payload: sheetPayload }).unwrap();
        updateRowInState(res.row || res);
        toast.success(`Sheet created: ${numValue} dcm`);
      }
    } catch (err) {
      const errorMsg =
        (typeof err?.data?.detail === 'string' && err.data.detail) ||
        (Array.isArray(err?.data?.detail) && err.data.detail.map(d => d.msg || d.detail || JSON.stringify(d)).join('; ')) ||
        err?.data?.message ||
        err?.message ||
        'Failed to save sheet';
      toast.error(errorMsg);
      setLocalCells(prev => ({ ...prev, [sheetIndex]: existingSheet ? existingSheet.dcm : '' }));
    } finally {
      setLoadingCells(prev => ({ ...prev, [sheetIndex]: false }));
    }
  };

  // Keyboard cell navigation across all row cells (Date, Article, Colour, Cutter, Size, RC No, Sheets 1..17):
  // Enter / ArrowRight -> next cell, ArrowLeft / Shift+Tab -> previous cell, ArrowUp / ArrowDown -> same column in adjacent row
  const handleCellKeyDown = (e, sheetIndex = null) => {
    const isBackward = e.key === 'ArrowLeft' || (e.key === 'Tab' && e.shiftKey);
    const isForward = e.key === 'Enter' || e.key === 'ArrowRight';
    const isSelect = e.currentTarget.tagName === 'SELECT';
    const isVertical = !isSelect && (e.key === 'ArrowUp' || e.key === 'ArrowDown');

    if (!isForward && !isBackward && !isVertical) return;
    e.preventDefault();

    const tr = e.currentTarget.closest('tr');
    if (tr) {
      if (isForward || isBackward) {
        const fields = Array.from(tr.querySelectorAll('input:not(:disabled), select:not(:disabled)'));
        const idx = fields.indexOf(e.currentTarget);
        const target = isForward ? fields[idx + 1] : fields[idx - 1];
        if (target) {
          target.focus();
          target.select?.();
        } else {
          e.currentTarget.blur();
        }
        return;
      }

      // ArrowUp / ArrowDown: move to the same column in the previous/next row
      const colIdx = e.currentTarget.closest('td')?.cellIndex;
      if (colIdx == null) return;
      let sibling = e.key === 'ArrowUp' ? tr.previousElementSibling : tr.nextElementSibling;
      while (sibling) {
        const target = sibling.cells?.[colIdx]?.querySelector('input:not(:disabled), select:not(:disabled)');
        if (target) {
          target.focus();
          target.select?.();
          return;
        }
        sibling = e.key === 'ArrowUp' ? sibling.previousElementSibling : sibling.nextElementSibling;
      }
      return;
    }

    // Phone card layout fallback (no <tr>)
    if (sheetIndex == null) return;
    const target = isForward ? cellRefs.current[sheetIndex + 1] : isBackward ? cellRefs.current[sheetIndex - 1] : null;
    if (target && !target.disabled) {
      target.focus();
      target.select?.();
    } else if (isForward || isBackward) {
      e.currentTarget.blur();
    }
  };

  const handleDeleteSheet = async (sheetIndex, existingSheet) => {
    if (!existingSheet || isLocked) return;
    const sheetId = existingSheet.id || existingSheet.sheet_id;
    if (!sheetId) return;

    setLoadingCells(prev => ({ ...prev, [sheetIndex]: true }));
    try {
      const res = await deleteSheet({
        row_id: row.row_id || row.id,
        sheet_id: sheetId
      }).unwrap();
      updateRowInState(res.row || res);
      setLocalCells(prev => {
        const next = { ...prev };
        delete next[sheetIndex];
        return next;
      });
      toast.success('Sheet deleted');
    } catch (err) {
      toast.error(apiErrorText(err, 'Failed to delete sheet'));
      // Put the hide's value back in the cell — it is still on the row.
      setLocalCells(prev => ({ ...prev, [sheetIndex]: existingSheet.dcm }));
    } finally {
      setLoadingCells(prev => ({ ...prev, [sheetIndex]: false }));
    }
  };

  const handleRowCellBlur = async (field, value) => {
    if (isLocked) return;
    const trimmed = value.trim();
    const current = field === 'work_date' ? storedRowDate : (row[field] || '');
    if (trimmed === current) return; // No change
    // An emptied date input is not "clear the date" — the backend ignores null
    // on PATCH anyway. Put the stored value back instead of sending "".
    if (field === 'work_date' && !trimmed) {
      setDateVal(storedRowDate || workDate || localDateStr());
      return;
    }

    try {
      const payload = { [field]: trimmed };
      if (field === 'rc_no') {
        payload.rc_number = trimmed;
        payload.rc_no = trimmed;
      }
      const res = await updateRowMutation({ row_id: row.row_id || row.id, payload }).unwrap();
      updateRowInState(res.row || res);
      toast.success(`${field.toUpperCase()} updated`);
    } catch (err) {
      toast.error(apiErrorText(err, `Failed to update ${field}`));
      // Show what is actually saved, not the rejected edit.
      if (field === 'work_date') setDateVal(storedRowDate || workDate || localDateStr());
      if (field === 'rc_no') setRcNo(row.rc_no || row.rc_number || '');
      if (field === 'size') setSizeVal(row.size || row.size_name || '');
    }
  };

  const handleApprove = async () => {
    const effectiveRc = (rcNo || '').trim();
    if (!effectiveRc) {
      toast.error('⚠️ R.C NO is required before approving row.');
      return;
    }

    const workerId = row.cutter_employee_id || row.cutter_id;
    const isWorkerValid = workerId && presentWorkers.some(w => String(w.id) === String(workerId));

    if (!workerId || !isWorkerValid) {
      toast.error('⚠️ Worker Name is required before approving row.');
      return;
    }

    try {
      const rowId = row.row_id || row.id;

      // Automatically save un-saved RC No or Size first
      const trimmedRc = (rcNo || '').trim();
      const trimmedSize = (sizeVal || '').trim();
      const currentRc = (row.rc_no || row.rc_number || '').trim();
      const currentSize = (row.size || row.size_name || '').trim();

      if (trimmedRc !== currentRc || trimmedSize !== currentSize) {
        const patchPayload = {};
        if (trimmedRc !== currentRc) {
          patchPayload.rc_no = trimmedRc;
          patchPayload.rc_number = trimmedRc;
        }
        if (trimmedSize !== currentSize) {
          patchPayload.size = trimmedSize;
        }
        await updateRowMutation({ row_id: rowId, payload: patchPayload }).unwrap();
      }

      const res = await approveRow(rowId).unwrap();
      const updatedRow = res.row || res;
      updateRowInState(updatedRow);
      toast.success(res.message || 'Row Approved successfully');

      if (onApproveSuccess) {
        onApproveSuccess({
          ...row,
          ...updatedRow,
          rc_no: effectiveRc,
          sNo,
          _fromApprove: true,
        });
      }
    } catch (err) {
      const errorMsg =
        (typeof err?.data?.detail === 'string' && err.data.detail) ||
        (Array.isArray(err?.data?.detail) && err.data.detail.map(d => d.msg || d.detail || JSON.stringify(d)).join('; ')) ||
        err?.data?.message ||
        err?.message ||
        'Failed to approve row';
      toast.error(errorMsg);
    }
  };

  const handleReopen = () => {
    if (onOpenReopenModal) {
      onOpenReopenModal({ ...row, sNo });
    }
  };

  const handleWorkerChange = async (selectedId) => {
    const rowId = row.row_id || row.id;
    try {
      if (!selectedId) {
        // "-- Select --" = take the cutter OFF. PATCH would send "" (not
        // a UUID → 422); the assign endpoint clears on an explicit null.
        const res = await assignCutters([{ row_id: rowId, cutter_employee_id: null }]).unwrap();
        if (res?.rejected?.length) throw { data: { detail: res.rejected[0].reason } };
        const cleared = (res?.rows || [])[0];
        if (cleared) updateRowInState(cleared);
        toast.success('Worker removed');
        return;
      }
      const res = await updateRowMutation({ row_id: rowId, payload: { cutter_employee_id: selectedId } }).unwrap();
      updateRowInState(res.row || res);
      toast.success('Worker assigned');
    } catch (err) {
      toast.error(apiErrorText(err, 'Failed to assign worker'));
    }
  };

  const totalSkins = sheets.length;
  const totalSqft = sheets.reduce((acc, curr) => acc + (parseFloat(curr.dcm) || 0), 0).toFixed(2);

  return {
    isLocked, dateVal, setDateVal, rcNo, setRcNo, sizeVal, setSizeVal, sheets,
    localCells, setLocalCells, loadingCells, cellRefs,
    handleCellBlur, handleCellKeyDown, handleDeleteSheet, handleRowCellBlur,
    handleWorkerChange, handleApprove, isApproving, handleReopen,
    totalSkins, totalSqft,
  };
}

// The worker <select> offers today's present cutters. If the row's cutter is
// not checked in today, keep them as an option (marked absent) instead of the
// select silently showing "-- Select --" as if nobody had been assigned.
function WorkerOptions({ row, presentWorkers, nameById }) {
  const currentId = row.cutter_employee_id || row.cutter_id;
  const isPresent = currentId && presentWorkers.some(w => String(w.id) === String(currentId));
  const absentName = currentId && !isPresent ? resolveCutterName(row, nameById) : '';
  return (
    <>
      <option value="">-- Select --</option>
      {currentId && !isPresent && (
        <option value={currentId}>{absentName || 'Assigned cutter'} (not in today)</option>
      )}
      {presentWorkers.map((w) => (
        <option key={w.id} value={w.id}>
          {w.name} {w.code ? `(${w.code})` : ''}
        </option>
      ))}
    </>
  );
}

const CuttingSheetRow = React.memo(({ sNo, row, updateRowInState, stylesList, presentWorkers = [], nameById, onOpenReopenModal, onApproveSuccess, workDate }) => {
  const {
    isLocked, dateVal, setDateVal, rcNo, setRcNo, sizeVal, setSizeVal, sheets,
    localCells, setLocalCells, loadingCells, cellRefs,
    handleCellBlur, handleCellKeyDown, handleDeleteSheet, handleRowCellBlur,
    handleWorkerChange, handleApprove, isApproving, handleReopen,
    totalSkins, totalSqft,
  } = useCuttingRowEditor({ sNo, row, updateRowInState, presentWorkers, onOpenReopenModal, onApproveSuccess, workDate });

  const cellInputClass = "w-full h-9 text-center font-bold text-slate-800 bg-transparent outline-none focus:bg-white focus:ring-1 focus:ring-slate-300 transition-all";

  // Row lines on the cells ([&>td]:…): the table is border-separate (see the
  // open grid's comment), where a <tr>'s own border is never drawn.
  let rowClass = "excel-row transition-colors [&>td]:border-b [&>td]:border-b-slate-200 group relative bg-white hover:bg-slate-50";
  if (row.status === 'APPROVED' || row.status === 'ISSUED' || row.status === 'LOGGED') {
    rowClass = "excel-row bg-emerald-50 hover:bg-emerald-100 [&>td]:border-b [&>td]:border-b-emerald-200 group relative";
  }

  const matchingStyle = stylesList?.find(s => s.id === row.style_id || s.style_id === row.style_id || s.style_code === row.style_id);
  const displayStyleName = row.style_name || matchingStyle?.style_name || matchingStyle?.name || matchingStyle?.style_code || row.style_id || '';

  return (
    <tr className={rowClass}>
      <td className="p-0 sticky left-0 z-10 border-l border-r border-slate-300 bg-slate-100 group-focus-within:bg-yellow-100 text-center font-bold text-slate-500">
        <span>{sNo}</span>
      </td>
      <td className="p-0 sticky z-10 border-r border-slate-300 bg-white group-focus-within:bg-[#fefce8]" style={PIN_DATE_STYLE}>
        <input
          type="date"
          value={dateVal}
          disabled={isLocked}
          onChange={(e) => setDateVal(e.target.value)}
          onKeyDown={(e) => handleCellKeyDown(e)}
          onBlur={(e) => handleRowCellBlur('work_date', e.target.value)}
          className="w-full h-9 px-1 text-center font-bold text-slate-700 bg-transparent outline-none focus:bg-white focus:ring-1 focus:ring-slate-300"
        />
      </td>
      <td className="p-2 border-r border-slate-300 bg-[#dcfce7]/30 text-center font-bold text-[#166534] truncate" title={displayStyleName}>
        {displayStyleName}
      </td>

      <td className="p-0 border-r border-slate-300 bg-[#dcfce7]/30">
        <input
          type="text"
          defaultValue={row.article || ''}
          disabled={isLocked}
          onKeyDown={(e) => handleCellKeyDown(e)}
          onBlur={(e) => handleRowCellBlur('article', e.target.value)}
          className="w-full h-9 text-center font-bold text-[#166534] bg-transparent outline-none focus:bg-white focus:ring-1 focus:ring-slate-300"
        />
      </td>
      <td className="p-0 border-r border-slate-300 bg-[#dcfce7]/30">
        <input
          type="text"
          defaultValue={row.colour || ''}
          disabled={isLocked}
          onKeyDown={(e) => handleCellKeyDown(e)}
          onBlur={(e) => handleRowCellBlur('colour', e.target.value)}
          className="w-full h-9 text-center font-bold text-[#166534] bg-transparent outline-none focus:bg-white focus:ring-1 focus:ring-slate-300"
        />
      </td>
      <td className="p-0 border-r border-slate-300 bg-[#f8fafc]">
        <select
          value={row.cutter_employee_id || row.cutter_id || ''}
          disabled={isLocked}
          onKeyDown={(e) => handleCellKeyDown(e)}
          onChange={(e) => handleWorkerChange(e.target.value)}
          className="w-full h-9 px-1 text-center font-bold text-slate-800 bg-transparent outline-none focus:bg-white focus:ring-1 focus:ring-slate-300 transition-all text-xs cursor-pointer"
        >
          <WorkerOptions row={row} presentWorkers={presentWorkers} nameById={nameById} />
        </select>
      </td>
      <td className="p-0 border-r border-slate-300 bg-white">
        <input
          type="text"
          value={sizeVal}
          onChange={(e) => setSizeVal(e.target.value)}
          disabled={isLocked}
          onKeyDown={(e) => handleCellKeyDown(e)}
          onBlur={(e) => handleRowCellBlur('size', e.target.value)}
          className="w-full h-9 text-center font-bold text-slate-800 bg-transparent outline-none focus:bg-white focus:ring-1 focus:ring-slate-300"
          placeholder="Size"
        />
      </td>
      <td className="p-0 border-r border-slate-300 bg-white">
        <input
          type="text"
          value={rcNo}
          onChange={(e) => setRcNo(e.target.value)}
          disabled={isLocked}
          onKeyDown={(e) => handleCellKeyDown(e)}
          onBlur={(e) => handleRowCellBlur('rc_no', e.target.value)}
          className="w-full h-9 text-center font-bold text-blue-800 bg-transparent outline-none focus:bg-white focus:ring-1 focus:ring-slate-300"
          placeholder="RC No"
        />
      </td>


      {/* 17 Sheet Cells */}
      {Array(17).fill(0).map((_, i) => {
        const sheet = sheets[i];
        const displayValue = localCells[i] !== undefined ? localCells[i] : (sheet ? sheet.dcm : '');
        const isSaving = loadingCells[i];
        const hasSheet = !!sheet && (displayValue !== '' && displayValue !== null && displayValue !== undefined);

        return (
          // z-0 makes each cell its own layer, so its red × (z-10 inside it)
          // can never paint over — or take clicks meant for — the pinned
          // S.No / Date columns when the cell scrolls underneath them.
          <td key={i} className="p-0 border-r border-slate-200 bg-white group-focus-within:bg-transparent relative z-0 group/cell">
            <input
              ref={(el) => { cellRefs.current[i] = el; }}
              data-sheet-index={i}
              type="number"
              step="0.01"
              value={displayValue}
              onChange={(e) => setLocalCells(prev => ({ ...prev, [i]: e.target.value }))}
              onKeyDown={(e) => handleCellKeyDown(e, i)}
              onFocus={(e) => { const el = e.currentTarget; requestAnimationFrame(() => revealFromPinnedColumns(el)); }}
              onBlur={(e) => handleCellBlur(i, e.target.value)}
              disabled={isLocked || isSaving}
              // pr-3 keeps the value clear of the × in the corner
              className={`${cellInputClass} focus:bg-white ${hasSheet && !isLocked ? 'pr-3' : ''} ${isSaving ? 'opacity-50' : ''}`}
            />
            {hasSheet && !isLocked && !isSaving && (
              <button
                type="button"
                onClick={() => handleDeleteSheet(i, sheet)}
                title="Delete Sheet"
                aria-label={`Delete sheet ${i + 1}`}
                className="absolute top-0 right-0 w-3 h-3 rounded-full bg-rose-500 hover:bg-rose-700 text-white flex items-center justify-center text-[9px] font-black leading-none z-10 shadow-xs cursor-pointer"
              >
                ×
              </button>
            )}
            {isSaving && (
              <div className="absolute inset-0 flex items-center justify-center bg-white/50 pointer-events-none">
                <Loader2 className="w-3 h-3 animate-spin text-[#c8834a]" />
              </div>
            )}
          </td>
        );
      })}

      <td className="p-0 border-r border-slate-300 bg-slate-100 text-center font-black text-slate-700 group-focus-within:bg-[#fefce8]">
        {totalSkins > 0 ? totalSkins : ''}
      </td>
      <td className="p-0 border-r border-slate-300 bg-slate-100 text-center font-black text-slate-700 group-focus-within:bg-[#fefce8]">
        {totalSqft > 0 ? totalSqft : ''}
      </td>

      <td className="p-2 border-r border-slate-300 sticky right-0 z-20 bg-white group-focus-within:bg-[#fefce8] shadow-[-4px_0_10px_rgba(0,0,0,0.05)] text-center">
        {isLocked ? (
          <button
            onClick={handleReopen}
            className="flex items-center justify-center gap-1 w-full py-1.5 bg-amber-100 hover:bg-amber-200 text-amber-700 rounded font-black text-[10px] uppercase shadow-sm transition-transform active:scale-95 border border-amber-300 cursor-pointer"
          >
            <LockOpen className="w-3 h-3" />
            Reopen
          </button>

        ) : (
          <button
            onClick={handleApprove}
            disabled={isApproving || totalSkins === 0}
            className="flex items-center justify-center gap-1 w-full py-1.5 bg-emerald-500 hover:bg-emerald-600 text-white rounded font-black text-[10px] uppercase shadow-sm transition-transform active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {isApproving ? <Loader2 className="w-3 h-3 animate-spin" /> : <Check className="w-3 h-3" />}
            Approve
          </button>
        )}
      </td>
    </tr>
  );
});

CuttingSheetRow.displayName = 'CuttingSheetRow';

const styleNameOf = (row, stylesList) => {
  const s = stylesList?.find(x => x.id === row.style_id || x.style_id === row.style_id || x.style_code === row.style_id);
  return row.style_name || s?.style_name || s?.name || s?.style_code || '';
};

// PHONE: one open (draft) row as an editable card. Same editor hook as the
// table row; sheets are a wrapping grid of inputs — the hides already on the
// row plus ONE empty slot for the next, instead of 17 fixed columns.
const CuttingRowCard = React.memo(({ sNo, row, updateRowInState, stylesList, presentWorkers = [], nameById, onOpenReopenModal, onApproveSuccess, workDate }) => {
  const {
    isLocked, dateVal, setDateVal, rcNo, setRcNo, sizeVal, setSizeVal, sheets,
    localCells, setLocalCells, loadingCells, cellRefs,
    handleCellBlur, handleCellKeyDown, handleDeleteSheet, handleRowCellBlur,
    handleWorkerChange, handleApprove, isApproving,
    totalSkins, totalSqft,
  } = useCuttingRowEditor({ sNo, row, updateRowInState, presentWorkers, onOpenReopenModal, onApproveSuccess, workDate });

  const slotCount = Math.min(SHEET_COLUMNS, sheets.length + 1);
  const fieldClass = "w-full h-10 px-2 rounded-lg border border-slate-300 bg-white font-bold text-slate-800 text-sm outline-none focus:border-[#c8834a] focus:ring-1 focus:ring-[#c8834a]";
  const label = "block text-[10px] font-black uppercase tracking-wider text-slate-400 mb-1";
  const meta = [styleNameOf(row, stylesList), row.article, row.colour].filter(Boolean).join(' · ');

  return (
    <div className="bg-white rounded-xl border border-slate-200 border-l-4 border-l-slate-400 shadow-sm p-3 space-y-3 focus-within:border-l-[#c8834a]">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm font-black text-slate-800">#{sNo} · Size {rowSize(row) || '—'}</p>
          {meta && <p className="text-[11px] font-bold text-[#166534] truncate">{meta}</p>}
        </div>
        <span className="shrink-0 inline-flex items-center rounded-full border border-slate-300 bg-slate-100 px-2 py-0.5 text-[10px] font-black uppercase tracking-wider text-slate-600">
          Open
        </span>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <div>
          <span className={label}>Date</span>
          <input
            type="date"
            value={dateVal}
            disabled={isLocked}
            onChange={(e) => setDateVal(e.target.value)}
            onBlur={(e) => handleRowCellBlur('work_date', e.target.value)}
            className={fieldClass}
          />
        </div>
        <div>
          <span className={label}>Worker</span>
          <select
            value={row.cutter_employee_id || row.cutter_id || ''}
            disabled={isLocked}
            onChange={(e) => handleWorkerChange(e.target.value)}
            className={fieldClass}
          >
            <WorkerOptions row={row} presentWorkers={presentWorkers} nameById={nameById} />
          </select>
        </div>
        <div>
          <span className={label}>Size</span>
          <input
            type="text"
            value={sizeVal}
            disabled={isLocked}
            onChange={(e) => setSizeVal(e.target.value)}
            onBlur={(e) => handleRowCellBlur('size', e.target.value)}
            placeholder="Size"
            className={fieldClass}
          />
        </div>
        <div>
          <span className={label}>R.C. No</span>
          <input
            type="text"
            value={rcNo}
            disabled={isLocked}
            onChange={(e) => setRcNo(e.target.value)}
            onBlur={(e) => handleRowCellBlur('rc_no', e.target.value)}
            placeholder="RC No"
            className={`${fieldClass} text-blue-800`}
          />
        </div>
      </div>

      <div>
        <span className={label}>Sheets (dcm)</span>
        <div className="grid grid-cols-4 gap-1.5">
          {Array.from({ length: slotCount }).map((_, i) => {
            const sheet = sheets[i];
            const displayValue = localCells[i] !== undefined ? localCells[i] : (sheet ? sheet.dcm : '');
            const isSaving = loadingCells[i];
            const hasSheet = !!sheet && displayValue !== '' && displayValue !== null && displayValue !== undefined;
            return (
              <div key={i} className="relative">
                <input
                  ref={(el) => { cellRefs.current[i] = el; }}
                  type="number"
                  inputMode="decimal"
                  step="0.01"
                  value={displayValue}
                  placeholder={sheet ? '' : `+ ${i + 1}`}
                  onChange={(e) => setLocalCells(prev => ({ ...prev, [i]: e.target.value }))}
                  onKeyDown={(e) => handleCellKeyDown(e, i)}
                  onBlur={(e) => handleCellBlur(i, e.target.value)}
                  disabled={isLocked || isSaving}
                  className={`w-full h-10 rounded-lg border text-center font-bold text-sm outline-none focus:ring-1 focus:ring-[#c8834a] ${sheet ? 'border-slate-300 bg-slate-50 text-slate-800' : 'border-dashed border-slate-300 bg-white text-slate-500'} ${isSaving ? 'opacity-50' : ''}`}
                />
                {hasSheet && !isLocked && !isSaving && (
                  <button
                    type="button"
                    onClick={() => handleDeleteSheet(i, sheet)}
                    title="Delete Sheet"
                    aria-label={`Delete sheet ${i + 1}`}
                    className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-rose-500 hover:bg-rose-700 text-white flex items-center justify-center text-xs font-black leading-none shadow cursor-pointer"
                  >
                    ×
                  </button>
                )}
                {isSaving && (
                  <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-[#c8834a]" />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-100">
        <p className="text-xs font-black text-slate-700">
          {totalSkins} sheet{totalSkins === 1 ? '' : 's'} · <span className="text-[#c8834a]">{totalSqft} dcm</span>
        </p>
        <button
          onClick={handleApprove}
          disabled={isApproving || totalSkins === 0}
          className="flex items-center justify-center gap-1.5 px-4 h-10 bg-emerald-500 hover:bg-emerald-600 text-white rounded-lg font-black text-xs uppercase shadow-sm active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {isApproving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
          Approve
        </button>
      </div>
    </div>
  );
});

CuttingRowCard.displayName = 'CuttingRowCard';

// ═══════════════════════════════════════════════════════════ finished rows
// Read-only. Approved rows can still be reopened (the backend allows it until
// the cut is logged); completed (LOGGED) ones cannot. Both can reprint a label.
function FinishedActions({ row, sNo, onReopen, onPrint, compact = false }) {
  const stage = finishedStage(row);
  const btn = compact
    ? 'flex items-center justify-center gap-1 px-2 py-1 rounded font-black text-[10px] uppercase border transition-transform active:scale-95 cursor-pointer'
    : 'flex items-center justify-center gap-1.5 px-3 h-9 rounded-lg font-black text-xs uppercase border transition-transform active:scale-95 cursor-pointer';
  return (
    <div className={`flex items-center ${compact ? 'gap-1 justify-center' : 'gap-2'}`}>
      <button
        type="button"
        onClick={() => onPrint({ ...row, rc_no: row.rc_no || row.rc_number, sNo })}
        title="Reprint the barcode label"
        className={`${btn} bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-300`}
      >
        <Printer className="w-3 h-3" /> Print
      </button>
      {stage.canReopen && (
        <button
          type="button"
          onClick={() => onReopen({ ...row, sNo })}
          title="Reopen this approved row for editing"
          className={`${btn} bg-amber-50 hover:bg-amber-100 text-amber-700 border-amber-300`}
        >
          <LockOpen className="w-3 h-3" /> Reopen
        </button>
      )}
    </div>
  );
}

function stageWhen(row) {
  return finishedStage(row).key === 'completed'
    ? `Completed ${fmtDay(row.logged_at)}`
    : `Approved ${fmtDay(row.approved_at)}`;
}

// PC: one finished row in the history table — same columns as the open grid.
const FinishedRowTr = React.memo(({ sNo, row, stylesList, nameById, onReopen, onPrint }) => {
  const sheets = Array.isArray(row.sheets) ? row.sheets : [];
  const { count, dcm } = rowSheetTotals(row);
  const done = finishedStage(row).key === 'completed';
  // The columns are a fixed width (GRID_COL_WIDTHS), so long text WRAPS inside
  // its cell (break-words) rather than spilling into the next one. Not "…":
  // these rows are read-only and a truncated R.C. No or name could not be read
  // anywhere — tooltips never show on touch tablets, which get this table.
  const cell = 'p-2 border-r border-slate-200 text-center font-bold whitespace-normal break-words leading-tight';
  const extra = sheets.length - SHEET_COLUMNS;
  const styleName = styleNameOf(row, stylesList);
  const cutterName = resolveCutterName(row, nameById);
  return (
    <tr className={`[&>td]:border-b ${done ? 'bg-emerald-50/70 hover:bg-emerald-100/70 [&>td]:border-b-emerald-100' : 'bg-amber-50/50 hover:bg-amber-100/60 [&>td]:border-b-amber-100'}`}>
      <td className={`${cell} sticky left-0 z-10 bg-slate-100 text-slate-500 border-l border-l-emerald-300`}>{sNo}</td>
      <td className={`${cell} sticky z-10 bg-white text-slate-700`} style={PIN_DATE_STYLE}>{fmtDay(row.work_date || row.date) || '—'}</td>
      <td className={`${cell} text-[#166534]`}>{styleName || '—'}</td>
      <td className={`${cell} text-[#166534]`}>{row.article || '—'}</td>
      <td className={`${cell} text-[#166534]`}>{row.colour || row.color || '—'}</td>
      <td className={`${cell} text-slate-800`}>{cutterName || '—'}</td>
      <td className={`${cell} text-slate-800`}>{row.size || row.size_name || '—'}</td>
      <td className={`${cell} text-blue-800`}>{row.rc_no || row.rc_number || '—'}</td>
      {Array.from({ length: SHEET_COLUMNS }).map((_, i) => (
        <td key={i} className="p-1 border-r border-slate-200 text-center font-bold text-slate-700">
          {sheets[i] ? (parseFloat(sheets[i].dcm) || 0) : ''}
          {i === SHEET_COLUMNS - 1 && extra > 0 && (
            <span className="block text-[9px] text-slate-400">+{extra} more</span>
          )}
        </td>
      ))}
      <td className={`${cell} bg-slate-100 text-slate-800 tabular-nums`}>{count || ''}</td>
      <td className={`${cell} px-1 bg-slate-100 text-slate-800 tabular-nums`}>{count ? dcm.toFixed(2) : ''}</td>
      <td className="p-2 sticky right-0 z-20 bg-white border-r border-emerald-300 shadow-[-4px_0_10px_rgba(0,0,0,0.05)] text-center">
        <div className="flex flex-col items-center gap-1">
          <StageBadge row={row} />
          <span className="text-[9px] font-bold text-slate-400">{stageWhen(row)}</span>
          <FinishedActions row={row} sNo={sNo} onReopen={onReopen} onPrint={onPrint} compact />
        </div>
      </td>
    </tr>
  );
});

FinishedRowTr.displayName = 'FinishedRowTr';

// PHONE: one finished row as a read-only card.
const FinishedRowCard = React.memo(({ sNo, row, stylesList, nameById, onReopen, onPrint }) => {
  const sheets = Array.isArray(row.sheets) ? row.sheets : [];
  const { count, dcm } = rowSheetTotals(row);
  const done = finishedStage(row).key === 'completed';
  const meta = [styleNameOf(row, stylesList), row.article, row.colour || row.color].filter(Boolean).join(' · ');
  return (
    <div className={`rounded-xl border border-l-4 shadow-sm p-3 space-y-2.5 ${done ? 'bg-emerald-50/60 border-emerald-200 border-l-emerald-500' : 'bg-amber-50/50 border-amber-200 border-l-amber-500'}`}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm font-black text-slate-800">#{sNo} · Size {rowSize(row) || '—'}</p>
          {meta && <p className="text-[11px] font-bold text-[#166534] truncate">{meta}</p>}
        </div>
        <StageBadge row={row} size="lg" />
      </div>

      <dl className="grid grid-cols-3 gap-2 text-[11px]">
        <div>
          <dt className="font-black uppercase tracking-wider text-[9px] text-slate-400">Date</dt>
          <dd className="font-bold text-slate-800">{fmtDay(row.work_date || row.date) || '—'}</dd>
        </div>
        <div className="min-w-0">
          <dt className="font-black uppercase tracking-wider text-[9px] text-slate-400">Worker</dt>
          <dd className="font-bold text-slate-800 truncate">{resolveCutterName(row, nameById) || '—'}</dd>
        </div>
        <div>
          <dt className="font-black uppercase tracking-wider text-[9px] text-slate-400">R.C. No</dt>
          <dd className="font-bold text-blue-800">{row.rc_no || row.rc_number || '—'}</dd>
        </div>
      </dl>

      {sheets.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {sheets.map((s, i) => (
            <span key={s.sheet_id || s.id || i} className="px-2 py-0.5 rounded-md bg-white border border-slate-200 text-[11px] font-bold text-slate-700">
              {parseFloat(s.dcm) || 0}
            </span>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-black/5">
        <div>
          <p className="text-xs font-black text-slate-700">
            {count} sheet{count === 1 ? '' : 's'} · <span className="text-[#c8834a]">{dcm.toFixed(2)} dcm</span>
          </p>
          <p className="text-[10px] font-bold text-slate-400">{stageWhen(row)}</p>
        </div>
        <FinishedActions row={row} sNo={sNo} onReopen={onReopen} onPrint={onPrint} />
      </div>
    </div>
  );
});
FinishedRowCard.displayName = 'FinishedRowCard';

function BarcodeSticker({ code }) {
  const svgRef = useRef(null);

  useEffect(() => {
    if (svgRef.current && code) {
      try {
        JsBarcode(svgRef.current, code, {
          format: 'CODE128',
          width: 2,
          height: 50,
          displayValue: false,
          margin: 0,
          background: '#ffffff',
          lineColor: '#000000',
        });
      } catch (err) {
        console.error('JsBarcode render error:', err);
      }
    }
  }, [code]);

  // Stretched to fill the label's barcode box (see .label-bars); crispEdges keeps bars sharp on thermal heads
  return <svg ref={svgRef} preserveAspectRatio="none" shapeRendering="crispEdges" className="block w-full h-full" />;
}

const isUuidString = (str) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(str || '').trim());

function CuttingBarcodePrintModal({ rowData, stylesList = [], onClose, onCancel, cancelling = false }) {
  // EVERY HOOK BEFORE THE EARLY RETURN. The `if (!rowData) return null` used to
  // come first, so a render without a row called fewer hooks than one with a
  // row — React's "Rendered more hooks than during the previous render".
  const [triggerResolve, { data: resolveData, isLoading: isResolving }] = useLazyBarcodeResolveQuery();

  useEffect(() => {
    const handleAfterPrint = () => {
      if (onClose) onClose();
    };
    window.addEventListener('afterprint', handleAfterPrint);
    return () => {
      window.removeEventListener('afterprint', handleAfterPrint);
    };
  }, [onClose]);

  useEffect(() => {
    if (!rowData) return;
    const targetCode =
      rowData.short_code ||
      rowData.shortCode ||
      rowData.piece_code ||
      rowData.code ||
      rowData.barcode ||
      (rowData.rc_no ? `PC-${rowData.rc_no}` : '') ||
      (rowData.rc_number ? `PC-${rowData.rc_number}` : '') ||
      rowData.piece_id ||
      rowData.id;

    if (targetCode) {
      triggerResolve(targetCode);
    }
  }, [rowData, triggerResolve]);

  if (!rowData) return null;

  const piece = resolveData?.piece || resolveData?.data || null;

  const displayRc = rowData.rc_no || rowData.rc_number || piece?.rc_no || '';
  const displayArticle = piece?.article || rowData.article || '';

  const matchingStyle = stylesList?.find(s =>
    (s.id && s.id === (piece?.style_id || rowData.style_id)) ||
    (s.style_id && s.style_id === (piece?.style_id || rowData.style_id)) ||
    (s.style_code && s.style_code === (piece?.style_id || rowData.style_id))
  );

  const rawStyle =
    piece?.style_code ||
    piece?.style_name ||
    rowData.style_name ||
    rowData.style_code ||
    matchingStyle?.style_name ||
    matchingStyle?.name ||
    matchingStyle?.style_code ||
    (isUuidString(rowData.style_id) ? '' : rowData.style_id) ||
    '';
  const displayStyle = isUuidString(rawStyle) ? '' : rawStyle;

  const displayColor = piece?.colour || piece?.color || rowData.colour || rowData.color || '';
  const displaySize = piece?.size || piece?.size_name || rowData.size || rowData.size_name || '';

  // Strictly prioritize short_code for barcode and label
  const pieceCode =
    resolveData?.short_code ||
    piece?.short_code ||
    rowData.short_code ||
    rowData.shortCode ||
    (resolveData?.code && String(resolveData.code).length <= 15 ? resolveData.code : '') ||
    (piece?.code && String(piece.code).length <= 15 ? piece.code : '') ||
    (displayRc ? `PC-${displayRc}` : '') ||
    (rowData.code && String(rowData.code).length <= 15 ? rowData.code : '') ||
    'PC-BARCODE';

  // Subtitle caption without #1 / serial numbers: Style · Article · Colour · Size
  const subtitleStr =
    resolveData?.caption ||
    [displayStyle, displayArticle, displayColor, displaySize]
      .filter(val => val && !isUuidString(val))
      .join(' · ');

  const handlePrint = () => {
    window.print();
    setTimeout(() => {
      if (onClose) onClose();
    }, 150);
  };

  return createPortal(
    <div id="cutting-barcode-print-wrapper" className="fixed inset-0 z-[99999] flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4">
      <style>{`
        /* Physical label: Posiflow SRS20 thermal roll, 50mm wide x 25mm tall */
        #printable-barcode-ticket {
          width: 50mm;
          height: 25mm;
          box-sizing: border-box;
          padding: 1.2mm 2mm;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          overflow: hidden;
          background: #ffffff;
          color: #000000;
          outline: 1px dashed #94a3b8;
        }
        /* 42mm leaves a 4mm quiet zone each side for CODE128 */
        #printable-barcode-ticket .label-bars {
          width: 42mm;
          height: 11mm;
          flex-shrink: 0;
        }
        #printable-barcode-ticket .label-code {
          margin-top: 0.7mm;
          max-width: 100%;
          font-size: 9pt;
          font-weight: 800;
          line-height: 1;
          letter-spacing: 0.04em;
          text-transform: uppercase;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        #printable-barcode-ticket .label-caption {
          margin-top: 0.5mm;
          max-width: 100%;
          font-size: 6pt;
          font-weight: 700;
          line-height: 1.15;
          text-align: center;
          text-transform: uppercase;
          word-break: break-word;
          display: -webkit-box;
          -webkit-line-clamp: 2;
          -webkit-box-orient: vertical;
          overflow: hidden;
        }
        /* Enlarges the on-screen preview only; the print is true size */
        #cutting-barcode-print-wrapper .label-zoom {
          zoom: 1.7;
        }

        @media print {
          @page {
            size: 50mm 25mm;
            margin: 0;
          }
          html, body {
            width: 50mm !important;
            height: 25mm !important;
            min-height: 0 !important;
            margin: 0 !important;
            padding: 0 !important;
            overflow: hidden !important;
            background: #ffffff !important;
          }
          body > * {
            display: none !important;
          }
          body > #cutting-barcode-print-wrapper {
            display: block !important;
            position: absolute !important;
            left: 0 !important;
            top: 0 !important;
            width: 50mm !important;
            height: 25mm !important;
            background: #ffffff !important;
            backdrop-filter: none !important;
            margin: 0 !important;
            padding: 0 !important;
            overflow: hidden !important;
          }
          #cutting-barcode-print-wrapper .print-hide {
            display: none !important;
          }
          #cutting-barcode-print-wrapper .print-flat {
            display: block !important;
            width: auto !important;
            max-width: none !important;
            margin: 0 !important;
            padding: 0 !important;
            border: 0 !important;
            border-radius: 0 !important;
            box-shadow: none !important;
            background: transparent !important;
            zoom: 1 !important;
          }
          /* A hair under the page height so rounding never spills onto a second (blank) label */
          #printable-barcode-ticket {
            height: 24.5mm !important;
            outline: none !important;
          }
        }
      `}</style>

      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-md overflow-hidden print-flat">
        {/* Modal Header (hidden on print) */}
        <div className="bg-gradient-to-r from-slate-900 to-slate-800 text-white px-6 py-4 flex items-center justify-between print:hidden print-hide">
          <div className="flex items-center gap-2">
            <Barcode className="w-5 h-5 text-emerald-400" />
            <h3 className="font-bold text-base">Print Barcode Ticket?</h3>
          </div>
          <button
            onClick={onCancel || onClose}
            disabled={cancelling}
            className="text-slate-400 hover:text-white text-lg font-bold w-7 h-7 rounded-full flex items-center justify-center transition-colors cursor-pointer disabled:opacity-50"
          >
            ✕
          </button>
        </div>

        {/* Modal Content / Ticket Preview */}
        <div className="p-6 space-y-5 text-center print-flat">
          <p className="text-xs text-slate-500 font-medium print:hidden print-hide">
            Label preview (50 × 25 mm) for approved cutting row:
          </p>

          {/* 50 × 25 mm label — same markup prints at true size */}
          <div className="flex justify-center print-flat">
            <div className="label-zoom print-flat">
              <div id="printable-barcode-ticket">
                {isResolving ? (
                  <div className="flex items-center gap-1 text-slate-400 text-[7pt]">
                    <Loader2 className="w-3 h-3 animate-spin text-[#c8834a]" />
                    <span>Resolving barcode...</span>
                  </div>
                ) : (
                  <>
                    <div className="label-bars">
                      <BarcodeSticker code={pieceCode} />
                    </div>

                    <div className="label-code font-mono">{pieceCode}</div>

                    {/* Style · Article · Colour · Size */}
                    {subtitleStr && <div className="label-caption">{subtitleStr}</div>}
                  </>
                )}
              </div>
            </div>
          </div>

          {/* Action Buttons (hidden on print) */}
          <div className="flex items-center gap-3 pt-2 print:hidden print-hide">
            <button
              type="button"
              onClick={onCancel || onClose}
              disabled={cancelling}
              className="flex-1 py-2.5 px-4 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs uppercase rounded-xl transition-all border border-slate-300 cursor-pointer disabled:opacity-50"
            >
              {cancelling ? 'Cancelling...' : 'Cancel'}
            </button>
            <button
              type="button"
              onClick={handlePrint}
              disabled={isResolving}
              className="flex-1 py-2.5 px-4 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs uppercase rounded-xl transition-all shadow-md flex items-center justify-center gap-2 cursor-pointer active:scale-95 disabled:opacity-50"
            >
              <Printer className="w-4 h-4" />
              Print Barcode
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}

function GlobalToastContainer() {
  const [toastItem, setToastItem] = useState(null);

  useEffect(() => {
    let timer;
    const handler = (item) => {
      setToastItem(item);
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        setToastItem(null);
      }, 3500);
    };
    toastListeners.add(handler);
    return () => {
      toastListeners.delete(handler);
      if (timer) clearTimeout(timer);
    };
  }, []);

  if (!toastItem) return null;

  const bgClasses = {
    error: 'bg-rose-950/90 text-rose-100 border-rose-700 shadow-rose-950/40',
    success: 'bg-emerald-950/90 text-emerald-100 border-emerald-700 shadow-emerald-950/40',
    warning: 'bg-amber-950/90 text-amber-100 border-amber-700 shadow-amber-950/40'
  };

  const icons = {
    error: '⚠️',
    success: '✅',
    warning: '⚡'
  };

  return createPortal(
    <div className="fixed bottom-6 right-6 z-[999999] flex items-center gap-3 animate-fade-in print:hidden">
      <div className={`flex items-center gap-3 px-4 py-3 rounded-2xl border backdrop-blur-md shadow-2xl text-xs font-bold ${bgClasses[toastItem.type] || bgClasses.error}`}>
        <span className="text-base">{icons[toastItem.type] || 'ℹ️'}</span>
        <span className="leading-snug">{toastItem.message}</span>
        <button
          type="button"
          onClick={() => setToastItem(null)}
          className="ml-2 text-white/70 hover:text-white font-black text-sm transition-colors cursor-pointer"
        >
          ✕
        </button>
      </div>
    </div>,
    document.body
  );
}
