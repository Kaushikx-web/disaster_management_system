import { BarChart3, Boxes } from 'lucide-react';
import type { DispatchAuditRow, ReliefIncident, WarehouseDepot } from '../schemas/swarm.ts';

interface PerformanceOverviewProps {
  incidents: ReliefIncident[];
  depots: WarehouseDepot[];
  auditLogs: DispatchAuditRow[];
  onOpenInsights: () => void;
}

export function PerformanceOverviewCard({
  incidents,
  depots,
  auditLogs,
  onOpenInsights,
}: PerformanceOverviewProps) {
  const clearCount = incidents.filter((i) => !i.routeDecision?.selectedRoute.intersectsHazard).length;
  const safetyPct = incidents.length > 0 ? Math.round((clearCount / incidents.length) * 100) : 100;

  const avgEta =
    incidents.length > 0
      ? incidents.reduce((acc, i) => acc + (i.routeDecision?.etaMinutes ?? 30), 0) / incidents.length
      : 28;
  const agilityPct = Math.max(45, Math.min(98, Math.round(105 - avgEta * 0.7)));

  const onlineDepots = depots.filter((d) => d.operationalStatus === 'ONLINE').length;
  const readinessPct = depots.length > 0 ? Math.round((onlineDepots / depots.length) * 100) : 100;

  const avgLatency =
    auditLogs.length > 0
      ? auditLogs.reduce((acc, l) => acc + l.latencyMs, 0) / auditLogs.length
      : 500;
  const speedPct = Math.max(52, Math.min(98, Math.round(100 - avgLatency / 250)));

  const columns = [
    { label: 'Safety', value: safetyPct, color: 'bg-slate-300 dark:bg-slate-600 text-slate-900 dark:text-white' },
    { label: 'Agility', value: agilityPct, color: 'bg-slate-200 dark:bg-slate-700 text-slate-900 dark:text-white' },
    { label: 'Stock', value: readinessPct, color: 'bg-[#FF551A] text-white' },
    { label: 'Speed', value: speedPct, color: 'bg-emerald-200 dark:bg-emerald-700 text-slate-900 dark:text-white' },
  ];

  return (
    <section
      aria-label="Swarm Performance Overview"
      className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-2xl p-5 flex flex-col justify-between gap-4 shadow-sm"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
          <BarChart3 className="w-4 h-4 text-slate-500" aria-hidden="true" />
          <span>Swarm Performance</span>
        </div>
        <button
          type="button"
          onClick={onOpenInsights}
          className="text-xs font-medium text-slate-500 hover:text-[#FF551A] dark:text-slate-400 transition-colors"
        >
          Details
        </button>
      </div>

      <div className="grid grid-cols-4 gap-3 h-40 items-end pt-2">
        {columns.map((col) => (
          <div
            key={col.label}
            className="h-full rounded-xl striped-bar-bg border border-slate-200/60 dark:border-slate-800 flex items-end overflow-hidden"
          >
            <div
              style={{ height: `${Math.max(28, col.value)}%` }}
              className={`w-full rounded-xl p-2 flex flex-col justify-between transition-all duration-300 ${col.color}`}
            >
              <span className="text-[11px] font-medium truncate">{col.label}</span>
              <span className="text-sm font-bold font-mono tabular-nums">{col.value}%</span>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

interface InventorySnapshotProps {
  depots: WarehouseDepot[];
  onViewDepots: () => void;
}

export function InventorySnapshotCard({ depots, onViewDepots }: InventorySnapshotProps) {
  const totalWater = depots.reduce((acc, d) => acc + d.stock.water_liters, 0);
  const totalMed = depots.reduce((acc, d) => acc + d.stock.medical_kits, 0);
  const totalGen = depots.reduce((acc, d) => acc + d.stock.generators, 0);
  const totalRations = depots.reduce((acc, d) => acc + d.stock.dry_rations, 0);

  const bars = [
    { label: 'Water', pct: Math.min(100, Math.round((totalWater / 70000) * 100)), qty: `${(totalWater / 1000).toFixed(1)}k L` },
    { label: 'Med Kits', pct: Math.min(100, Math.round((totalMed / 1200) * 100)), qty: `${totalMed}` },
    { label: 'Gen Sets', pct: Math.min(100, Math.round((totalGen / 140) * 100)), qty: `${totalGen}` },
    { label: 'Rations', pct: Math.min(100, Math.round((totalRations / 20000) * 100)), qty: `${(totalRations / 1000).toFixed(1)}k` },
  ];

  return (
    <section
      aria-label="Regional Inventory Snapshot"
      className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-2xl p-5 flex flex-col justify-between gap-4 shadow-sm"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
          <Boxes className="w-4 h-4 text-[#FF551A]" aria-hidden="true" />
          <span>Inventory Snapshot</span>
        </div>
        <button
          type="button"
          onClick={onViewDepots}
          className="text-xs font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100 hover:text-[#FF551A]"
        >
          {depots.length} depots →
        </button>
      </div>

      <div className="grid grid-cols-4 gap-3 h-36 items-end">
        {bars.map((bar, idx) => (
          <div key={bar.label} className="h-full flex flex-col justify-end gap-1.5">
            <div className="flex-1 flex items-end bg-slate-100 dark:bg-slate-800/70 rounded-xl overflow-hidden">
              <div
                style={{ height: `${Math.max(22, bar.pct)}%` }}
                className={`w-full rounded-xl transition-all duration-300 ${
                  idx === 1
                    ? 'bg-[#FF551A]'
                    : idx === 2
                      ? 'bg-amber-400'
                      : 'bg-slate-300 dark:bg-slate-600'
                }`}
              />
            </div>
            <div className="text-[11px] leading-tight">
              <div className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                {bar.qty}
              </div>
              <div className="text-slate-500 dark:text-slate-400 truncate">{bar.label}</div>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
