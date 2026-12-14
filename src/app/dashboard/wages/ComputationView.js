// wages page run engine code
'use client';
import { useState, useEffect, useEffectEvent, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import {
  useLazyGetWageOrdersQuery,
  useLazyGetWageStylesQuery,
  useComputeWageRunMutation,
  useCloseWageRunMutation,
  useReopenWageRunMutation,
  useRecomputeWageRunMutation,
  useDeleteWageRunMutation,
  useLazyGetWageRunBreakdownQuery,
  useLazyGetWageLedgerQuery
} from '@/store/slices/apiSlice';

import {
  Loader2, Activity, Calendar, Search, ChevronRight, RefreshCw, Lock, Unlock,
  Coins, Package, Scissors, Users, Trash2
} from 'lucide-react';
import { Toast, StatusBadge, Money, SearchCombobox } from './shared';

// `mounted` via useSyncExternalStore: false on the server and during
// hydration, true afterwards — so browser-only values (the current date)
// are only read after mount, exactly like the old mount effects.
const subscribeNoop = () => () => {};

// Default period: first of the current month → today (same expressions as before).
function getDefaultPeriod() {
  const today = new Date();
  const firstDay = new Date(today.getFullYear(), today.getMonth(), 1);
  return { start: firstDay.toISOString().split('T')[0], end: today.toISOString().split('T')[0] };
}

export default function ComputationView() {
    const [triggerGetWageOrders] = useLazyGetWageOrdersQuery();
  const [triggerGetWageStyles] = useLazyGetWageStylesQuery();
  const [computeWageRunMut] = useComputeWageRunMutation();
  const [closeWageRunMut] = useCloseWageRunMutation();
  const [reopenWageRunMut] = useReopenWageRunMutation();
  const [recomputeWageRunMut] = useRecomputeWageRunMutation();
  const [deleteWageRunMut] = useDeleteWageRunMutation();
  const [triggerGetWageRunBreakdown] = useLazyGetWageRunBreakdownQuery();
  const [triggerGetWageLedger] = useLazyGetWageLedgerQuery();

  const [runKind, setRunKind] = useState('piece'); // 'piece' | 'monthly'
  const [scopeType, setScopeType] = useState('factory'); // 'factory' | 'order' | 'style'
  const [orderNumber, setOrderNumber] = useState('');
  const [styleCode, setStyleCode] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  // Picker options — browse instead of typing an exact code from memory.
  const [orderOptions, setOrderOptions] = useState([]);
  const [orderOptionsLoading, setOrderOptionsLoading] = useState(false);
  const [styleOptions, setStyleOptions] = useState([]);
  const [styleOptionsLoading, setStyleOptionsLoading] = useState(false);

  const [isComputing, setIsComputing] = useState(false);
  const [run, setRun] = useState(null); // { run_id, status, reopen_count, ... }
  const [breakdown, setBreakdown] = useState(null);
  const [breakdownTab, setBreakdownTab] = useState('style'); // style | stage | employee
  const [toastMsg, setToastMsg] = useState(null);
  const [toastType, setToastType] = useState('success');
  const [isReopening, setIsReopening] = useState(false);
  const [reopenReason, setReopenReason] = useState('');
  const [showReopenModal, setShowReopenModal] = useState(false);
  const [reopenTargetId, setReopenTargetId] = useState(null);

  const [runActionId, setRunActionId] = useState('');
  const [isRecomputingStandalone, setIsRecomputingStandalone] = useState(false);
  const [isClosingById, setIsClosingById] = useState(false);
  const [isDeletingRun, setIsDeletingRun] = useState(false);
  const [showRecomputeAreYouSure, setShowRecomputeAreYouSure] = useState(false); // general "are you sure?" before every recompute attempt

  const handleDeleteRun = async (targetId) => {
    if (!targetId) { showToast('Enter or select a run to delete.', 'error'); return; }
    if (!window.confirm(`Are you sure you want to delete run ${targetId}? This will remove empty or aborted runs.`)) return;
    setIsDeletingRun(true);
    try {
      await deleteWageRunMut(targetId).unwrap();
      showToast(`Payroll run ${targetId} deleted.`, 'success');
      if ((run?.id || run?.run_id) === targetId) { setRun(null); setBreakdown(null); }
      setRunActionId('');
    } catch (e) {
      showToast(e?.data?.detail || e?.message || 'Failed to delete payroll run', 'error');
    } finally {
      setIsDeletingRun(false);
    }
  };

  const [runActionStyleCode, setRunActionStyleCode] = useState('');
  const [runActionStyleSearching, setRunActionStyleSearching] = useState(false);
  const [runActionStyleMatches, setRunActionStyleMatches] = useState([]);

  const [showRunFinder, setShowRunFinder] = useState(false);
  const [finderOrderNumber, setFinderOrderNumber] = useState('');
  const [finderStyleCode, setFinderStyleCode] = useState('');
  const [finderDateFrom, setFinderDateFrom] = useState('');
  const [finderDateTo, setFinderDateTo] = useState('');
  const [finderResults, setFinderResults] = useState([]);
  const [finderLoading, setFinderLoading] = useState(false);
  const [finderSearched, setFinderSearched] = useState(false);

  const showToast = (msg, type = 'success') => {
    setToastMsg(msg); setToastType(type);
    setTimeout(() => setToastMsg(null), 3000);
  };

  const handleFindRuns = async () => {
    setFinderLoading(true);
    setFinderSearched(true);
    try {
      const data = await triggerGetWageLedger({
        order_number: finderOrderNumber || undefined,
        style_code: finderStyleCode || undefined,
        from_date: finderDateFrom || undefined,
        to_date: finderDateTo || undefined,
      }).unwrap();
      const list = Array.isArray(data) ? data : data?.items || data?.runs || [];
      setFinderResults(list);
    } catch (err) {
      console.error('Failed to find runs:', err);
      setFinderResults([]);
      showToast(err?.data?.detail || err?.message || 'Failed to search runs', 'error');
    } finally {
      setFinderLoading(false);
    }
  };



  const mounted = useSyncExternalStore(subscribeNoop, () => true, () => false);

  // Fill the default dates once, right after mount (server/hydration render
  // keeps them empty, as before).
  const [datesDefaulted, setDatesDefaulted] = useState(false);
  if (mounted && !datesDefaulted) {
    setDatesDefaulted(true);
    const period = getDefaultPeriod();
    setStartDate(period.start);
    setEndDate(period.end);
  }

  // Turn the option spinners on during render whenever the effect below is
  // about to (re)fetch: after mount, and on every scope / run-finder change
  // while a list is still empty. Null until mounted, so server/hydration
  // markup is unchanged.
  const optionsFetchKey = mounted ? `${scopeType}|${showRunFinder}` : null;
  const [prevOptionsFetchKey, setPrevOptionsFetchKey] = useState(null);
  if (optionsFetchKey !== prevOptionsFetchKey) {
    setPrevOptionsFetchKey(optionsFetchKey);
    if (optionsFetchKey !== null) {
      if (orderOptions.length === 0) setOrderOptionsLoading(true);
      if (styleOptions.length === 0) setStyleOptionsLoading(true);
    }
  }

  // Load the picker's options lazily, only once the operator actually
  // switches to that scope — no point fetching both lists up front.
  // Effect event: reads the latest lists without re-running the effect.
  const loadMissingOptions = useEffectEvent(() => {
    if (orderOptions.length === 0) {
      triggerGetWageOrders({}).unwrap()
        .then((data) => {
          const list = Array.isArray(data) ? data : (data?.items || data?.orders || data?.data || []);
          setOrderOptions(list);
        })
        .catch(() => setOrderOptions([]))
        .finally(() => setOrderOptionsLoading(false));
    }
    if (styleOptions.length === 0) {
      triggerGetWageStyles({}).unwrap()
        .then((data) => {
          const list = Array.isArray(data) ? data : (data?.items || data?.styles || data?.data || []);
          setStyleOptions(list);
        })
        .catch(() => setStyleOptions([]))
        .finally(() => setStyleOptionsLoading(false));
    }
  });
  useEffect(() => {
    loadMissingOptions();
  }, [scopeType, showRunFinder]);

  const loadBreakdown = async (runId) => {
    try
    {
    const data = await triggerGetWageRunBreakdown(runId).unwrap();
    setBreakdown(data);
    }
    catch(e)
    {
      console.error(e);
    }
  };
  const handleCompute = async () => {
    setIsComputing(true);
    setBreakdown(null);
    try {
      const runData = await computeWageRunMut({
        run_kind: runKind,
        period_start: startDate,
        period_end: endDate,
        freeze: false,
        order_number: scopeType === 'order' ? orderNumber : undefined,
        style_code: scopeType === 'style' ? styleCode : undefined,
      }).unwrap();
      
      setRun(runData);
      setRunActionId(runData.id || runData.run_id || '');
      await loadBreakdown(runData.id || runData.run_id);
      showToast('Draft run computed — review, then close to freeze.', 'success');
    } catch (e) {
      showToast(e.message || 'Computation failed.', 'error');
    } finally {
      setIsComputing(false);
    }
  };
  const handleCloseById = async (runId) => {
    if (!runId) { showToast('Enter a run id to close.', 'error'); return; }
    setIsClosingById(true);
    try {
      const updated = await closeWageRunMut(runId).unwrap();
      if (run && (run.id || run.run_id) === runId) setRun((prev) => ({ ...prev, ...updated }));
      showToast('Run closed and frozen. Recompute now requires a reopen.', 'success');
    } catch (e) {
      showToast(e.message || 'Failed to close.', 'error');
    } finally {
      setIsClosingById(false);
    }
  };

  const handleReopen = async () => {
    if (reopenReason.trim().length < 5) {
      showToast('Reason must be at least 5 characters.', 'error');
      return;
    }
    const runId = reopenTargetId;
    setIsReopening(true);
    try {
  const updated = await reopenWageRunMut({ runId: reopenTargetId, reason: reopenReason }).unwrap();
      if (run && (run.id || run.run_id) === runId) setRun((prev) => ({ ...prev, ...updated }));
      setShowReopenModal(false);
      setReopenReason('');
      showToast(`Run reopened (reopen #${updated.reopen_count}). You can recompute now.`, 'success');
    } catch (e) {
      showToast(e.message || 'Failed to reopen run.', 'error');
    } finally {
      setIsReopening(false);
    }
  };
  const handleRecomputeById = async (runId, overrideConfirmClosed = false) => {
    if (!runId) { showToast('Enter a run id to recompute.', 'error'); return; }
    setIsRecomputingStandalone(true);
    setShowRecomputeAreYouSure(false);
    try {
      const updated = await recomputeWageRunMut({ runId, confirmClosed: overrideConfirmClosed }).unwrap();
      if (run && (run.id || run.run_id) === runId) {
        setRun((prev) => ({ ...prev, ...updated }));
        await loadBreakdown(runId);
      }
      showToast('Run recomputed successfully.', 'success');
    } catch (e) {
      if (e.status === 409) {
        // If it's 409 Closed, old code handles it. Adjust if your code shows the escape hatch modal.
      }
      showToast(e.message || 'Failed to recompute.', 'error');
    } finally {
      setIsRecomputingStandalone(false);
    }
  };

  const handleRecomputeClick = () => {
    if (!runActionId.trim()) { showToast('Enter a run id to recompute.', 'error'); return; }
    setShowRecomputeAreYouSure(true);
  };

  const handleSearchFinder = async () => {
    setFinderLoading(true);
    setFinderSearched(true);
    try {
      const data = await triggerGetWageLedger({
        orderNumber: finderOrderNumber,
        styleCode: finderStyleCode,
        dateFrom: finderDateFrom,
        dateTo: finderDateTo
      }).unwrap();
      setFinderResults(Array.isArray(data) ? data : []);
    } catch (e) {
      setFinderResults([]);
    } finally {
      setFinderLoading(false);
    }
  };
  const handlePickRun = (r) => {
    setRunActionId(r.run_id);
    setRun(r);
    setShowRunFinder(false);
    setFinderResults([]);
    setFinderSearched(false);
    setFinderOrderNumber('');
    setFinderStyleCode('');
    setFinderDateFrom('');
    setFinderDateTo('');
  };

  const handleSelectRunActionStyle = async (s) => {
    setRunActionStyleCode(s ? s.style_code : '');
    setRunActionId('');
    setRun(null);
    setRunActionStyleMatches([]);
    if (!s) return;
    setRunActionStyleSearching(true);
    try {
      const data = await triggerGetWageLedger({ styleCode: s.style_code, limit: 20 }).unwrap();
      const items = Array.isArray(data?.items) ? data.items : [];
      if (items.length === 1) {
        setRunActionId(items[0].run_id);
        setRun(items[0]);
      } else if (items.length > 1) {
        setRunActionStyleMatches(items);
      } else {
        showToast(`No runs found for style ${s.style_code}.`, 'error');
      }
    } catch (e) {
      showToast(e.message || 'Failed to search runs for this style.', 'error');
    } finally {
      setRunActionStyleSearching(false);
    }
  };

  const handlePickRunActionMatch = (r) => {
    setRunActionId(r.run_id);
    setRun(r);
    setRunActionStyleMatches([]);
  };

  return (
    <div className="space-y-6 animate-fade-in">
      <Toast msg={toastMsg} type={toastType} />

      {/* ── ACTION CENTER ── */}
      {/* No overflow-hidden here: the scope-picker dropdown below renders
          absolutely-positioned options outside the card's box, and this
          card used to clip them — clicks landed on nothing. The decorative
          blur circle is clipped on its own instead. */}
      <div className="bg-white rounded-3xl shadow-xl p-6 sm:p-8 border relative" style={{ borderColor: 'rgba(200,131,74,0.15)' }}>
        <div className="absolute top-0 right-0 w-64 h-64 bg-gradient-to-br from-[#c8834a]/10 to-transparent rounded-full blur-3xl pointer-events-none translate-x-1/2 -translate-y-1/2"></div>

        <h3 className="text-xl font-black mb-6 flex items-center gap-2" style={{ color: '#2d1f0e' }}>
          <Activity className="w-6 h-6" style={{ color: '#c8834a' }} /> Engine Configuration
        </h3>

        {/* Run Kind Picker */}
        <div className="flex gap-2 mb-4 relative z-10">
          {[
            { id: 'piece', label: 'Piece Rate Run' },
            { id: 'monthly', label: 'Monthly Salary Run' },
          ].map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => { setRunKind(opt.id); if (opt.id === 'piece' && scopeType === 'factory') setScopeType('style'); }}
              className={`px-5 py-2.5 rounded-full font-black text-xs uppercase tracking-widest transition-all cursor-pointer border ${runKind === opt.id ? 'text-white shadow-md' : 'bg-white text-slate-500'}`}
              style={runKind === opt.id ? { background: '#c8834a', borderColor: '#c8834a' } : { borderColor: 'rgba(200,131,74,0.2)' }}
            >
              {opt.label}
            </button>
          ))}
        </div>

        {/* Scope picker — Order and Style are mutually exclusive (backend 422s both) */}
        <div className="flex gap-2 mb-6 relative z-10">
          {[
            { id: 'factory', label: 'Whole Factory' },
            { id: 'order', label: 'By Order' },
            { id: 'style', label: 'By Style' },
          ].map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setScopeType(opt.id)}
              className={`px-5 py-2.5 rounded-full font-black text-xs uppercase tracking-widest transition-all cursor-pointer border ${scopeType === opt.id ? 'text-white shadow-md' : 'bg-white text-slate-500'}`}
              style={scopeType === opt.id ? { background: '#c8834a', borderColor: '#c8834a' } : { borderColor: 'rgba(200,131,74,0.2)' }}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="space-y-2 relative z-10">
            <label className="text-[10px] font-black uppercase tracking-widest block" style={{ color: '#9a7a5a' }}>Start Date</label>
            <div className="relative">
              <Calendar className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
              <input
                type="date"
                value={startDate}
                onChange={e => setStartDate(e.target.value)}
                className="w-full h-14 pl-12 pr-4 bg-slate-50 rounded-xl font-bold text-sm outline-none border focus:border-[#c8834a] focus:bg-white transition-all shadow-inner"
                style={{ borderColor: 'rgba(200,131,74,0.1)' }}
              />
            </div>
          </div>

          <div className="space-y-2 relative z-10">
            <label className="text-[10px] font-black uppercase tracking-widest block" style={{ color: '#9a7a5a' }}>End Date</label>
            <div className="relative">
              <Calendar className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
              <input
                type="date"
                value={endDate}
                onChange={e => setEndDate(e.target.value)}
                className="w-full h-14 pl-12 pr-4 bg-slate-50 rounded-xl font-bold text-sm outline-none border focus:border-[#c8834a] focus:bg-white transition-all shadow-inner"
                style={{ borderColor: 'rgba(200,131,74,0.1)' }}
              />
            </div>
          </div>

          {scopeType !== 'factory' && (
            // z-30, not z-10: this wrapper is a sibling stacking context to
            // the "Compute Draft Run" button section below (also z-10) — at
            // equal z-index, later DOM order wins, so the button was
            // painting over the dropdown's options regardless of the
            // dropdown's own internal z-50. Needs to outrank that sibling.
            <div className="space-y-2 relative z-30">
              <label className="text-[10px] font-black uppercase tracking-widest block" style={{ color: '#9a7a5a' }}>
                {scopeType === 'order' ? 'Order Number' : 'Style Code'}
              </label>
              {scopeType === 'order' ? (
                <SearchCombobox
                  placeholder="Search and select an order..."
                  value={orderNumber}
                  options={orderOptions}
                  getKey={(o) => o.order_number}
                  getLabel={(o) => `PO ${o.order_number}`}
                  getSub={(o) => `${o.styles} styles · ${o.qty_ordered ?? '—'} pcs`}
                  onSelect={(o) => setOrderNumber(o ? o.order_number : '')}
                  loading={orderOptionsLoading}
                  allowClear
                />
              ) : (
                <SearchCombobox
                  placeholder="Search and select a style..."
                  value={styleCode}
                  options={styleOptions}
                  getKey={(s) => s.style_code}
                  getLabel={(s) => s.style_code}
                  getSub={(s) => s.style_name}
                  onSelect={(s) => setStyleCode(s ? s.style_code : '')}
                  loading={styleOptionsLoading}
                  allowClear
                />
              )}
            </div>
          )}
        </div>

        {scopeType !== 'factory' && runKind === 'piece' && (
          <p className="text-[10px] font-bold mt-3 text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 w-fit">
            Scoped runs pay PIECE-RATE work only — monthly-salary staff are not included.
          </p>
        )}
        
        {runKind === 'monthly' && (
          <p className="text-[10px] font-bold mt-3 text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2 w-fit">
            Monthly runs pay salaried staff. If an Order/Style is selected, it acts as a &quot;reference label&quot; only.
          </p>
        )}

        <div className="mt-8 flex justify-end relative z-10 pt-6" style={{ borderTop: '1px solid rgba(200,131,74,0.1)' }}>
          <button
            onClick={handleCompute}
            disabled={isComputing || (scopeType === 'order' && !orderNumber) || (scopeType === 'style' && !styleCode) || (runKind === 'piece' && scopeType === 'factory')}
            className="h-14 px-10 rounded-full font-black text-sm text-white shadow-xl transition-all hover:shadow-orange-500/30 hover:-translate-y-1 active:scale-95 disabled:opacity-50 flex items-center gap-3"
            style={{ background: 'linear-gradient(135deg, #c8834a, #e8a06a)' }}
          >
            {isComputing ? <><Loader2 className="w-5 h-5 animate-spin" /> Computing...</> : <><Activity className="w-5 h-5" /> Compute Draft Run</>}
          </button>
        </div>
      </div>

      {/* ── RUN ACTIONS ── */}
      {/* Team request: Recompute/Close/Reopen must not depend on having
          just computed a fresh draft in this session — they live in their
          own always-visible area below Compute Draft Run, keyed off a
          typed run id (auto-filled after a fresh compute, purely as a
          convenience). */}
      <div className="bg-white rounded-3xl shadow-sm p-5 sm:p-6 border space-y-4" style={{ borderColor: 'rgba(200,131,74,0.15)' }}>
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-black uppercase tracking-wider" style={{ color: '#9a7a5a' }}>Run Actions</p>
            <p className="text-[10px] font-bold text-slate-400 mt-0.5">Works on any run — use the one just computed above, or find one by order/style/date.</p>
          </div>
          <button
            type="button"
            onClick={() => setShowRunFinder((v) => !v)}
            className="shrink-0 px-4 py-2 rounded-xl font-black text-[10px] uppercase tracking-widest bg-white border shadow-sm hover:shadow-md transition-all flex items-center gap-1.5"
            style={{ color: '#c8834a', borderColor: 'rgba(200,131,74,0.25)' }}
          >
            <Search className="w-3.5 h-3.5" /> {showRunFinder ? 'Hide' : 'Find a Run'}
          </button>
        </div>

        {showRunFinder && (
          <div className="rounded-2xl border p-4 space-y-3 bg-[#faf6f0]" style={{ borderColor: 'rgba(200,131,74,0.2)' }}>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <SearchCombobox
                placeholder="Any order..."
                value={finderOrderNumber}
                options={orderOptions}
                getKey={(o) => o.order_number}
                getLabel={(o) => `PO ${o.order_number}`}
                getSub={(o) => `${o.styles} styles`}
                onSelect={(o) => setFinderOrderNumber(o ? o.order_number : '')}
                loading={orderOptionsLoading}
                allowClear
              />
              <SearchCombobox
                placeholder="Any style..."
                value={finderStyleCode}
                options={styleOptions}
                getKey={(s) => s.style_code}
                getLabel={(s) => s.style_code}
                getSub={(s) => s.style_name}
                onSelect={(s) => setFinderStyleCode(s ? s.style_code : '')}
                loading={styleOptionsLoading}
                allowClear
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="relative">
                <Calendar className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400 pointer-events-none" />
                <input type="date" value={finderDateFrom} onChange={(e) => setFinderDateFrom(e.target.value)}
                  className="w-full h-11 pl-9 pr-3 bg-white border rounded-xl text-xs font-bold outline-none focus:border-[#c8834a]"
                  style={{ borderColor: 'rgba(200,131,74,0.2)' }} />
              </div>
              <div className="relative">
                <Calendar className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400 pointer-events-none" />
                <input type="date" value={finderDateTo} onChange={(e) => setFinderDateTo(e.target.value)}
                  className="w-full h-11 pl-9 pr-3 bg-white border rounded-xl text-xs font-bold outline-none focus:border-[#c8834a]"
                  style={{ borderColor: 'rgba(200,131,74,0.2)' }} />
              </div>
            </div>
            <button
              type="button"
              onClick={handleFindRuns}
              disabled={finderLoading}
              className="px-5 py-2.5 rounded-xl font-black text-xs uppercase tracking-widest text-white shadow-sm hover:shadow-md transition-all flex items-center gap-2 disabled:opacity-50"
              style={{ background: '#c8834a' }}
            >
              {finderLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />} Search
            </button>

            {finderSearched && !finderLoading && (
              <div className="space-y-1.5 pt-1">
                {finderResults.length === 0 ? (
                  <p className="text-xs font-bold text-slate-400 text-center py-3">No runs match this search.</p>
                ) : (
                  finderResults.map((r) => (
                    <button
                      key={r.run_id}
                      type="button"
                      onClick={() => handlePickRun(r)}
                      className="w-full flex items-center justify-between gap-3 p-3 rounded-xl bg-white border hover:border-[#c8834a] transition-all text-left"
                      style={{ borderColor: 'rgba(200,131,74,0.15)' }}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 mb-0.5">
                          {r.run_kind === 'monthly' ? (
                            <span className="text-[9px] font-black uppercase bg-emerald-100 text-emerald-800 px-1.5 py-0.5 rounded-sm">Monthly</span>
                          ) : (
                            <span className="text-[9px] font-black uppercase bg-amber-100 text-amber-800 px-1.5 py-0.5 rounded-sm">Piece</span>
                          )}
                          <p className="font-black text-xs truncate" style={{ color: '#2d1f0e' }}>
                            {r.run_kind === 'monthly' && !r.scope_order_number && !r.scope_style_code ? 'Monthly Salary' : (r.scope_order_number || r.scope_style_code || 'Whole Factory')}
                          </p>
                          {r.scope_is_label && (
                            <span className="text-[9px] font-bold uppercase text-slate-400 border border-slate-200 px-1.5 py-0.5 rounded-sm bg-slate-50">Ref Only</span>
                          )}
                        </div>
                        <p className="text-[10px] font-bold text-slate-400">{r.period_start} → {r.period_end}</p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <StatusBadge status={r.status} />
                        <ChevronRight className="w-4 h-4 text-slate-300" />
                      </div>
                    </button>
                  ))
                )}
              </div>
            )}
          </div>
        )}

        <div className="space-y-2">
          <label className="text-[10px] font-black uppercase tracking-widest block" style={{ color: '#9a7a5a' }}>Style Code</label>
          <SearchCombobox
            placeholder="Search and select a style..."
            value={runActionStyleCode}
            options={styleOptions}
            getKey={(s) => s.style_code}
            getLabel={(s) => s.style_code}
            getSub={(s) => s.style_name}
            onSelect={handleSelectRunActionStyle}
            loading={styleOptionsLoading || runActionStyleSearching}
            allowClear
          />
        </div>

        {runActionStyleMatches.length > 0 && (
          <div className="space-y-1.5">
            <p className="text-[10px] font-bold text-slate-400">Multiple runs found for this style — pick one:</p>
            {runActionStyleMatches.map((r) => (
              <button
                key={r.run_id}
                type="button"
                onClick={() => handlePickRunActionMatch(r)}
                className="w-full flex items-center justify-between gap-3 p-3 rounded-xl bg-white border hover:border-[#c8834a] transition-all text-left"
                style={{ borderColor: 'rgba(200,131,74,0.15)' }}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2 mb-0.5">
                    {r.run_kind === 'monthly' ? (
                      <span className="text-[9px] font-black uppercase bg-emerald-100 text-emerald-800 px-1.5 py-0.5 rounded-sm">Monthly</span>
                    ) : (
                      <span className="text-[9px] font-black uppercase bg-amber-100 text-amber-800 px-1.5 py-0.5 rounded-sm">Piece</span>
                    )}
                    <p className="font-black text-xs truncate" style={{ color: '#2d1f0e' }}>
                      {r.run_kind === 'monthly' && !r.scope_order_number && !r.scope_style_code ? 'Monthly Salary' : (r.scope_order_number || r.scope_style_code || 'Whole Factory')}
                    </p>
                    {r.scope_is_label && (
                      <span className="text-[9px] font-bold uppercase text-slate-400 border border-slate-200 px-1.5 py-0.5 rounded-sm bg-slate-50">Ref Only</span>
                    )}
                  </div>
                  <p className="text-[10px] font-bold text-slate-400">{r.period_start} → {r.period_end}</p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <StatusBadge status={r.status} />
                  <ChevronRight className="w-4 h-4 text-slate-300" />
                </div>
              </button>
            ))}
          </div>
        )}

        {/* {runActionId && (
          <p className="text-[10px] font-mono font-bold text-slate-400 truncate">Run ID: {runActionId}</p>
        )} */}
        {run && (run.id || run.run_id) === runActionId.trim() && (
          <div className="flex items-center gap-3">
            <StatusBadge status={run.status} />
            <p className="text-[10px] font-bold text-slate-400">
              {run.reopen_count > 0 && `Reopened ${run.reopen_count}x · `}
              {run.recompute_count > 0 && `Recomputed ${run.recompute_count}x`}
            </p>
          </div>
        )}
        <div className="flex flex-wrap gap-3">
          <button onClick={handleRecomputeClick} disabled={isRecomputingStandalone || !runActionId.trim()} className="px-5 py-3 rounded-xl font-black text-xs uppercase tracking-widest bg-white border shadow-sm hover:shadow-md transition-all flex items-center gap-2 disabled:opacity-50" style={{ color: '#4a3a2a', borderColor: 'rgba(200,131,74,0.2)' }}>
            {isRecomputingStandalone ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />} Recompute
          </button>
          <button onClick={() => handleCloseById(runActionId.trim())} disabled={isClosingById || !runActionId.trim()} className="px-5 py-3 rounded-xl font-black text-xs uppercase tracking-widest text-white shadow-sm hover:shadow-md transition-all flex items-center gap-2 disabled:opacity-50" style={{ background: '#10b981' }}>
            {isClosingById ? <Loader2 className="w-4 h-4 animate-spin" /> : <Lock className="w-4 h-4" />} Close &amp; Freeze
          </button>
          <button
            onClick={() => { if (!runActionId.trim()) { showToast('Enter a run id to reopen.', 'error'); return; } setReopenTargetId(runActionId.trim()); setShowReopenModal(true); }}
            disabled={!runActionId.trim()}
            className="px-5 py-3 rounded-xl font-black text-xs uppercase tracking-widest bg-white border shadow-sm hover:shadow-md transition-all flex items-center gap-2 disabled:opacity-50"
            style={{ color: '#a86022', borderColor: 'rgba(200,131,74,0.2)' }}
          >
            <Unlock className="w-4 h-4" /> Reopen to Edit
          </button>
          <button
            onClick={() => handleDeleteRun(runActionId.trim())}
            disabled={isDeletingRun || !runActionId.trim()}
            className="px-5 py-3 rounded-xl font-black text-xs uppercase tracking-widest bg-red-50 text-red-600 border border-red-200 shadow-sm hover:bg-red-100 transition-all flex items-center gap-2 disabled:opacity-50"
          >
            {isDeletingRun ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />} Delete Run
          </button>
        </div>
      </div>

      {/* ── 3-WAY BREAKDOWN: by style / by stage / by employee ── */}
      {breakdown && (
        <div className="space-y-6 animate-fade-in-up">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="bg-slate-900 rounded-[2rem] p-8 shadow-2xl relative overflow-hidden border border-slate-800">
              <div className="absolute top-0 right-0 p-8 opacity-10"><Coins className="w-32 h-32 text-white" /></div>
              <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2">Total Amount</p>
              <h2 className="text-5xl font-black text-transparent bg-clip-text bg-gradient-to-r from-emerald-400 to-teal-200">
                <Money value={breakdown.total_amount} />
              </h2>
            </div>
            <div className="bg-white rounded-[2rem] p-8 shadow-xl border flex flex-col justify-center" style={{ borderColor: 'rgba(200,131,74,0.15)' }}>
              <p className="text-[10px] font-black uppercase tracking-widest mb-1" style={{ color: '#9a7a5a' }}>Total Pieces</p>
              <h3 className="text-4xl font-black" style={{ color: '#2d1f0e' }}>{breakdown.total_pieces ?? 0}</h3>
            </div>
          </div>

          <div className="flex gap-1 p-1.5 rounded-full bg-white w-fit shadow-sm border" style={{ borderColor: 'rgba(200,131,74,0.15)' }}>
            {[
              { id: 'style', label: 'Per Style', icon: Package },
              { id: 'stage', label: 'Per Stage', icon: Scissors },
              { id: 'employee', label: 'Per Employee', icon: Users },
            ].map((t) => {
              const Icon = t.icon;
              const isActive = breakdownTab === t.id;
              return (
                <button key={t.id} onClick={() => setBreakdownTab(t.id)} className={`flex items-center gap-2 px-5 py-2.5 rounded-full font-bold text-xs transition-all ${isActive ? 'text-white shadow-md' : 'text-slate-500'}`} style={isActive ? { background: '#c8834a' } : {}}>
                  <Icon className="w-4 h-4" /> {t.label}
                </button>
              );
            })}
          </div>

          {breakdownTab === 'style' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {(breakdown.by_style || []).map((s, i) => (
                <div key={i} className="bg-white p-6 rounded-2xl shadow-sm border" style={{ borderColor: 'rgba(200,131,74,0.1)' }}>
                  <div className="flex justify-between items-start mb-3">
                    <div>
                      <h5 className="font-black text-lg" style={{ color: '#2d1f0e' }}>{s.style_name || s.style_code}</h5>
                      <p className="text-[10px] font-black uppercase text-slate-400">{s.style_code} · {s.pieces ?? 0} pieces</p>
                    </div>
                    <p className="font-black text-xl text-emerald-600"><Money value={s.amount} /></p>
                  </div>
                  {Array.isArray(s.stages) && s.stages.length > 0 && (
                    <div className="pt-3 mt-3 border-t border-slate-100 space-y-1.5">
                      {s.stages.map((st, si) => (
                        <div key={si} className="flex justify-between text-xs">
                          <span className="font-bold text-slate-500">{st.operation_label || st.operation_code}</span>
                          <span className="font-black" style={{ color: '#c8834a' }}><Money value={st.amount} /></span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
              {(!breakdown.by_style || breakdown.by_style.length === 0) && <p className="text-sm font-bold text-slate-400 col-span-full text-center py-6">No per-style data.</p>}
            </div>
          )}

          {breakdownTab === 'stage' && (
            <div className="bg-white rounded-2xl shadow-sm border overflow-hidden" style={{ borderColor: 'rgba(200,131,74,0.1)' }}>
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="font-bold uppercase tracking-wider text-xs" style={{ color: '#9a7a5a', borderBottom: '2px solid rgba(200,131,74,0.15)' }}>
                    <th className="py-3 px-4">Stage</th>
                    <th className="py-3 px-4">Rate</th>
                    <th className="py-3 px-4">Pieces</th>
                    <th className="py-3 px-4">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(breakdown.by_stage || []).map((s, i) => (
                    <tr key={i}>
                      <td className="py-3 px-4 font-bold" style={{ color: '#2d1f0e' }}>{s.operation_label || s.operation_code}</td>
                      <td className="py-3 px-4 text-slate-500 font-bold">{s.rate != null ? `₹${s.rate}` : '—'}</td>
                      <td className="py-3 px-4 font-bold" style={{ color: '#c8834a' }}>{s.pieces ?? 0}</td>
                      <td className="py-3 px-4 font-black text-emerald-600"><Money value={s.amount} /></td>
                    </tr>
                  ))}
                  {(!breakdown.by_stage || breakdown.by_stage.length === 0) && (
                    <tr><td colSpan="4" className="py-8 text-center text-slate-400 font-bold">No per-stage data.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          )}

          {breakdownTab === 'employee' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {(breakdown.by_employee || []).map((e, i) => (
                <div key={i} className="bg-white p-6 rounded-2xl shadow-sm border flex items-center justify-between" style={{ borderColor: 'rgba(200,131,74,0.1)' }}>
                  <div className="flex items-center gap-4">
                    <div className="w-12 h-12 rounded-xl bg-slate-50 flex items-center justify-center text-slate-400 border border-slate-100">
                      <Users className="w-5 h-5" />
                    </div>
                    <div>
                      <h5 className="font-black text-lg" style={{ color: '#2d1f0e' }}>{e.employee_name || 'Worker'}</h5>
                      <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">{e.designation || 'Piece Rate'} · {e.pieces ?? 0} pieces</p>
                    </div>
                  </div>
                  <p className="font-black text-xl text-emerald-600"><Money value={e.amount} /></p>
                </div>
              ))}
              {(!breakdown.by_employee || breakdown.by_employee.length === 0) && <p className="text-sm font-bold text-slate-400 col-span-full text-center py-6">No per-employee data.</p>}
            </div>
          )}
        </div>
      )}

      {/* Reopen reason modal */}
      {showReopenModal && typeof document !== 'undefined' && createPortal(
        <div className="fixed inset-0 flex items-center justify-center p-4 z-[99999] bg-slate-900/40 backdrop-blur-sm animate-fade-in">
          <div className="bg-white rounded-[2rem] w-full max-w-md shadow-2xl overflow-hidden mx-4">
            <div className="p-6 sm:p-8 space-y-4">
              <h3 className="font-black text-2xl" style={{ color: '#2d1f0e' }}>Reopen Frozen Run</h3>
              <p className="text-xs font-bold text-slate-500">This run is closed. Reopening requires a reason (audited, shown on reissued payslips).</p>
              <textarea
                value={reopenReason}
                onChange={(e) => setReopenReason(e.target.value)}
                placeholder="Why does this run need to be reopened? (min. 5 characters)"
                className="w-full h-24 p-4 bg-slate-50 rounded-xl font-medium text-sm outline-none border focus:border-[#c8834a] focus:bg-white transition-all resize-none"
                style={{ borderColor: 'rgba(200,131,74,0.2)' }}
              />
              <div className="flex gap-3 justify-end pt-2">
                <button onClick={() => { setShowReopenModal(false); setReopenReason(''); }} className="px-5 py-3 rounded-xl font-black text-xs uppercase tracking-widest bg-slate-100 text-slate-600">Cancel</button>
                <button onClick={handleReopen} disabled={isReopening || reopenReason.trim().length < 5} className="px-5 py-3 rounded-xl font-black text-xs uppercase tracking-widest text-white disabled:opacity-50 flex items-center gap-2" style={{ background: '#c8834a' }}>
                  {isReopening ? <Loader2 className="w-4 h-4 animate-spin" /> : <Unlock className="w-4 h-4" />} Reopen Run
                </button>
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* General "are you sure?" — every Recompute click asks this first,
          before the request is even sent. */}
      {showRecomputeAreYouSure && typeof document !== 'undefined' && createPortal(
        <div className="fixed inset-0 flex items-center justify-center p-4 z-[99999] bg-slate-900/40 backdrop-blur-sm animate-fade-in">
          <div className="bg-white rounded-[2rem] w-full max-w-md shadow-2xl overflow-hidden mx-4">
            <div className="p-6 sm:p-8 space-y-4">
              <h3 className="font-black text-2xl" style={{ color: '#2d1f0e' }}>Recompute This Run?</h3>
              <p className="text-xs font-bold text-slate-500">
                Run <span className="font-mono">{runActionId.trim()}</span> will be recomputed against the current rate sheet and production events. Are you sure you want to recompute?
              </p>
              <div className="flex gap-3 justify-end pt-2">
                <button onClick={() => setShowRecomputeAreYouSure(false)} className="px-5 py-3 rounded-xl font-black text-xs uppercase tracking-widest bg-slate-100 text-slate-600">Cancel</button>
                <button
                  onClick={() => { setShowRecomputeAreYouSure(false); handleRecomputeById(runActionId.trim()); }}
                  disabled={isRecomputingStandalone}
                  className="px-5 py-3 rounded-xl font-black text-xs uppercase tracking-widest text-white disabled:opacity-50 flex items-center gap-2"
                  style={{ background: '#c8834a' }}
                >
                  {isRecomputingStandalone ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />} Yes, Recompute
                </button>
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}