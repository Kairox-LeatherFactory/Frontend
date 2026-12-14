'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { FileUp, Boxes, Warehouse, ShoppingCart, Factory, Bell, MessageCircle, ArrowRight, CheckCircle2, AlertTriangle, Loader2 } from 'lucide-react';
import SpotlightCard from '@/components/SpotlightCard';
import { useAuth } from '@/context/AuthContext';
import { apiGetSubmission, apiGetOrderBreakdown, apiGetNotifications, apiGetProductionTracking, apiGetPOs } from './lib/api';

const cards = [
  ['Stage 1', 'Intake & Upload', '/dashboard/procurement/intake', FileUp],
  ['Stage 2/3', 'BOM Review', '/dashboard/procurement/bom/11223344-5566-7788-99aa-bbccddeeff00', Boxes],
  ['Stage 4', 'Inventory Check', '/dashboard/procurement/inventory', Warehouse],
  ['Stage 5', 'Purchase Orders', '/dashboard/procurement/po', ShoppingCart],
  ['Production', 'Production Board', '/dashboard/procurement/production', Factory]
];

export default function ProcurementOverview() {
  const { token } = useAuth();
  const [data, setData] = useState(null);
  // Nothing is fetched without a token, so there is nothing to wait for.
  const [loading, setLoading] = useState(!!token);

  // Token changed: show the spinner while the new token's data loads, or drop it
  // when there is no token (adjusting state during render instead of inside the effect).
  const [prevToken, setPrevToken] = useState(token);
  if (token !== prevToken) {
    setPrevToken(token);
    setLoading(!!token);
  }

  // Fetch procurement overview data
  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    (async () => {
      try {
        const [nRes, tRes, poRes] = await Promise.allSettled([
          apiGetNotifications(token),
          apiGetProductionTracking(token),
          apiGetPOs(token)
        ]);
        if (!cancelled) {
          setData({
            sub: null,
            b: null,
            n: nRes.status === 'fulfilled' ? nRes.value : null,
            t: tRes.status === 'fulfilled' ? tRes.value : null,
            po: poRes.status === 'fulfilled' ? poRes.value : null,
          });
        }
      } catch (e) {
        console.error(e);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [token]);

  if (loading) {
    return (
      <div className="p-12 text-center flex flex-col items-center justify-center min-h-[40vh]">
        <Loader2 className="w-8 h-8 animate-spin mx-auto text-[#c8834a] mb-2" />
        <p className="text-xs font-black text-[#2d1f0e] uppercase tracking-wider">Loading Procurement Overview...</p>
      </div>
    );
  }

  return (
    <div className="space-y-7 max-w-6xl mx-auto pb-12">
      {/* Header + Start New Submission Action */}
      <div className="flex justify-end">
        <Link
          href="/dashboard/procurement/intake"
          className="px-5 py-3 rounded-2xl bg-[#2d1f0e] text-white text-xs font-black hover:bg-[#3d2b1a] transition-all shadow-md flex items-center justify-center gap-2 shrink-0"
        >
          <FileUp className="w-4 h-4 text-[#c8834a]" />
          <span>+ Start New Intake Submission</span>
        </Link>
      </div>

      {/* Stage Cards Flow */}
      <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-3">
        {cards.map(([stage, title, href, Icon]) => (
          <Link key={stage} href={href}>
            <SpotlightCard className="p-4 rounded-2xl bg-white h-full" spotlightColor="rgba(200,131,74,.04)" style={{ border: '1px solid rgba(200,131,74,.14)' }}>
              <Icon className="w-6 h-6 text-[#c8834a]" />
              <p className="text-[10px] uppercase font-black text-slate-400 mt-4">{stage}</p>
              <p className="font-black mt-1">{title}</p>
              <ArrowRight className="w-4 h-4 mt-3 text-slate-400" />
            </SpotlightCard>
          </Link>
        ))}
      </div>

      {/* Metrics Row */}
      <div className="grid lg:grid-cols-3 gap-4">
        <Metric title="Submission" value={data?.sub?.ready_for_stage_2 ? 'Ready for Stage 2' : 'Incomplete'} ok={data?.sub?.ready_for_stage_2} />
        <Metric title="Styles extracted" value={data?.b?.status === 'ready' ? data.b.styles.length : 0} />
        <Metric title="POs" value={data?.po?.count || 0} />
      </div>

      {/* Production & Notifications */}
      <div className="grid lg:grid-cols-2 gap-5">
        <SpotlightCard className="p-5 rounded-3xl bg-white" spotlightColor="rgba(200,131,74,.04)">
          <h2 className="font-black mb-4">Production progress</h2>
          {data?.t?.trackers?.map((t) => (
            <div key={t.id} className="p-3 rounded-xl bg-slate-50 mb-2">
              <div className="flex justify-between">
                <b>{t.style_name}</b>
                <span className="text-[10px] font-black uppercase">{t.status}</span>
              </div>
              <p className="text-[10px] text-slate-500 mt-1">POs confirmed {t.po_confirmed_count}/{t.po_count}</p>
            </div>
          ))}
        </SpotlightCard>

        <SpotlightCard className="p-5 rounded-3xl bg-white" spotlightColor="rgba(200,131,74,.04)">
          <h2 className="font-black mb-4 flex items-center gap-2">
            <Bell className="w-4 h-4 text-[#c8834a]" /> Notifications
          </h2>
          {data?.n?.notifications?.map((n) => (
            <div key={n.id} className="p-3 rounded-xl border mb-2">
              <div className="flex gap-2">
                <span className={`mt-1 w-2 h-2 rounded-full ${n.read ? 'bg-slate-300' : 'bg-orange-500'}`} />
                <div>
                  <b className="text-xs">{n.title}</b>
                  <p className="text-[10px] text-slate-500 mt-1">{n.message}</p>
                </div>
              </div>
            </div>
          ))}
        </SpotlightCard>
      </div>

      {/* Action Buttons */}
      <div className="flex flex-wrap gap-2">
        <Link href="/dashboard/procurement/notifications" className="px-4 py-2.5 rounded-xl border text-xs font-black">
          <Bell className="w-4 h-4 inline mr-2" />
          Notifications
        </Link>
        <Link href="/dashboard/procurement/chat" className="px-4 py-2.5 rounded-xl border text-xs font-black">
          <MessageCircle className="w-4 h-4 inline mr-2" />
          Factory Chat
        </Link>
        <Link href="/dashboard/procurement/production" className="px-4 py-2.5 rounded-xl bg-[#2d1f0e] text-white text-xs font-black">
          <Factory className="w-4 h-4 inline mr-2" />
          Open Production Board
        </Link>
        <Link href="/dashboard/procurement/intake" className="px-4 py-2.5 rounded-xl bg-[#c8834a] text-white text-xs font-black">
          <FileUp className="w-4 h-4 inline mr-2" />
          Open Intake
        </Link>
      </div>
    </div>
  );
}

function Metric({ title, value, ok }) {
  return (
    <div className="p-4 rounded-2xl bg-white border border-slate-200">
      <div className="flex justify-between">
        <p className="text-[10px] uppercase font-black text-slate-400">{title}</p>
        {ok ? <CheckCircle2 className="w-4 h-4 text-green-600" /> : <AlertTriangle className="w-4 h-4 text-amber-500" />}
      </div>
      <p className="text-xl font-black mt-1 capitalize">{value}</p>
    </div>
  );
}
