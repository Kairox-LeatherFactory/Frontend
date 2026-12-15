'use client';
import { useState, useEffect, useCallback, useMemo, useRef, useEffectEvent } from 'react';
import { createPortal } from 'react-dom';
import { Search, Loader2, ChevronRight, Trash2, Pencil } from 'lucide-react';
import { useGetMaterialSpecQuery, useGetMaterialLotsQuery, useLazyGetMaterialLotsQuery, useLazyGetMaterialLotQuery, useRetireMaterialLotMutation, useGetSuppliersQuery }
 from '@/store/slices/materialApiSlice';
import { errMsg, MultiSelectFilterCombobox, CATEGORY_SUBTYPES } from './shared';

import { LotDetail } from './LotDetailModal';
export  function LotListScreen({showToast, canEdit, canAdjust, onReceive }) {
  
const [triggerGetLots] = useLazyGetMaterialLotsQuery(); // For load() list
const [triggerGetLot] = useLazyGetMaterialLotQuery();   // For openDetail() click
const [retireMaterialLot, { isLoading: isRetiring }] = useRetireMaterialLotMutation();
const [retireTargetLot, setRetireTargetLot] = useState(null);
const { data: suppliers = [] } = useGetSuppliersQuery();
const supplierMap = useMemo(
  () => new Map(suppliers.map((s) => [String(s.id || s.supplier_id), s.name])),
  [suppliers]
);

    const [category, setCategory] = useState('LEATHER');
  const [subtype, setSubtype] = useState('');

  const EMPTY_FILTERS = { article: [], colour: [], thickness: [], size: [] };
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [lots, setLots] = useState([]);
  const [serverOptions, setServerOptions] = useState(null);
  const [totalServerLots, setTotalServerLots] = useState(null);
  const [hasMoreServerFlag, setHasMoreServerFlag] = useState(false);
  const [page, setPage] = useState(1);
  const PER_PAGE = 20;
  const [visibleCount, setVisibleCount] = useState(PER_PAGE);
  const loadMoreRef = useRef(null);

  const lotDateOf = (l) => l?.created_at || l?.arrived_at || l?.material_added_date || l?.added_at || null;
  const lotPriceOf = (l) => (
    category === 'LEATHER'
      ? (l?.dcm_price ?? l?.unit_price ?? l?.price ?? l?.rate ?? null)
      : (l?.price ?? l?.unit_price ?? l?.rate ?? l?.dcm_price ?? null)
  );

  const hasActiveFilters = useMemo(
    () => Object.values(filters).some((arr) => Array.isArray(arr) && arr.length > 0),
    [filters]
  );

  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [selectedId, setSelectedId] = useState(null);
  // Sheet counts only apply to leather hides.
  const showSheets = category === 'LEATHER';
  const { data: spec } = useGetMaterialSpecQuery({ category, subtype }, { skip: !category });
  const { data: lotsRes } = useGetMaterialLotsQuery(
    { category, subtype: subtype || undefined },
    { skip: !category || !hasActiveFilters }
  );
  const availableLots = useMemo(
    () => (lotsRes?.lots?.length ? lotsRes.lots : lots),
    [lotsRes, lots]
  );

  const filteredLots = useMemo(() => {
    const source = hasActiveFilters ? availableLots : lots;
    const matched = source.filter((l) =>
      Object.entries(filters).every(([key, selected]) => {
        if (!Array.isArray(selected) || selected.length === 0) return true;
        return selected.includes(String(l[key] ?? ''));
      })
    );
    return [...matched].sort((a, b) => {
      const dA = lotDateOf(a);
      const dB = lotDateOf(b);
      if (dA && dB) return new Date(dB) - new Date(dA);
      if (dB) return 1;
      if (dA) return -1;
      return String(b?.barcode || b?.lot_id || '').localeCompare(String(a?.barcode || a?.lot_id || ''));
    });
  }, [hasActiveFilters, availableLots, lots, filters]);

  const totalLots = hasActiveFilters
    ? filteredLots.length
    : (typeof totalServerLots === 'number' ? totalServerLots : filteredLots.length);
  const hasMoreServer = !hasActiveFilters && (
    hasMoreServerFlag || (typeof totalServerLots === 'number' && lots.length < totalServerLots)
  );
  const hasMoreLocal = visibleCount < filteredLots.length;
  const hasMore = hasMoreServer || hasMoreLocal;

  const pagedLots = useMemo(
    () => filteredLots.slice(0, visibleCount),
    [filteredLots, visibleCount]
  );

  // Back to the first PER_PAGE rows whenever filters/category/subtype change
  // (adjusted during render instead of in an effect).
  const [visibleFor, setVisibleFor] = useState({ filters, category, subtype });
  if (visibleFor.filters !== filters || visibleFor.category !== category || visibleFor.subtype !== subtype) {
    setVisibleFor({ filters, category, subtype });
    setVisibleCount(PER_PAGE);
  }
  const getFilterOptions = (field) => {
    if (!hasActiveFilters && Array.isArray(serverOptions?.[field]) && serverOptions[field].length > 0) {
      return [...serverOptions[field]].sort().map((v) => ({ value: String(v), label: String(v) }));
    }
    if (!availableLots.length) return [];
    if (field === 'article') {
      const set = new Set(availableLots.map((l) => l.article).filter(Boolean));
      return Array.from(set).sort().map((a) => ({ value: a, label: a }));
    }
    if (field === 'colour') {
      const selectedArticles = filters.article || [];
      const filtered = selectedArticles.length > 0
        ? availableLots.filter((l) => selectedArticles.includes(l.article))
        : availableLots;
      const set = new Set(filtered.map((l) => l.colour).filter(Boolean));
      return Array.from(set).sort().map((c) => ({ value: c, label: c }));
    }
    if (field === 'thickness') {
      const set = new Set(availableLots.map((l) => l.thickness).filter(Boolean));
      return Array.from(set).sort().map((t) => ({ value: t, label: t }));
    }
    if (field === 'size') {
      const set = new Set(availableLots.map((l) => l.size).filter(Boolean));
      return Array.from(set).sort().map((s) => ({ value: s, label: s }));
    }
    return [];
  };

  // Fires the request for one page; state is only touched once it settles.
  const fetchPage = useCallback((pageNum) => {
    const params = {
      category,
      subtype: subtype || undefined,
      limit: PER_PAGE,
      offset: (pageNum - 1) * PER_PAGE,
    };
    Object.keys(params).forEach((k) => { if (params[k] === undefined || params[k] === '') delete params[k]; });
    return triggerGetLots(params).unwrap()
      .then((res) => {
        if (res?.options) setServerOptions(res.options);
        const items = res?.lots || res?.items || [];
        const total = typeof res?.total === 'number'
          ? res.total
          : (typeof res?.count === 'number' && !res?.has_more && pageNum === 1 && items.length < PER_PAGE ? res.count : null);
        setTotalServerLots(total);
        setHasMoreServerFlag(Boolean(res?.has_more));
        setPage(pageNum);
        if (pageNum === 1) {
          setVisibleCount(PER_PAGE);
          setLots(items);
        } else {
          setLots((prev) => {
            const seen = new Set(prev.map((l) => l.lot_id));
            const next = [...prev];
            for (const l of items) {
              if (!seen.has(l.lot_id)) {
                seen.add(l.lot_id);
                next.push(l);
              }
            }
            return next;
          });
        }
      })
      .catch((e) => { showToast(errMsg(e), 'error'); })
      .finally(() => {
        setLoading(false);
        setLoadingMore(false);
      });
  }, [category, subtype, showToast, triggerGetLots]);

  const loadPage = useCallback((pageNum = 1) => {
    if (!category) return;
    if (pageNum === 1) setLoading(true);
    else setLoadingMore(true);
    return fetchPage(pageNum);
  }, [category, fetchPage]);

  const load = useCallback(() => loadPage(1), [loadPage]);

  // Load page 1 on mount and whenever category/subtype change. The spinner is
  // switched on during render (below) so the effect itself only fetches.
  const [listFor, setListFor] = useState(null);
  if (!listFor || listFor.category !== category || listFor.subtype !== subtype) {
    setListFor({ category, subtype });
    if (category) setLoading(true);
  }
  const loadFirstPage = useEffectEvent(() => {
    if (category) fetchPage(1);
  });
  useEffect(() => {
    loadFirstPage();
  }, [category, subtype]);

  useEffect(() => {
    if (!hasMore || loading || loadingMore) return;
    const el = loadMoreRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          if (hasMoreLocal) {
            setVisibleCount((c) => c + PER_PAGE);
          } else if (hasMoreServer) {
            setVisibleCount((c) => c + PER_PAGE);
            loadPage(page + 1);
          }
        }
      },
      { rootMargin: '120px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [hasMore, hasMoreLocal, hasMoreServer, loading, loadingMore, page, loadPage]);

  const [detailLot, setDetailLot] = useState(null);
  const [detailStartEditing, setDetailStartEditing] = useState(false);
  const openDetail = async (lotId, startEditing = false) => {
    setSelectedId(lotId);
    setDetailStartEditing(Boolean(startEditing));
    try {
     const full = await triggerGetLot(lotId).unwrap();
      setDetailLot(full);
    } catch (e) { showToast(errMsg(e), 'error'); }
  };

  const handleConfirmRetire = async () => {
    if (!retireTargetLot?.lot_id) return;
    try {
      const res = await retireMaterialLot(retireTargetLot.lot_id).unwrap();
      showToast(res?.message || `Lot ${retireTargetLot.barcode || ''} retired successfully.`, 'success');
      setRetireTargetLot(null);
      load();
    } catch (e) {
      showToast(errMsg(e), 'error');
    }
  };

  return (
    <div className="space-y-5">
      {/* Pill-based browsing, not a form — this screen is "look through
          everything", Stock Hub is "check one spec". */}
      <div className="flex flex-wrap gap-2">
        {['LEATHER', 'LINING', 'ACCESSORY'].map((c) => (
          <button key={c} onClick={() => { setCategory(c); setSubtype(''); setFilters(EMPTY_FILTERS); }}
            className={`h-9 px-4 rounded-full font-black text-xs uppercase transition-all ${category === c ? 'text-white shadow-sm' : 'text-slate-500 bg-white border'}`}
            style={category === c ? { background: '#c8834a' } : { borderColor: 'rgba(200,131,74,0.2)' }}>
            {c}
          </button>
        ))}
        {(CATEGORY_SUBTYPES[category] || []).map((s) => (
          <button key={s} onClick={() => { setSubtype(subtype === s ? '' : s); setFilters(EMPTY_FILTERS); }}
            className={`h-9 px-3 rounded-full font-bold text-[11px] transition-all ${subtype === s ? 'text-white' : 'text-slate-400 bg-slate-50'}`}
            style={subtype === s ? { background: '#a86022' } : {}}>
            {s}
          </button>
        ))}
      </div>

      {spec && spec.filters.length > 0 && (
        <div className="space-y-2 bg-slate-50 p-3 rounded-2xl border" style={{ borderColor: 'rgba(200,131,74,0.1)' }}>
          <div className="flex flex-wrap gap-2 items-center">
            <Search className="w-4 h-4 text-slate-400 shrink-0 ml-1" />
            {spec.filters.map((f) => (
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
            <button onClick={load} className="h-9 px-4 rounded-xl font-black text-xs uppercase text-white flex items-center gap-1.5 ml-auto shadow-xs hover:brightness-105 active:scale-[0.98] transition-all cursor-pointer" style={{ background: '#c8834a' }}>
              {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />} Refresh
            </button>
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

      <div className="bg-white rounded-3xl shadow-sm border overflow-hidden" style={{ borderColor: 'rgba(200,131,74,0.15)' }}>
        <table className="w-full text-xs">
          <thead>
            <tr className="border-b text-left text-[11px] font-black uppercase tracking-wider text-slate-500 bg-slate-50/60" style={{ borderColor: 'rgba(200,131,74,0.12)' }}>
              <th className="p-3.5">Barcode</th>
              <th className="p-3.5">Material</th>
              <th className="p-3.5">Colour</th>
              <th className="p-3.5">Thickness / Size</th>
              {showSheets && <th className="p-3.5 text-right">Sheets</th>}
              <th className="p-3.5 text-right">Stocks</th>
              <th className="p-3.5 text-right">Ready to Use</th>
              <th className="p-3.5 text-right">{category === 'LEATHER' ? 'Unit Price (₹/dcm)' : 'Unit Price'}</th>
              <th className="p-3.5 text-right">Total Value</th>
              <th className="p-3.5">Supplier</th>
              <th className="p-3.5">Date</th>
              <th className="p-3.5"></th>
            </tr>
          </thead>
          <tbody className="divide-y" style={{ borderColor: 'rgba(200,131,74,0.08)' }}>
            {pagedLots.map((l) => (
              <tr key={l.lot_id} onClick={() => openDetail(l.lot_id)} className={`cursor-pointer hover:bg-amber-50/40 transition-colors ${selectedId === l.lot_id ? 'bg-amber-50/60' : ''}`}>
                <td className="p-3.5 font-mono font-bold text-slate-500 flex items-center gap-1.5">
                  {l.barcode}
                  {l.last_used_for_sku && (
                    <span className="text-[9px] font-black text-amber-800 bg-amber-100 px-1.5 py-0.5 rounded uppercase">Last Used</span>
                  )}
                </td>
                <td className="p-3.5 font-black text-slate-800">{l.article}</td>
                <td className="p-3.5 text-slate-600 font-bold">{l.colour}</td>
                <td className="p-3.5 text-slate-500 font-medium">{l.thickness || l.size || '—'}</td>
                {showSheets && <td className="p-3.5 text-right font-bold text-slate-700">{l.sheets_arrived ?? 0}</td>}
                <td className="p-3.5 text-right font-bold text-slate-700">
                  <div>{l.on_hand.toFixed(1)} {l.uom}</div>
                  {(l.last_edited_at || l.quantity_edited_at || l.last_adjusted_at) && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        openDetail(l.lot_id);
                      }}
                      className="block ml-auto text-[10px] font-semibold text-[#a86022] hover:underline mt-0.5 cursor-pointer"
                      title="Click to view quantity edit history"
                    >
                      Last edited: {new Date(l.last_edited_at || l.quantity_edited_at || l.last_adjusted_at).toLocaleDateString('en-GB')}
                    </button>
                  )}
                </td>
                <td className="p-3.5 text-right">
                  {l.available === 0 ? (
                    <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-black uppercase text-red-700 bg-red-50 border border-red-200">
                      Out of Stock
                    </span>
                  ) : (
                    <span className="font-black text-emerald-600 text-xs">
                      {l.available.toFixed(1)} {l.uom}
                    </span>
                  )}
                </td>
                <td className="p-3.5 text-right font-bold text-slate-700">
                  {lotPriceOf(l) != null ? `₹${Number(lotPriceOf(l)).toLocaleString(undefined, { maximumFractionDigits: 2 })}` : '—'}
                </td>
                <td className="p-3.5 text-right font-black text-emerald-700">
                  {(() => {
                    const price = lotPriceOf(l);
                    const totalVal = l.total_value != null ? l.total_value : (price != null ? Number(l.on_hand || 0) * Number(price) : null);
                    return totalVal != null ? `₹${Number(totalVal).toLocaleString(undefined, { maximumFractionDigits: 2 })}` : '—';
                  })()}
                </td>
                <td className="p-3.5 text-slate-600 font-bold">
                  {l.supplier_name || supplierMap.get(String(l.supplier_id || '')) || '—'}
                </td>
                <td className="p-3.5 text-slate-500 font-medium whitespace-nowrap">
                  {lotDateOf(l) ? new Date(lotDateOf(l)).toLocaleDateString('en-GB') : '—'}
                </td>
                <td className="p-3.5 text-right" onClick={(e) => e.stopPropagation()}>
                  <div className="flex items-center justify-end gap-1">
                    {canEdit && l.is_active !== false && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          openDetail(l.lot_id, true);
                        }}
                        title={`Edit ${l.barcode}`}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-[#a86022] hover:bg-amber-50 transition-colors cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5 text-[#c8834a]" />
                      </button>
                    )}
                    {canAdjust && l.is_active !== false && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setRetireTargetLot(l);
                        }}
                        title={`Retire ${l.barcode}`}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5 text-rose-500" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openDetail(l.lot_id)}
                      className="p-1 text-slate-300 hover:text-slate-600 cursor-pointer"
                      title="View Details"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
            {filteredLots.length === 0 && !loading && (
              <tr>
                <td colSpan={showSheets ? 10 : 9} className="p-8 text-center text-xs font-bold text-slate-400">
                  No materials found matching your filters.
                </td>
              </tr>
            )}
          </tbody>
        </table>
        <div ref={loadMoreRef} className="px-4 py-3 border-t flex items-center justify-between text-xs font-semibold text-slate-400" style={{ borderColor: 'rgba(200,131,74,0.12)' }}>
          <span>
            Showing {pagedLots.length} of {totalLots} lots
          </span>
          {(loading || loadingMore) ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin text-[#c8834a]" />
          ) : null}
        </div>
      </div>

      {detailLot && (
        <LotDetail lot={detailLot} initialEditing={detailStartEditing} onClose={() => { setDetailLot(null); setDetailStartEditing(false); }} showToast={showToast}
          canEdit={canEdit} canAdjust={canAdjust}
          onReceive={onReceive ? (lot) => {
            setDetailLot(null);
            onReceive({
              lotId: lot.lot_id,
              barcode: lot.barcode,
              article: lot.article,
              colour: lot.colour,
              supplierId: lot.supplier_id || lot.supplier_name,
              supplierName: lot.supplier_name,
              category: lot.category,
              uom: lot.uom,
              thickness: lot.thickness,
              size: lot.size,
              on_hand: lot.on_hand,
              available: lot.available,
            });
          } : null}
          onChanged={() => { load(); openDetail(detailLot.lot_id); }} />
      )}

      {/* Retire Lot Confirmation Modal */}
      {retireTargetLot && typeof document !== 'undefined' && createPortal(
        <div className="fixed inset-0 z-[999999] flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4 animate-fade-in" onClick={() => !isRetiring && setRetireTargetLot(null)}>
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-100 w-full max-w-sm p-6 space-y-4" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center gap-3 pb-3 border-b border-slate-100">
              <div className="w-10 h-10 rounded-xl bg-rose-50 border border-rose-100 flex items-center justify-center text-rose-500 shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h3 className="text-base font-black text-slate-900 leading-tight">Retire Material Lot</h3>
                <p className="text-[10px] font-mono font-bold text-slate-400 mt-0.5 truncate">{retireTargetLot.barcode} · {retireTargetLot.article}</p>
              </div>
            </div>

            <div className="space-y-1 py-1">
              <p className="text-xs text-slate-700 leading-relaxed font-semibold">
                Are you sure you want to retire this lot?
              </p>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                Its barcode will be deactivated, but cutting and consumption history will be preserved.
              </p>
            </div>

            <div className="flex gap-2.5 pt-2 border-t border-slate-100">
              <button
                type="button"
                disabled={isRetiring}
                onClick={() => setRetireTargetLot(null)}
                className="flex-1 py-2.5 px-4 bg-slate-100 hover:bg-slate-200 text-slate-700 font-extrabold text-xs rounded-xl transition-all cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isRetiring}
                onClick={handleConfirmRetire}
                className="flex-1 py-2.5 px-4 bg-rose-600 hover:bg-rose-700 text-white font-extrabold text-xs rounded-xl transition-all cursor-pointer shadow-md active:scale-95 disabled:opacity-50 flex items-center justify-center gap-2"
              >
                {isRetiring ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" /> Retiring...
                  </>
                ) : (
                  <>
                    <Trash2 className="w-3.5 h-3.5" /> Retire Lot
                  </>
                )}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
