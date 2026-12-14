'use client';
import { useState, useMemo, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  PackageCheck,
  Search,
  CheckCircle2,
  XCircle,
  Plus,
  Trash2,
  Barcode,
  Loader2,
  RefreshCw,
  Clock,
  ArrowLeft,
  Sparkles,
  ShieldCheck,
  ShieldAlert,
  Boxes,
  Truck,
  Pencil,
  Check,
  X,
  ChevronRight
} from 'lucide-react';
import {
  useGetMaterialArrivalsQuery,
  useGetMaterialSpecQuery,
  useCreateLotSheetMutation,
  usePatchLotSheetMutation,
  useDeleteLotSheetMutation,
  useCompleteMaterialArrivalMutation,
  useGetMaterialLotsQuery,
  useGetLotSheetsQuery
} from '@/store/slices/materialApiSlice';
import { errMsg, MultiSelectFilterCombobox, CATEGORY_SUBTYPES } from './shared';

// An arrival belongs to Deleted once the lot is retired/deleted or status says so
const DELETED_STATUSES = ['deleted', 'retired', 'cancelled', 'archived', 'void'];
function isArrivalDeleted(a) {
  if (!a) return false;
  if (a.is_deleted || a.deleted_at || a.lot_is_active === false) return true;
  return DELETED_STATUSES.includes(String(a.status || '').toLowerCase());
}

// An arrival is done once the backend stamps completed_at, or its status says so
const COMPLETED_STATUSES = ['completed', 'complete', 'approved', 'received', 'inspected', 'closed'];
function isArrivalCompleted(a) {
  if (!a || isArrivalDeleted(a)) return false;
  if (a.completed_at) return true;
  return COMPLETED_STATUSES.includes(String(a.status || '').toLowerCase());
}

// Data a paged arrivals query shows. RTK Query returns the current page once it has loaded, and
// otherwise (page skipped or still loading) falls back to the last result it committed. The page
// accumulation below can switch `skip` on in the same render a page arrives, before RTK has committed
// that page, so its fallback could lag one page behind: use the result last processed here instead.
function pageDataShown(q, skipped, lastProcessed) {
  if (skipped) return lastProcessed;
  if (q.status === 'fulfilled' || q.data === undefined) return q.data;
  return lastProcessed ?? q.data;
}

export function ArrivalsScreen({ showToast }) {
  const [selectedArrival, setSelectedArrival] = useState(null);
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [subtypeFilter, setSubtypeFilter] = useState('');
  const EMPTY_FILTERS = { article: [], colour: [], thickness: [], size: [] };
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [page, setPage] = useState(1);
  const PER_PAGE = 50;
  const [loadedPending, setLoadedPending] = useState([]);
  const [loadedCompleted, setLoadedCompleted] = useState([]);
  const [visibleCount, setVisibleCount] = useState(PER_PAGE);
  const loadMoreRef = useRef(null);

  const { data: spec } = useGetMaterialSpecQuery(
    { category: categoryFilter, subtype: subtypeFilter },
    { skip: categoryFilter === 'ALL' }
  );

  // GET /materials/arrivals defaults to status=PENDING, so completed ones must be asked for separately
  // Server totals (null until known), set below when a page's data is processed
  const [pendingTotal, setPendingTotal] = useState(null);
  const [completedTotal, setCompletedTotal] = useState(null);
  // The data + page last merged into loadedPending / loadedCompleted
  const [pendingProcessed, setPendingProcessed] = useState({ data: undefined, page: 1 });
  const [completedProcessed, setCompletedProcessed] = useState({ data: undefined, page: 1 });
  const skipPendingPage = page > 1 && pendingTotal !== null && loadedPending.length >= pendingTotal;
  const skipCompletedPage = page > 1 && completedTotal !== null && loadedCompleted.length >= completedTotal;

  const pendingQ = useGetMaterialArrivalsQuery(
    { status: 'PENDING', limit: PER_PAGE, offset: (page - 1) * PER_PAGE },
    { skip: skipPendingPage }
  );
  const completedQ = useGetMaterialArrivalsQuery(
    { status: 'COMPLETED', limit: PER_PAGE, offset: (page - 1) * PER_PAGE },
    { skip: skipCompletedPage }
  );
  const isLoading = (pendingQ.isLoading || completedQ.isLoading) && page === 1;
  const isFetchingMore = pendingQ.isFetching || completedQ.isFetching;

  const toList = (res) => (Array.isArray(res) ? res : res?.items || res?.arrivals || []);

  // Merge each newly shown page (or page change) into the loaded lists during render
  const pendingData = pageDataShown(pendingQ, skipPendingPage, pendingProcessed.data);
  if (pendingData !== pendingProcessed.data || page !== pendingProcessed.page) {
    setPendingProcessed({ data: pendingData, page });
    if (typeof pendingData?.total === 'number') setPendingTotal(pendingData.total);
    const items = toList(pendingData);
    if (!items.length && page === 1 && pendingData) {
      setLoadedPending([]);
    } else if (items.length) {
      setLoadedPending((prev) => {
        if (page === 1) return items;
        const seen = new Set(prev.map((a) => a.receipt_id || a.id));
        const next = [...prev];
        for (const a of items) {
          const id = a.receipt_id || a.id;
          if (!seen.has(id)) {
            seen.add(id);
            next.push(a);
          }
        }
        return next;
      });
    }
  }

  const completedData = pageDataShown(completedQ, skipCompletedPage, completedProcessed.data);
  if (completedData !== completedProcessed.data || page !== completedProcessed.page) {
    setCompletedProcessed({ data: completedData, page });
    if (typeof completedData?.total === 'number') setCompletedTotal(completedData.total);
    const items = toList(completedData);
    if (!items.length && page === 1 && completedData) {
      setLoadedCompleted([]);
    } else if (items.length) {
      setLoadedCompleted((prev) => {
        if (page === 1) return items;
        const seen = new Set(prev.map((a) => a.receipt_id || a.id));
        const next = [...prev];
        for (const a of items) {
          const id = a.receipt_id || a.id;
          if (!seen.has(id)) {
            seen.add(id);
            next.push(a);
          }
        }
        return next;
      });
    }
  }

  const refetch = () => {
    setPendingTotal(null);
    setCompletedTotal(null);
    setPage(1);
    setVisibleCount(PER_PAGE);
    pendingQ.refetch();
    completedQ.refetch();
  };
  const rawArrivals = useMemo(() => {
    // Completed first so a receipt returned by both keeps its completed copy
    const byId = new Map();
    for (const a of [...loadedCompleted, ...loadedPending]) {
      const id = a.receipt_id || a.id;
      if (!byId.has(id)) byId.set(id, a);
    }
    return [...byId.values()];
  }, [loadedCompleted, loadedPending]);

  // Sort by recent / descending (using created_at or arrived_at)
  const sortedArrivals = useMemo(() => {
    const getTime = (item) => {
      const raw = item?.created_at || item?.arrived_at;
      if (!raw) return 0;
      const ms = new Date(raw).getTime();
      return Number.isFinite(ms) ? ms : 0;
    };
    return [...rawArrivals].sort((a, b) => {
      const diff = getTime(b) - getTime(a);
      if (diff !== 0) return diff;
      const idA = String(a.receipt_id || a.id || '');
      const idB = String(b.receipt_id || b.id || '');
      return idB.localeCompare(idA);
    });
  }, [rawArrivals]);

  // Counts for status tabs
  const pendingCount = useMemo(() => {
    return rawArrivals.filter((a) => !isArrivalDeleted(a) && !isArrivalCompleted(a)).length;
  }, [rawArrivals]);

  const completedCount = useMemo(() => {
    return rawArrivals.filter((a) => !isArrivalDeleted(a) && isArrivalCompleted(a)).length;
  }, [rawArrivals]);

  const deletedCount = useMemo(() => {
    return rawArrivals.filter((a) => isArrivalDeleted(a)).length;
  }, [rawArrivals]);

  // Base arrivals matching status + category + subtype (used to build filter dropdown options)
  const scopedArrivals = useMemo(() => {
    return sortedArrivals
      .filter((arrival) => {
        const isDeleted = isArrivalDeleted(arrival);
        if (statusFilter === 'DELETED') return isDeleted;
        if (isDeleted) return false;
        const isCompleted = isArrivalCompleted(arrival);
        if (statusFilter === 'PENDING') return !isCompleted;
        if (statusFilter === 'COMPLETED') return isCompleted;
        return true; // 'ALL' (active arrivals)
      })
      .filter((arrival) => categoryFilter === 'ALL' || arrival.category === categoryFilter)
      .filter((arrival) => !subtypeFilter || arrival.subtype === subtypeFilter);
  }, [sortedArrivals, statusFilter, categoryFilter, subtypeFilter]);

  const filterFields = useMemo(() => {
    if (categoryFilter !== 'ALL' && spec?.filters?.length) return spec.filters;
    return ['article', 'colour', 'thickness', 'size'];
  }, [categoryFilter, spec]);

  const getFilterOptions = (field) => {
    if (!scopedArrivals.length) return [];
    let source = scopedArrivals;
    if (field === 'colour' && (filters.article || []).length > 0) {
      source = scopedArrivals.filter((a) => filters.article.includes(a.article));
    }
    const set = new Set(source.map((a) => a[field]).filter(Boolean));
    return Array.from(set).sort().map((v) => ({ value: String(v), label: String(v) }));
  };

  const hasActiveFilters = useMemo(
    () => Object.values(filters).some((arr) => Array.isArray(arr) && arr.length > 0),
    [filters]
  );

  // Filtered by selected tab + multi-select filters
  const displayedArrivals = useMemo(() => {
    return scopedArrivals.filter((arrival) =>
      Object.entries(filters).every(([key, selected]) => {
        if (!Array.isArray(selected) || selected.length === 0) return true;
        return selected.includes(String(arrival[key] ?? ''));
      })
    );
  }, [scopedArrivals, filters]);

  // Back to the first rows whenever the tab or a filter changes (adjusted during render)
  const [visibleResetDeps, setVisibleResetDeps] = useState({ statusFilter, categoryFilter, subtypeFilter, filters });
  if (
    visibleResetDeps.statusFilter !== statusFilter ||
    visibleResetDeps.categoryFilter !== categoryFilter ||
    visibleResetDeps.subtypeFilter !== subtypeFilter ||
    visibleResetDeps.filters !== filters
  ) {
    setVisibleResetDeps({ statusFilter, categoryFilter, subtypeFilter, filters });
    setVisibleCount(PER_PAGE);
  }

  const hasMoreServerPending = typeof pendingData?.total === 'number'
    ? loadedPending.length < pendingData.total
    : Boolean(pendingData?.has_more);
  const hasMoreServerCompleted = typeof completedData?.total === 'number'
    ? loadedCompleted.length < completedData.total
    : Boolean(completedData?.has_more);
  const hasMoreServer = hasMoreServerPending || hasMoreServerCompleted;
  const hasMoreLocal = visibleCount < displayedArrivals.length;
  const hasMore = hasMoreServer || hasMoreLocal;

  const pagedArrivals = useMemo(
    () => displayedArrivals.slice(0, visibleCount),
    [displayedArrivals, visibleCount]
  );

  useEffect(() => {
    if (!hasMore || isFetchingMore) return;
    const el = loadMoreRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          if (hasMoreLocal) {
            setVisibleCount((c) => c + PER_PAGE);
          } else if (hasMoreServer) {
            setPage((p) => p + 1);
            setVisibleCount((c) => c + PER_PAGE);
          }
        }
      },
      { rootMargin: '120px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [hasMore, hasMoreLocal, hasMoreServer, isFetchingMore, loadedPending.length, loadedCompleted.length, visibleCount]);

  if (selectedArrival) {
    return (
      <ArrivalInspectionDetail
        arrival={selectedArrival}
        onBack={({ completed } = {}) => {
          setSelectedArrival(null);
          // Just completed an inspection — jump to the Completed tab so the user sees it land there
          if (completed) setStatusFilter('COMPLETED');
          refetch();
        }}
        showToast={showToast}
      />
    );
  }

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-5 rounded-3xl border shadow-sm" style={{ borderColor: 'rgba(200,131,74,0.18)' }}>
        <div>
          <h2 className="text-xl font-black text-slate-900 tracking-tight flex items-center gap-2">
            <PackageCheck className="w-6 h-6 text-[#c8834a]" /> Material Arrivals & Receipts
          </h2>
          <p className="text-xs text-slate-500 font-semibold mt-1">
            Recent incoming leather & material lots listed by Article & Colour.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Status Filter Toggle */}
          <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-2xl border border-slate-200">
            <button
              type="button"
              onClick={() => setStatusFilter('ALL')}
              className={`px-3 py-1.5 rounded-xl font-black text-xs transition-all flex items-center gap-1.5 ${statusFilter === 'ALL'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-500 hover:text-slate-800'
                }`}
            >
              All
              <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-slate-200 text-slate-700 font-bold">
                {rawArrivals.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setStatusFilter('PENDING')}
              className={`px-3 py-1.5 rounded-xl font-black text-xs transition-all flex items-center gap-1.5 ${statusFilter === 'PENDING'
                ? 'bg-amber-500 text-white shadow-xs'
                : 'text-slate-500 hover:text-slate-800'
                }`}
            >
              <Clock className="w-3.5 h-3.5" /> Pending
              <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-bold ${statusFilter === 'PENDING' ? 'bg-amber-600 text-white' : 'bg-amber-100 text-amber-900'
                }`}>
                {pendingCount}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setStatusFilter('COMPLETED')}
              className={`px-3 py-1.5 rounded-xl font-black text-xs transition-all flex items-center gap-1.5 ${statusFilter === 'COMPLETED'
                ? 'bg-emerald-600 text-white shadow-xs'
                : 'text-slate-500 hover:text-slate-800'
                }`}
            >
              <CheckCircle2 className="w-3.5 h-3.5" /> Completed
              <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-bold ${statusFilter === 'COMPLETED' ? 'bg-emerald-700 text-white' : 'bg-emerald-100 text-emerald-900'
                }`}>
                {completedCount}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setStatusFilter('DELETED')}
              className={`px-3 py-1.5 rounded-xl font-black text-xs transition-all flex items-center gap-1.5 ${statusFilter === 'DELETED'
                ? 'bg-rose-600 text-white shadow-xs'
                : 'text-slate-500 hover:text-slate-800'
                }`}
            >
              <Trash2 className="w-3.5 h-3.5" /> Deleted
              <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-bold ${statusFilter === 'DELETED' ? 'bg-rose-700 text-white' : 'bg-rose-100 text-rose-800'
                }`}>
                {deletedCount}
              </span>
            </button>
          </div>

          <button
            onClick={() => refetch()}
            className="h-9 px-3.5 rounded-xl font-bold text-xs text-slate-600 bg-slate-100 hover:bg-slate-200 flex items-center gap-1.5 transition-all"
            title="Refresh Arrivals"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Refresh
          </button>
        </div>
      </div>

      {/* Category & Subtype Filter Pills */}
      <div className="flex flex-wrap gap-2">
        {['ALL', 'LEATHER', 'LINING', 'ACCESSORY'].map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => { setCategoryFilter(cat); setSubtypeFilter(''); setFilters(EMPTY_FILTERS); }}
            className={`h-9 px-4 rounded-full font-black text-xs uppercase transition-all cursor-pointer ${
              categoryFilter === cat ? 'text-white shadow-sm' : 'text-slate-500 bg-white border'
            }`}
            style={categoryFilter === cat ? { background: '#c8834a' } : { borderColor: 'rgba(200,131,74,0.2)' }}
          >
            {cat === 'ALL' ? 'All Categories' : cat}
          </button>
        ))}
        {(CATEGORY_SUBTYPES[categoryFilter] || []).map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => { setSubtypeFilter(subtypeFilter === s ? '' : s); setFilters(EMPTY_FILTERS); }}
            className={`h-9 px-3 rounded-full font-bold text-[11px] transition-all cursor-pointer ${
              subtypeFilter === s ? 'text-white shadow-sm' : 'text-slate-500 bg-slate-50 border border-slate-200/70'
            }`}
            style={subtypeFilter === s ? { background: '#a86022' } : {}}
          >
            {s}
          </button>
        ))}
      </div>

      {/* Multi-Select Filter Bar (matching Lot Directory) */}
      {filterFields.length > 0 && (
        <div className="space-y-2 bg-slate-50 p-3 rounded-2xl border" style={{ borderColor: 'rgba(200,131,74,0.1)' }}>
          <div className="flex flex-wrap gap-2 items-center">
            <Search className="w-4 h-4 text-slate-400 shrink-0 ml-1" />
            {filterFields.map((f) => (
              <MultiSelectFilterCombobox
                key={f}
                placeholder={`Filter ${f === 'thickness' ? 'Thickness' : f === 'size' ? 'Size' : f[0].toUpperCase() + f.slice(1)}…`}
                values={filters[f] || []}
                onChange={(vals) => setFilters((p) => ({ ...p, [f]: vals }))}
                options={getFilterOptions(f)}
                className="bg-white"
              />
            ))}
            {hasActiveFilters && (
              <button
                type="button"
                onClick={() => setFilters(EMPTY_FILTERS)}
                className="h-9 px-3 rounded-xl font-black text-xs uppercase text-slate-600 bg-white border border-slate-200 hover:bg-slate-100 transition-all cursor-pointer"
              >
                Clear
              </button>
            )}
          </div>
          {hasActiveFilters && (
            <div className="flex flex-wrap gap-1.5 pl-6">
              {Object.entries(filters).flatMap(([key, vals]) =>
                (vals || []).map((val) => (
                  <span
                    key={`${key}-${val}`}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black bg-[#fff3e8] text-[#a86022] border border-[#c8834a]/30"
                  >
                    <span className="uppercase opacity-60">{key}:</span> {val}
                    <button
                      type="button"
                      onClick={() => setFilters((p) => ({ ...p, [key]: p[key].filter((v) => v !== val) }))}
                      className="hover:text-rose-600 cursor-pointer ml-0.5"
                    >
                      ×
                    </button>
                  </span>
                ))
              )}
            </div>
          )}
        </div>
      )}

      {/* List of Arrival Cards */}
      {isLoading ? (
        <div className="py-16 text-center">
          <Loader2 className="w-8 h-8 animate-spin text-[#c8834a] mx-auto mb-2" />
          <p className="text-xs font-bold text-slate-500">Loading material arrivals…</p>
        </div>
      ) : displayedArrivals.length === 0 ? (
        <div className="py-16 text-center bg-white border border-dashed rounded-3xl p-8 space-y-3" style={{ borderColor: 'rgba(200,131,74,0.3)' }}>
          <Boxes className="w-12 h-12 text-slate-300 mx-auto" />
          <h3 className="text-base font-black text-slate-700">
            {statusFilter === 'PENDING'
              ? 'No Pending Arrivals Found'
              : statusFilter === 'COMPLETED'
                ? 'No Completed Arrivals Found'
                : statusFilter === 'DELETED'
                  ? 'No Deleted Arrivals Found'
                  : 'No Material Arrivals Found'}
          </h3>
          <p className="text-xs text-slate-400 font-medium max-w-md mx-auto">
            {statusFilter === 'PENDING'
              ? 'All incoming arrivals have been inspected and completed.'
              : statusFilter === 'DELETED'
                ? 'Retired or deleted lot arrivals will appear here.'
                : 'Create a new material arrival from the "Add Material" tab to begin receiving sheets.'}
          </p>
        </div>
      ) : (
        // Table layout matching the Lot Directory — one clickable row per arrival
        <div className="bg-white rounded-3xl shadow-sm border overflow-x-auto" style={{ borderColor: 'rgba(200,131,74,0.15)' }}>
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b text-left text-[11px] font-black uppercase tracking-wider text-slate-500 bg-slate-50/60" style={{ borderColor: 'rgba(200,131,74,0.12)' }}>
                <th className="p-3.5">Article</th>
                <th className="p-3.5">Colour</th>
                <th className="p-3.5">Thickness / Size</th>
                <th className="p-3.5 text-right">Sheets</th>
                <th className="p-3.5 text-right">Total Qty</th>
                <th className="p-3.5">Date</th>
                <th className="p-3.5">Status</th>
                <th className="p-3.5 text-right">Action</th>
                <th className="p-3.5"></th>
              </tr>
            </thead>
            <tbody className="divide-y" style={{ borderColor: 'rgba(200,131,74,0.08)' }}>
              {pagedArrivals.map((arrival) => {
                const receiptId = arrival.receipt_id || arrival.id;
                const isDeleted = isArrivalDeleted(arrival);
                const isCompleted = isArrivalCompleted(arrival);
                const isLeather = arrival.category === 'LEATHER' || !arrival.category;
                const sheetCount = arrival.declared_sheet_count ?? arrival.sheet_count;
                const qty = arrival.total_qty || arrival.declared_qty || arrival.qty || 0;
                const uom = arrival.uom || (isLeather ? 'dcm' : '');
                const when = arrival.created_at || arrival.arrived_at;

                return (
                  <tr
                    key={receiptId}
                    onClick={() => setSelectedArrival(arrival)}
                    className="cursor-pointer hover:bg-amber-50/40 transition-colors"
                  >
                    <td className="p-3.5 font-black text-slate-800">{arrival.article || '—'}</td>
                    <td className="p-3.5 text-slate-600 font-bold">{arrival.colour || '—'}</td>
                    <td className="p-3.5 text-slate-500 font-medium">{arrival.thickness || arrival.size || '—'}</td>
                    <td className="p-3.5 text-right font-bold text-slate-700">{sheetCount ?? '—'}</td>
                    <td className="p-3.5 text-right font-bold text-slate-700">{qty} {uom}</td>
                    <td className="p-3.5 text-slate-500 font-medium">{when ? new Date(when).toLocaleDateString('en-GB') : '—'}</td>
                    <td className="p-3.5">
                      <span
                        className="text-[10px] font-black px-2 py-0.5 rounded-md uppercase border"
                        style={isDeleted
                          ? { background: '#fff1f2', borderColor: '#fecdd3', color: '#be123c' }
                          : isCompleted
                            ? { background: '#faf6f0', borderColor: 'rgba(200,131,74,0.25)', color: '#2d1f0e' }
                            : { background: '#ffffff', borderColor: '#c8834a', color: '#a86022' }}
                      >
                        {isDeleted ? 'Deleted' : isCompleted ? 'Completed' : (arrival.status || 'Pending')}
                      </span>
                    </td>
                    <td className="p-3.5 text-right font-black whitespace-nowrap" style={{ color: '#c8834a' }}>
                      {isDeleted || isCompleted ? 'View Sheets' : 'Enter Sheets'}
                    </td>
                    <td className="p-3.5 text-right"><ChevronRight className="w-4 h-4 text-slate-300 inline" /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <div ref={loadMoreRef} className="px-4 py-3 border-t flex items-center justify-between text-xs font-semibold text-slate-400" style={{ borderColor: 'rgba(200,131,74,0.12)' }}>
            <span>
              Showing {pagedArrivals.length} of {displayedArrivals.length} arrivals
            </span>
            {isFetchingMore ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#c8834a]" />
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
}

// ── Detail & Sheet Entry Inspection Screen ──────────────────────────────
function ArrivalInspectionDetail({ arrival, onBack, showToast }) {
  const receiptId = arrival.receipt_id || arrival.id;
  const isAlreadyCompleted = isArrivalCompleted(arrival);

  const [createLotSheet] = useCreateLotSheetMutation();
  const [patchLotSheet] = usePatchLotSheetMutation();
  const [deleteLotSheet] = useDeleteLotSheetMutation();
  const [completeArrival, { isLoading: isCompleting }] = useCompleteMaterialArrivalMutation();

  const { data: lotsRes } = useGetMaterialLotsQuery({ category: arrival.category || 'LEATHER' });
  const matchingLot = (lotsRes?.lots || []).find(
    (l) => l.lot_id === arrival.lot_id || (l.article === arrival.article && l.colour === arrival.colour)
  );
  const activeLotId = arrival.lot_id || matchingLot?.lot_id || receiptId;

  // Sheets not (yet) saved on the backend — e.g. no real lot, or the POST failed
  const [localSheets, setLocalSheets] = useState(arrival.sheets || []);

  // Sheets already saved on the lot, so they survive a refresh.
  // Refetches automatically after each POST (createLotSheet invalidates the same tag).
  const hasRealLot = Boolean(activeLotId) && activeLotId !== receiptId;
  const { data: savedSheetsRaw, refetch: refetchSheets } = useGetLotSheetsQuery(activeLotId, { skip: !hasRealLot });
  const sheets = useMemo(() => {
    // Only this arrival's sheets when the backend gives timestamps; otherwise all of the lot's sheets
    const since = arrival.arrived_at ? new Date(arrival.arrived_at).getTime() : null;
    const saved = (savedSheetsRaw || [])
      .filter((s) => !since || !s.created_at || new Date(s.created_at).getTime() >= since)
      .map((s) => ({
        id: s.sheet_id || s.id || s.code,
        dcm: Number(s.dcm) || 0,
        barcode: s.code || s.barcode,
        note: s.note || null,
        status: s.status || null,
        saved: true,
      }));
    return [...saved, ...localSheets].map((s, idx) => ({ ...s, sheetNo: idx + 1 }));
  }, [savedSheetsRaw, localSheets, arrival.arrived_at]);
  // The sheets added on this arrival: CONSUMED (or IN_STOCK) saved sheets plus unsaved local ones
  const listedSheets = useMemo(
    () => sheets
      .filter((s) => !s.saved || ['CONSUMED', 'IN_STOCK'].includes(String(s.status || '').toUpperCase()) || !s.status)
      .map((s, idx) => ({ ...s, sheetNo: idx + 1 })),
    [sheets]
  );
  const [sheetStatusFilter, setSheetStatusFilter] = useState('ALL'); // 'ALL' | 'IN_STOCK' | 'CONSUMED'

  const displayedSheets = useMemo(() => {
    if (sheetStatusFilter === 'ALL') return listedSheets;
    return listedSheets.filter((s) => {
      const st = String(s.status || (s.saved ? 'IN_STOCK' : '')).toUpperCase();
      return st === sheetStatusFilter;
    });
  }, [listedSheets, sheetStatusFilter]);
  const [currentSheetDcm, setCurrentSheetDcm] = useState('');
  // Total Sheets is fixed at the count entered in Add Stock — adding sheets never changes it
  // The arrival response carries it as declared_sheet_count
  const [totalSheetsCount, setTotalSheetsCount] = useState(arrival.declared_sheet_count || arrival.sheet_count || '');
  const declaredSheetCount = parseInt(totalSheetsCount, 10) || 0;
  // Total DCM declared on the arrival — approved + rejected must add up to this
  const declaredTotal = Number(arrival.declared_qty || arrival.total_qty) || 0;
  const [approvedQty, setApprovedQty] = useState(
    Number(arrival.approved_qty) ? String(arrival.approved_qty) : ''
  );
  const [rejectedQty, setRejectedQty] = useState(
    Number(arrival.rejected_qty) ? String(arrival.rejected_qty) : ''
  );
  // Digits and one decimal point only; strip leading zeros ("01" -> "1", keep "0.5")
  const toQtyInput = (v) => {
    let s = v.replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1');
    s = s.replace(/^0+(?=\d)/, '');
    return s;
  };
  // Remainder of the declared total, rounded to avoid float noise ("" when not computable)
  const remainderOf = (v) => {
    if (v === '' || !declaredTotal) return '';
    const rest = Math.max(0, declaredTotal - (Number(v) || 0));
    return String(Math.round(rest * 1000) / 1000);
  };
  const handleApprovedChange = (raw) => {
    const v = toQtyInput(raw);
    setApprovedQty(v);
    if (declaredTotal) setRejectedQty(remainderOf(v));
  };
  const handleRejectedChange = (raw) => {
    const v = toQtyInput(raw);
    setRejectedQty(v);
    if (declaredTotal) setApprovedQty(remainderOf(v));
  };
  const [thickness, setThickness] = useState(arrival.thickness || '0.6MM');
  const [note, setNote] = useState(arrival.note || '');

  // In-stock sheets only — drives Sheets DCM, the remaining/over badge, progress and the complete check
  const totalSheetsDcm = useMemo(() => {
    return listedSheets.reduce((sum, s) => sum + (Number(s.dcm) || 0), 0);
  }, [listedSheets]);

  // Sheets are verified against the approved qty once entered, otherwise the declared total
  const isNonLeather = arrival.category !== 'LEATHER';
  const approvedNum = Number(approvedQty) || 0;
  const rejectedNum = Number(rejectedQty) || 0;
  const targetDcm = approvedNum || declaredTotal;
  
  const isMatching = targetDcm > 0 && Math.abs(totalSheetsDcm - targetDcm) < 0.001;
  const isOver = targetDcm > 0 && totalSheetsDcm > targetDcm;
  // Inspection can only be completed once the entered sheets add up exactly to the approved qty
  const sheetsMatchApproved = approvedNum > 0 && Math.abs(totalSheetsDcm - approvedNum) < 0.001;
  
  const canComplete = isNonLeather 
    ? (approvedNum + rejectedNum > 0) && (!declaredTotal || Math.abs((approvedNum + rejectedNum) - declaredTotal) < 0.001)
    : sheetsMatchApproved;
    
  const completeBlockReason = isNonLeather
    ? (approvedNum + rejectedNum <= 0 ? 'Enter Approved or Rejected Qty' : 'Approved + Rejected must match declared total')
    : (approvedNum <= 0
      ? 'Enter Approved Qty to continue'
      : totalSheetsDcm < approvedNum
        ? `Sheets DCM must match Approved Qty — ${Math.round((approvedNum - totalSheetsDcm) * 1000) / 1000} DCM remaining`
        : `Sheets DCM must match Approved Qty — ${Math.round((totalSheetsDcm - approvedNum) * 1000) / 1000} DCM over`);

  const progressPercent = targetDcm > 0
    ? Math.min(100, Math.round((totalSheetsDcm / targetDcm) * 100))
    : 0;

  // Add individual sheet handler
  const handleAddSheet = async (e) => {
    if (e) e.preventDefault();
    const dcmVal = parseFloat(currentSheetDcm);
    if (isNaN(dcmVal) || dcmVal <= 0) {
      showToast?.('Please enter a valid DCM value greater than 0', 'error');
      return;
    }

    const nextIndex = listedSheets.length + 1;
    const newSheet = {
      id: `sheet-${Date.now()}-${nextIndex}`,
      sheetNo: nextIndex,
      dcm: dcmVal,
      barcode: `LOT-${String(activeLotId).slice(0, 8)}-S${String(nextIndex).padStart(2, '0')}`,
    };

    setLocalSheets((prev) => [...prev, newSheet]);
    setCurrentSheetDcm('');

    // Trigger API call POST /api/v1/materials/lots/{lot_id}/sheets if lot_id exists
    if (hasRealLot) {
      try {
        await createLotSheet({
          lotId: activeLotId,
          dcm: dcmVal,
          note: null,
        }).unwrap();
        // Now saved on the lot — swap the local copy for the server one
        await refetchSheets();
        setLocalSheets((prev) => prev.filter((s) => s.id !== newSheet.id));
      } catch (err) {
        console.warn('Sheet created locally (will complete on batch approval):', err);
      }
    }
  };

  // Inline edit / delete — saved sheets go through PATCH/DELETE /materials/sheets/{sheet_id},
  // unsaved ones are only changed locally
  const [editingSheetId, setEditingSheetId] = useState(null);
  const [editSheetDcm, setEditSheetDcm] = useState('');
  const [busySheetId, setBusySheetId] = useState(null);

  const startEditSheet = (sheet) => {
    setEditingSheetId(sheet.id);
    setEditSheetDcm(String(sheet.dcm));
  };

  const handleSaveSheet = async (sheet) => {
    const dcmVal = parseFloat(editSheetDcm);
    if (isNaN(dcmVal) || dcmVal <= 0) {
      showToast?.('Please enter a valid DCM value greater than 0', 'error');
      return;
    }
    if (!sheet.saved) {
      setLocalSheets((prev) => prev.map((s) => (s.id === sheet.id ? { ...s, dcm: dcmVal } : s)));
      setEditingSheetId(null);
      return;
    }
    setBusySheetId(sheet.id);
    try {
      await patchLotSheet({ sheetId: sheet.id, lotId: activeLotId, dcm: dcmVal }).unwrap();
      showToast?.(`Sheet ${sheet.barcode} updated to ${dcmVal} DCM`, 'success');
      setEditingSheetId(null);
    } catch (err) {
      showToast?.(errMsg(err), 'error');
    } finally {
      setBusySheetId(null);
    }
  };

  // Saved sheets ask for confirmation in an in-app modal before the DELETE call
  const [sheetToDelete, setSheetToDelete] = useState(null);

  const handleRemoveSheet = (sheet) => {
    if (!sheet.saved) {
      setLocalSheets((prev) => prev.filter((s) => s.id !== sheet.id));
      return;
    }
    setSheetToDelete(sheet);
  };

  const confirmDeleteSheet = async () => {
    const sheet = sheetToDelete;
    if (!sheet) return;
    setBusySheetId(sheet.id);
    try {
      await deleteLotSheet({ sheetId: sheet.id, lotId: activeLotId }).unwrap();
      showToast?.(`Sheet ${sheet.barcode} deleted`, 'success');
      setSheetToDelete(null);
    } catch (err) {
      showToast?.(errMsg(err), 'error');
    } finally {
      setBusySheetId(null);
    }
  };

  // Complete Arrival Handler (POST /materials/arrivals/{receipt_id}/complete)
  const handleCompleteArrival = async () => {
    const appVal = parseFloat(approvedQty) || 0;
    const rejVal = parseFloat(rejectedQty) || 0;

    if (!canComplete) {
      showToast?.(completeBlockReason, 'error');
      return;
    }

    if (appVal === 0 && rejVal === 0 && totalSheetsDcm === 0) {
      showToast?.('Please enter Approved Qty or Rejected Qty', 'error');
      return;
    }
    if (declaredTotal && appVal + rejVal > declaredTotal + 0.001) {
      showToast?.(`Approved + Rejected cannot exceed Total DCM (${declaredTotal})`, 'error');
      return;
    }

    try {
      // Keep the Total Sheets entered in Add Stock; fall back to the sheets added here if none was entered
      const computedSheetCount = declaredSheetCount || listedSheets.length;

      const payload = {
        receiptId,
        approved_qty: isNonLeather ? appVal : (appVal || totalSheetsDcm),
        rejected_qty: rejVal,
        total_qty: isNonLeather ? (appVal + rejVal) : ((appVal || totalSheetsDcm) + rejVal),
        sheet_count: isNonLeather ? 0 : computedSheetCount,
        // Sheets already on the lot were POSTed when added — only send the ones that weren't
        sheets: isNonLeather ? [] : sheets.filter((s) => !s.saved).map((s) => ({ dcm: Number(s.dcm), note: s.note || null })),
        thickness: thickness || null,
        note: note || (appVal > 0 ? 'Approved upon inspection' : 'Rejected upon inspection'),
      };

      await completeArrival(payload).unwrap();
      showToast?.(
        `Arrival completed successfully! (${payload.approved_qty} DCM approved · ${payload.rejected_qty} DCM rejected)`,
        'success'
      );
      onBack({ completed: true });
    } catch (err) {
      showToast?.(errMsg(err), 'error');
    }
  };

  return (
    <div className="bg-white p-6 rounded-3xl shadow-sm border space-y-6 max-w-4xl mx-auto animate-fade-in" style={{ borderColor: 'rgba(200,131,74,0.18)' }}>
      {/* Delete Sheet Confirm Modal (portaled so the card's animation can't offset the fixed overlay) */}
      {sheetToDelete && createPortal(
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm animate-fade-in"
          onClick={() => busySheetId !== sheetToDelete.id && setSheetToDelete(null)}
        >
          <div
            className="bg-white rounded-3xl shadow-xl border max-w-sm w-full p-6 space-y-4"
            style={{ borderColor: 'rgba(200,131,74,0.25)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-red-50 border border-red-200 flex items-center justify-center text-red-600 shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-black text-base tracking-tight" style={{ color: '#2d1f0e' }}>Delete Sheet?</h3>
                <p className="text-xs font-medium text-slate-500">This removes the sheet from the lot and cannot be undone.</p>
              </div>
            </div>

            <div className="rounded-2xl p-3 border flex items-center justify-between text-xs" style={{ background: '#fdfbf7', borderColor: 'rgba(200,131,74,0.2)' }}>
              <span className="font-mono font-black text-slate-700">{sheetToDelete.barcode}</span>
              <span className="font-black text-amber-900">{sheetToDelete.dcm} <span className="text-[10px] text-slate-400">DCM</span></span>
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={confirmDeleteSheet}
                disabled={busySheetId === sheetToDelete.id}
                className="flex-1 h-10 rounded-xl font-black text-xs uppercase text-white bg-red-600 hover:bg-red-700 disabled:opacity-50 flex items-center justify-center gap-1.5 transition-all"
              >
                {busySheetId === sheetToDelete.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <><Trash2 className="w-3.5 h-3.5" /> Delete</>}
              </button>
              <button
                type="button"
                onClick={() => setSheetToDelete(null)}
                disabled={busySheetId === sheetToDelete.id}
                className="h-10 px-4 rounded-xl font-bold text-xs uppercase text-slate-500 bg-slate-100 hover:bg-slate-200 disabled:opacity-50"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Header with Back Button */}
      <div className="flex items-center justify-between border-b pb-4" style={{ borderColor: 'rgba(200,131,74,0.15)' }}>
        <button
          onClick={onBack}
          className="flex items-center gap-1.5 text-xs font-black text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 px-3 py-1.5 rounded-xl transition-all"
        >
          <ArrowLeft className="w-4 h-4" /> Back to Arrivals
        </button>

        <div className="text-right">
          <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 block">Receipt ID</span>
          <span className="font-mono text-xs font-bold text-slate-800">{receiptId}</span>
        </div>
      </div>

      {/* Fields (Article, Colour, Thickness, Supplier) - NO TOP DCM FIELD */}
      <div>
        <div className="text-[10px] font-black uppercase tracking-wider text-slate-400 mb-2">Arrival Details</div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="text-xs font-black text-slate-700 block mb-1">Article / Material Name *</label>
            <input
              type="text"
              readOnly
              value={arrival.article || ''}
              className="w-full h-10 px-3.5 border rounded-xl text-xs font-bold bg-slate-50 text-slate-800 focus:outline-none"
              style={{ borderColor: 'rgba(200,131,74,0.2)' }}
            />
          </div>

          <div>
            <label className="text-xs font-black text-slate-700 block mb-1">Colour *</label>
            <input
              type="text"
              readOnly
              value={arrival.colour || ''}
              className="w-full h-10 px-3.5 border rounded-xl text-xs font-bold bg-slate-50 text-slate-800 focus:outline-none"
              style={{ borderColor: 'rgba(200,131,74,0.2)' }}
            />
          </div>

          <div>
            <label className="text-xs font-black text-slate-700 block mb-1">Thickness</label>
            <input
              type="text"
              value={thickness}
              disabled={isAlreadyCompleted}
              onChange={(e) => setThickness(e.target.value)}
              placeholder="e.g. 0.6MM"
              className="w-full h-10 px-3.5 border rounded-xl text-xs font-bold bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-500/20"
              style={{ borderColor: 'rgba(200,131,74,0.3)' }}
            />
          </div>

          <div>
            <label className="text-xs font-black text-slate-700 block mb-1">Inspection Note (optional)</label>
            <input
              type="text"
              value={note}
              disabled={isAlreadyCompleted}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g. Batch quality check passed"
              className="w-full h-10 px-3.5 border rounded-xl text-xs font-bold bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-500/20"
              style={{ borderColor: 'rgba(200,131,74,0.3)' }}
            />
          </div>
        </div>
      </div>

      {/* Side-by-side: Approved Qty (DCM) & Rejected Qty (DCM) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label className="text-xs font-black text-slate-700 block mb-1.5">
            Approved Qty (DCM) <span className="font-semibold text-slate-500">— Enter total received DCM *</span>
          </label>
          <input
            type="text"
            inputMode="decimal"
            disabled={isAlreadyCompleted}
            placeholder={declaredTotal ? `Enter approved DCM (max ${declaredTotal})` : 'Enter approved DCM (e.g. 10000)'}
            value={approvedQty}
            onChange={(e) => handleApprovedChange(e.target.value)}
            className="w-full h-11 px-3.5 border rounded-xl text-sm font-bold text-slate-800 bg-white focus:outline-none focus:ring-2 focus:ring-amber-500/20"
            style={{ borderColor: 'rgba(200,131,74,0.3)' }}
          />
        </div>

        <div>
          <label className="text-xs font-black text-slate-700 block mb-1.5">
            Rejected Qty (DCM) <span className="font-semibold text-slate-500">(optional)</span>
          </label>
          <input
            type="text"
            inputMode="decimal"
            disabled={isAlreadyCompleted}
            placeholder={declaredTotal ? 'Auto-filled from Total DCM − Approved' : 'Enter rejected DCM (e.g. 0)'}
            value={rejectedQty}
            onChange={(e) => handleRejectedChange(e.target.value)}
            className="w-full h-11 px-3.5 border rounded-xl text-sm font-bold text-slate-800 bg-white focus:outline-none focus:ring-2 focus:ring-amber-500/20"
            style={{ borderColor: 'rgba(200,131,74,0.3)' }}
          />
        </div>
      </div>

      {/* Sheet-wise DCM Entry */}
      {!isNonLeather && (
      <div className="rounded-2xl border p-5 space-y-4" style={{ background: '#faf7f2', borderColor: 'rgba(200,131,74,0.25)' }}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-xs font-black uppercase tracking-wider text-slate-800 flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-amber-700" /> SHEET-WISE DCM ENTRY
            </h3>
            <p className="text-[11px] font-medium text-slate-500 mt-0.5">
              Enter DCM for each incoming leather sheet.
            </p>
          </div>
        </div>

        {/* Input Row: Sheet X | DCM [Input] [+ Add] */}
        {!isAlreadyCompleted && (
          <form onSubmit={handleAddSheet} className="flex flex-wrap items-center gap-2.5">
            <span className="text-xs font-black text-slate-700 min-w-[100px] shrink-0">
              Sheet {listedSheets.length + 1} &nbsp;|&nbsp; DCM
            </span>
            <div className="flex-1 min-w-[200px]">
              <input
                type="number"
                step="any"
                placeholder="Enter DCM (e.g. 246)"
                value={currentSheetDcm}
                onChange={(e) => setCurrentSheetDcm(e.target.value)}
                className="w-full h-10 px-3 border rounded-xl text-xs font-bold text-slate-800 bg-white focus:outline-none focus:ring-2 focus:ring-amber-500/20"
                style={{ borderColor: 'rgba(200,131,74,0.3)' }}
              />
            </div>
            <button
              type="submit"
              className="h-10 px-5 rounded-xl font-black text-xs uppercase text-white shadow-xs hover:brightness-105 active:scale-[0.98] transition-all flex items-center gap-1.5"
              style={{ background: '#c8834a' }}
            >
              <Plus className="w-4 h-4" /> Add
            </button>
          </form>
        )}

        {/* Grid: Left = Sheet list | Right = Clean Summary Box */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-start pt-2">
          <div className="md:col-span-7 bg-white rounded-2xl border p-3 shadow-xs space-y-2 max-h-[280px] overflow-y-auto" style={{ borderColor: 'rgba(200,131,74,0.18)' }}>
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
              <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider">
                Sheets ({listedSheets.length})
              </span>
              <div className="flex items-center gap-1">
                {[
                  { key: 'ALL', label: 'All' },
                  { key: 'IN_STOCK', label: 'In Stock' },
                  { key: 'CONSUMED', label: 'Consumed' },
                ].map(({ key, label }) => {
                  const count = key === 'ALL'
                    ? listedSheets.length
                    : listedSheets.filter((s) => String(s.status || (s.saved ? 'IN_STOCK' : '')).toUpperCase() === key).length;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setSheetStatusFilter(key)}
                      className={`text-[10px] font-black px-2 py-0.5 rounded-md transition-all ${
                        sheetStatusFilter === key
                          ? 'bg-amber-700 text-white shadow-xs'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      {label} ({count})
                    </button>
                  );
                })}
              </div>
            </div>

            {displayedSheets.length === 0 ? (
              <div className="py-7 text-center text-xs font-bold text-slate-400">
                {sheetStatusFilter === 'ALL'
                  ? <>No sheets entered yet. Enter DCM above and click <span className="text-amber-800 font-black">+ Add</span>.</>
                  : `No ${sheetStatusFilter === 'IN_STOCK' ? 'in-stock' : 'consumed'} sheets found.`}
              </div>
            ) : (
              displayedSheets.map((sheet) => (
                <div
                  key={sheet.id || sheet.barcode}
                  className="flex items-center justify-between px-3 py-2.5 rounded-xl border bg-slate-50/50 hover:bg-amber-50/40 transition-all text-xs"
                  style={{ borderColor: 'rgba(200,131,74,0.12)' }}
                >
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-black text-slate-700 w-16 shrink-0">
                      Sheet {sheet.sheetNo}
                    </span>
                    <span className="font-mono text-[10px] font-bold text-slate-400 bg-white px-2 py-0.5 rounded border border-slate-200 shrink-0">
                      {sheet.barcode}
                    </span>
                    {sheet.saved && (
                      <span className={`text-[9px] font-black uppercase px-2 py-0.5 rounded-md border shrink-0 ${
                        String(sheet.status || '').toUpperCase() === 'CONSUMED'
                          ? 'bg-amber-100 text-amber-800 border-amber-300'
                          : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      }`}>
                        {String(sheet.status || '').toUpperCase() === 'CONSUMED' ? 'CONSUMED' : 'IN STOCK'}
                      </span>
                    )}
                  </div>

                  {editingSheetId === sheet.id ? (
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        inputMode="decimal"
                        autoFocus
                        value={editSheetDcm}
                        onChange={(e) => setEditSheetDcm(toQtyInput(e.target.value))}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') handleSaveSheet(sheet);
                          if (e.key === 'Escape') setEditingSheetId(null);
                        }}
                        className="w-20 h-7 px-2 border rounded-lg text-xs font-bold text-slate-800 bg-white focus:outline-none focus:ring-2 focus:ring-amber-500/20"
                        style={{ borderColor: 'rgba(200,131,74,0.4)' }}
                      />
                      <button
                        type="button"
                        onClick={() => handleSaveSheet(sheet)}
                        disabled={busySheetId === sheet.id}
                        className="p-1 rounded-lg text-emerald-600 hover:bg-emerald-50 transition-colors disabled:opacity-50"
                        title="Save"
                      >
                        {busySheetId === sheet.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingSheetId(null)}
                        className="p-1 rounded-lg text-slate-400 hover:bg-slate-100 transition-colors"
                        title="Cancel"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2">
                      <span className="font-black text-amber-900">
                        {sheet.dcm} <span className="text-[10px] text-slate-400 font-bold">DCM</span>
                      </span>
                      {!isAlreadyCompleted && (
                        <>
                          <button
                            type="button"
                            onClick={() => startEditSheet(sheet)}
                            disabled={busySheetId === sheet.id}
                            className="p-1 rounded-lg text-slate-400 hover:text-amber-700 hover:bg-amber-50 transition-colors disabled:opacity-50"
                            title="Edit sheet DCM"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRemoveSheet(sheet)}
                            disabled={busySheetId === sheet.id}
                            className="p-1 rounded-lg text-slate-400 hover:text-red-500 hover:bg-red-50 transition-colors disabled:opacity-50"
                            title="Delete sheet"
                          >
                            {busySheetId === sheet.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>

          <div className="md:col-span-5 bg-white rounded-2xl border p-4 shadow-xs space-y-3" style={{ borderColor: 'rgba(200,131,74,0.18)' }}>
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-black uppercase tracking-wider text-slate-500">TOTAL SHEETS</span>
                <span className="text-xl font-black text-slate-800">{declaredSheetCount || '—'}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-black uppercase tracking-wider text-emerald-700">APPROVED SHEETS</span>
                <span className={`text-sm font-black ${declaredSheetCount && listedSheets.length > declaredSheetCount ? 'text-red-600' : 'text-emerald-700'}`}>
                  {listedSheets.length}
                  {declaredSheetCount > 0 && <span className="text-[10px] text-slate-400"> / {declaredSheetCount}</span>}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-black uppercase tracking-wider text-slate-500">TOTAL DCM</span>
                <span className="text-2xl font-black text-amber-900">
                  {declaredTotal.toLocaleString()} <span className="text-xs text-amber-700">DCM</span>
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-black uppercase tracking-wider text-emerald-700">APPROVED</span>
                <span className="text-sm font-black text-emerald-700">
                  {approvedNum.toLocaleString()} <span className="text-[10px]">DCM</span>
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-black uppercase tracking-wider text-red-600">REJECTED</span>
                <span className="text-sm font-black text-red-600">
                  {rejectedNum.toLocaleString()} <span className="text-[10px]">DCM</span>
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-black uppercase tracking-wider text-slate-500">SHEETS DCM</span>
                <span className="text-sm font-black text-slate-700">
                  {totalSheetsDcm.toLocaleString()} <span className="text-[10px]">DCM</span>
                </span>
              </div>
            </div>

            <div className="pt-2 border-t" style={{ borderColor: 'rgba(200,131,74,0.15)' }}>
              {targetDcm === 0 ? (
                <span className="text-[11px] font-bold text-slate-400 flex items-center gap-1">
                  Enter DCM below to verify target
                </span>
              ) : isMatching ? (
                <span className="text-[11px] font-black text-emerald-700 bg-emerald-100/70 border border-emerald-300 px-2.5 py-1 rounded-lg flex items-center gap-1.5 w-fit">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> Matches DCM exactly
                </span>
              ) : isOver ? (
                <span className="text-[11px] font-black text-red-700 bg-red-100/70 border border-red-300 px-2.5 py-1 rounded-lg flex items-center gap-1.5 w-fit">
                  {(totalSheetsDcm - targetDcm).toLocaleString()} DCM over total
                </span>
              ) : (
                <span className="text-[11px] font-black text-amber-800 bg-amber-100/70 border border-amber-300 px-2.5 py-1 rounded-lg flex items-center gap-1.5 w-fit">
                  {(targetDcm - totalSheetsDcm).toLocaleString()} DCM remaining
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Verification Progress Bar */}
        <div className="pt-2">
          <div className="flex items-center justify-between text-xs font-black mb-1.5">
            <span className={isMatching ? 'text-emerald-700 flex items-center gap-1' : 'text-slate-600'}>
              {`${listedSheets.length} sheets (${totalSheetsDcm} / ${targetDcm || 0} DCM)`}
            </span>
            <span className="font-bold text-slate-500 text-[11px]">{progressPercent}%</span>
          </div>

          <div className="w-full h-2.5 rounded-full bg-slate-200 overflow-hidden">
            <div
              className={`h-full transition-all duration-300 ${isMatching ? 'bg-emerald-500' : isOver ? 'bg-red-500' : 'bg-amber-600'
                }`}
              style={{ width: `${progressPercent}%` }}
            />
          </div>
        </div>
      </div>
      )}

      {/* Bottom Action: Complete Inspection (POST /materials/arrivals/{receipt_id}/complete) */}
      {!isAlreadyCompleted ? (
        <div className="pt-2">
          <button
            type="button"
            onClick={handleCompleteArrival}
            disabled={isCompleting || !canComplete}
            className="w-full h-12 rounded-2xl font-black text-xs uppercase tracking-wider text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-emerald-600 disabled:hover:brightness-100 flex items-center justify-center gap-2 cursor-pointer shadow-md hover:brightness-105 transition-all"
          >
            {isCompleting ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4 text-white" />}
            Complete Inspection ({approvedNum} DCM Approved · {rejectedNum} DCM Rejected)
          </button>
          {!canComplete && (
            <p className="text-[11px] font-bold text-amber-800 text-center mt-2 flex items-center justify-center gap-1">
              <ShieldAlert className="w-3.5 h-3.5" /> {completeBlockReason}
            </p>
          )}
        </div>
      ) : (
        <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-2xl text-emerald-800 text-xs font-black flex items-center gap-2">
          <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
          <span>This arrival has already been inspected & completed. Stock is available in the Lot Directory.</span>
        </div>
      )}
    </div>
  );
}
