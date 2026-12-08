import { useState } from 'react';
import { BarChart3, Boxes, MoreVertical } from 'lucide-react';
import type { HazardEvent, ReliefIncident, WarehouseDepot } from '../schemas/swarm.ts';

export type TimeframeRange = 'Today' | '7 Days' | '30 Days';

interface PerformanceInsightsCardProps {
  incidents: ReliefIncident[];
  hazardsCount: number;
  reroutedCount: number;
  overviewRange?: TimeframeRange;
}

/**
 * Dual-series hatched-track bar chart matching "Performance Insights",
 * driven live by active incidents, hazard count, reroutes, and selected timeframe.
 */
export function PerformanceInsightsCard({
  incidents,
  hazardsCount,
  reroutedCount,
  overviewRange = 'Today',
}: PerformanceInsightsCardProps) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const rangeBoost = overviewRange === 'Today' ? 0 : overviewRange === '7 Days' ? 6 : 11;
  const splitCount = incidents.filter((i) => i.allocation?.isSplitOrder).length;
  const ackedCount = incidents.filter((i) => i.manifest?.acknowledgedByDriver).length;
  const totalCount = Math.max(1, incidents.length);
  const ackPct = Math.round((ackedCount / totalCount) * 100);
  const avgEta =
    incidents.length > 0
      ? Math.round(
          incidents.reduce((s, i) => s + (i.routeDecision?.etaMinutes ?? 30), 0) / incidents.length
        )
      : 30;

  const clamp = (v: number) => Math.max(18, Math.min(96, Math.round(v)));

  const series = [
    {
      label: '01h',
      pct: clamp(28 + incidents.length * 4 + rangeBoost),
      value: `${incidents.length} SOS active`,
    },
    {
      label: '02h',
      pct: clamp(36 + splitCount * 14 + rangeBoost),
      value: `${splitCount} split orders`,
    },
    {
      label: '03h',
      pct: clamp(32 + ackPct * 0.42 + rangeBoost * 0.5),
      value: `${ackPct}% acked`,
    },
    {
      label: '04h',
      pct: clamp(84 - Math.min(45, avgEta * 0.7) + rangeBoost * 0.4),
      value: `${avgEta}m avg ETA`,
    },
    {
      label: '05h',
      pct: clamp(46 + reroutedCount * 14 + hazardsCount * 7),
      value: `${reroutedCount} hazard reroutes`,
    },
    {
      label: 'Now',
      pct: clamp(50 + incidents.length * 6 + hazardsCount * 5 + rangeBoost),
      value: `${hazardsCount} hazards · live`,
    },
  ];

  return (
    <section
      aria-label="Performance Insights"
      className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 shadow-[0_8px_30px_rgb(15,23,42,0.05)] flex flex-col justify-between gap-3"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="w-7 h-7 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-600 dark:text-slate-300">
            <BarChart3 className="w-3.5 h-3.5" aria-hidden="true" />
          </span>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white font-display">
            Performance Insights
          </h3>
        </div>
        <div className="flex items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-[#FF5A1F]" aria-hidden="true" />
            Corridor
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-amber-400" aria-hidden="true" />
            Dispatches
          </span>
        </div>
      </div>

      <div className="flex gap-2.5 items-end pt-1">
        <div className="flex flex-col justify-between h-36 text-[10px] font-mono text-slate-400 dark:text-slate-500 pb-5">
          <span>90%</span>
          <span>60%</span>
          <span>30%</span>
          <span>15%</span>
        </div>

        <div className="grid grid-cols-6 gap-2 flex-1">
          {series.map((col, idx) => {
            const useOrange = idx % 2 === 0;
            return (
              <div
                key={col.label}
                onMouseEnter={() => setHoveredIdx(idx)}
                onMouseLeave={() => setHoveredIdx(null)}
                className="relative flex flex-col items-center gap-1.5 group"
              >
                {hoveredIdx === idx && (
                  <div className="absolute -top-7 left-1/2 -translate-x-1/2 z-10 px-2 py-0.5 rounded bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-[10px] font-mono whitespace-nowrap shadow-md pointer-events-none">
                    {col.pct}% · {col.value}
                  </div>
                )}
                <div className="w-full h-32 rounded-xl hatched-track flex items-end p-0.5 overflow-hidden">
                  <div
                    className={`w-full rounded-lg transition-all duration-300 ${
                      useOrange
                        ? 'bg-gradient-to-t from-[#FF5A1F] to-[#FF8A5B]'
                        : 'bg-gradient-to-t from-amber-500 to-amber-300'
                    }`}
                    style={{ height: `${col.pct}%` }}
                  />
                </div>
                <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                  {col.label}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}

interface InventorySnapshotCardProps {
  depots: WarehouseDepot[];
}

/**
 * Live inventory bar chart scaled dynamically from actual remaining depot stock
 * (water units, medical kits, generators, and dry rations).
 */
export function InventorySnapshotCard({ depots }: InventorySnapshotCardProps) {
  const [hoveredDepot, setHoveredDepot] = useState<string | null>(null);

  const depotScore = (d: WarehouseDepot) =>
    Math.round(
      d.stock.water_liters / 50 +
        d.stock.medical_kits +
        d.stock.generators * 12 +
        d.stock.dry_rations / 10
    );

  const totalWater = depots.reduce((s, d) => s + d.stock.water_liters, 0);
  const totalMedKits = depots.reduce((s, d) => s + d.stock.medical_kits, 0);
  const totalGenerators = depots.reduce((s, d) => s + d.stock.generators, 0);
  const totalRations = depots.reduce((s, d) => s + d.stock.dry_rations, 0);
  const totalUnits = totalWater + totalMedKits + totalGenerators + totalRations;

  const sortedDepots = [...depots]
    .sort((a, b) => depotScore(a) - depotScore(b))
    .slice(0, 4);

  const maxScore = Math.max(1, ...sortedDepots.map(depotScore));
  const totalCapPct = Math.max(12, Math.min(98, Math.round((totalUnits / 80621) * 94)));

  const bars = [
    ...sortedDepots.map((d) => {
      const score = depotScore(d);
      const depotUnits =
        d.stock.water_liters + d.stock.medical_kits + d.stock.generators + d.stock.dry_rations;
      return {
        id: d.id,
        label: d.id.replace('depot_', '').split('_')[0].slice(0, 4).toUpperCase(),
        pct: Math.max(14, Math.min(88, Math.round((score / maxScore) * 84))),
        value: depotUnits,
        detail: `${d.stock.medical_kits} kits · ${(d.stock.water_liters / 1000).toFixed(1)}kL · ${d.stock.generators} gen`,
        isTotal: false,
      };
    }),
    {
      id: 'total',
      label: 'TOTAL',
      pct: totalCapPct,
      value: totalUnits,
      detail: `${totalMedKits} kits · ${(totalWater / 1000).toFixed(1)}kL · ${totalGenerators} gen`,
      isTotal: true,
    },
  ];

  return (
    <section
      aria-label="Inventory Snapshot"
      className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 shadow-[0_8px_30px_rgb(15,23,42,0.05)] flex flex-col justify-between gap-3"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="w-7 h-7 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-600 dark:text-slate-300">
            <Boxes className="w-3.5 h-3.5" aria-hidden="true" />
          </span>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white font-display">
            Inventory Snapshot
          </h3>
        </div>
        <div className="text-right">
          <div className="text-sm font-bold font-mono tabular-nums text-slate-900 dark:text-white leading-none">
            {totalUnits.toLocaleString()}
          </div>
          <div className="text-[10px] text-slate-500 dark:text-slate-400">total units</div>
        </div>
      </div>

      <div className="flex gap-2.5 items-end pt-1">
        <div className="flex flex-col justify-between h-36 text-[10px] font-mono text-slate-400 dark:text-slate-500 pb-5">
          <span>100%</span>
          <span>60%</span>
          <span>30%</span>
          <span>0%</span>
        </div>

        <div className="grid grid-cols-5 gap-2 flex-1 items-end">
          {bars.map((bar, idx) => (
            <div
              key={bar.id}
              onMouseEnter={() => setHoveredDepot(bar.id)}
              onMouseLeave={() => setHoveredDepot(null)}
              className="relative flex flex-col items-center gap-1.5"
            >
              {hoveredDepot === bar.id && (
                <div className="absolute -top-7 left-1/2 -translate-x-1/2 z-10 px-2 py-0.5 rounded bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-[10px] font-mono whitespace-nowrap shadow-md pointer-events-none">
                  {bar.detail}
                </div>
              )}
              <div className="w-full h-32 flex items-end">
                <div
                  title={`${bar.label}: ${bar.detail}`}
                  className={`w-full rounded-t-lg transition-all duration-300 ${
                    bar.isTotal
                      ? 'bg-[#FF5A1F] hatched-track'
                      : idx >= 2
                        ? 'bg-gradient-to-t from-amber-500/85 to-amber-300/85'
                        : 'bg-slate-200 dark:bg-slate-700'
                  }`}
                  style={{ height: `${bar.pct}%` }}
                />
              </div>
              <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                {bar.label}
              </span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

interface PerformanceOverviewCardProps {
  incident: ReliefIncident | undefined;
}

/**
 * 4-bar pastel/orange hatched-track chart matching "Performance Overview" in the
 * Smart Logistics Hub inspector, computed live from the selected incident.
 */
export function PerformanceOverviewCard({ incident }: PerformanceOverviewCardProps) {
  const isRerouted = Boolean(incident?.routeDecision?.reroutedDueToHazard);
  const isSplit = Boolean(incident?.allocation?.isSplitOrder);
  const acked = Boolean(incident?.manifest?.acknowledgedByDriver);
  const eta = incident?.routeDecision?.etaMinutes ?? 30;
  const speedPct = Math.max(58, Math.min(96, Math.round(105 - eta * 0.85)));

  const metrics = [
    {
      name: 'Stability',
      pct: isRerouted ? 89 : 82,
      colorClass: 'bg-[#B9B6CE] dark:bg-indigo-400/70 text-slate-900 dark:text-white',
    },
    {
      name: 'Agility',
      pct: isSplit ? 92 : 76,
      colorClass: 'bg-[#C4D3DC] dark:bg-sky-400/65 text-slate-900 dark:text-white',
    },
    {
      name: 'Safety',
      pct: isRerouted ? 95 : 86,
      colorClass: 'bg-[#FF5A1F] text-white',
    },
    {
      name: 'Speed',
      pct: acked ? speedPct : Math.max(55, speedPct - 8),
      colorClass: 'bg-[#BDD0B6] dark:bg-emerald-400/65 text-slate-900 dark:text-white',
    },
  ];

  return (
    <section
      aria-label="Unit Performance Overview"
      className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 shadow-[0_8px_30px_rgb(15,23,42,0.05)] flex flex-col justify-between gap-3"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="w-7 h-7 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-600 dark:text-slate-300">
            <BarChart3 className="w-3.5 h-3.5" aria-hidden="true" />
          </span>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white font-display">
            Performance Overview
          </h3>
        </div>
        <span className="text-[11px] font-mono text-slate-400 flex items-center gap-1">
          #{incident?.code ?? 'SOS-401'}
          <MoreVertical className="w-4 h-4" aria-hidden="true" />
        </span>
      </div>

      <div className="grid grid-cols-4 gap-3 pt-1">
        {metrics.map((m) => (
          <div
            key={m.name}
            className="h-36 rounded-2xl hatched-track flex items-end p-1 overflow-hidden"
          >
            <div
              className={`w-full rounded-xl px-2 py-2.5 flex flex-col justify-between transition-all duration-300 ${m.colorClass}`}
              style={{ height: `${m.pct}%` }}
            >
              <span className="text-[11px] font-medium leading-tight truncate">{m.name}</span>
              <span className="text-sm font-bold font-mono tabular-nums">{m.pct}%</span>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

interface RiskDistributionCardProps {
  incidents: ReliefIncident[];
  hazards: HazardEvent[];
  totalStock: number;
  overviewRange?: TimeframeRange;
}

/**
 * Multi-color vertical equalizer spectrum chart computed dynamically from live
 * hazards, rerouted corridors, split allocations, depot stock, and timeframe.
 */
export function RiskDistributionCard({
  incidents,
  hazards,
  totalStock,
  overviewRange = 'Today',
}: RiskDistributionCardProps) {
  const reroutedCount = incidents.filter((i) => i.routeDecision?.reroutedDueToHazard).length;
  const splitCount = incidents.filter((i) => i.allocation?.isSplitOrder).length;
  const extremeCount = hazards.filter(
    (h) => h.severity === 'EXTREME' || h.severity === 'SEVERE'
  ).length;
  const avgPrecip =
    hazards.length > 0
      ? hazards.reduce((s, h) => s + h.precipMm, 0) / hazards.length
      : 20;

  const rangeFactor = overviewRange === 'Today' ? 1 : overviewRange === '7 Days' ? 4 : 10;

  // Dynamic category weights normalized to 100%
  const wWeather = Math.max(1, hazards.length * 2 + Math.round(avgPrecip / 20));
  const wDamage = Math.max(1, extremeCount * 3 + reroutedCount);
  const wReroute = Math.max(1, reroutedCount * 2 + incidents.length);
  const wReserve = Math.max(1, splitCount * 2 + 2);
  const wTotal = wWeather + wDamage + wReroute + wReserve;

  const weatherPct = Math.round((wWeather / wTotal) * 100);
  const damagePct = Math.round((wDamage / wTotal) * 100);
  const reroutePct = Math.round((wReroute / wTotal) * 100);
  const reservePct = Math.max(1, 100 - weatherPct - damagePct - reroutePct);

  const clampBar = (v: number) => Math.max(18, Math.min(94, Math.round(v)));
  const spectrum = [
    // Amber: Weather Surge (7 bars)
    ...[0.65, 0.85, 0.72, 1.0, 0.82, 0.92, 0.68].map((m) =>
      clampBar((24 + hazards.length * 10 + avgPrecip * 0.25) * m)
    ),
    // Red: Bridge & Flood Damage (7 bars)
    ...[0.7, 0.9, 0.78, 1.0, 0.84, 0.88, 0.72].map((m) =>
      clampBar((34 + extremeCount * 16 + reroutedCount * 12) * m)
    ),
    // Teal: Reroute Load (7 bars)
    ...[0.65, 0.86, 1.0, 0.8, 0.72, 0.82, 0.6].map((m) =>
      clampBar((28 + reroutedCount * 14 + incidents.length * 6) * m)
    ),
    // Emerald: Split Reserves (7 bars)
    ...[0.58, 0.76, 0.92, 1.0, 0.84, 0.7, 0.78].map((m) =>
      clampBar((26 + splitCount * 14 + (totalStock > 50000 ? 12 : 6)) * m)
    ),
  ];

  return (
    <section
      aria-label="Risk Type Distribution"
      className="bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border border-slate-200/85 dark:border-slate-800 rounded-2xl p-4 shadow-[0_12px_36px_rgb(15,23,42,0.08)] flex flex-col justify-between gap-3"
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white font-display">
            Risk Type Distribution
          </h3>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
            Relief Assets Monitored ({overviewRange})
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-0.5">
            {(totalStock + incidents.length * rangeFactor * 10).toLocaleString()}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-x-4 gap-y-2 text-[11px]">
          <div>
            <div className="font-semibold font-mono text-amber-600 dark:text-amber-400">
              {weatherPct}% ({hazards.length * rangeFactor})
            </div>
            <div className="text-[10px] text-slate-500 dark:text-slate-400">Weather Surge</div>
          </div>
          <div>
            <div className="font-semibold font-mono text-red-600 dark:text-red-400">
              {damagePct}% ({extremeCount * rangeFactor})
            </div>
            <div className="text-[10px] text-slate-500 dark:text-slate-400">Bridge Damage</div>
          </div>
          <div>
            <div className="font-semibold font-mono text-teal-600 dark:text-teal-400">
              {reroutePct}% ({reroutedCount * rangeFactor})
            </div>
            <div className="text-[10px] text-slate-500 dark:text-slate-400">Reroute Load</div>
          </div>
          <div>
            <div className="font-semibold font-mono text-emerald-600 dark:text-emerald-400">
              {reservePct}% ({splitCount * rangeFactor})
            </div>
            <div className="text-[10px] text-slate-500 dark:text-slate-400">Split Reserves</div>
          </div>
        </div>
      </div>

      {/* Equalizer micro-bar spectrum */}
      <div className="h-20 flex items-end justify-between gap-1 pt-2 relative">
        {spectrum.map((val, idx) => {
          const color =
            idx < 7
              ? 'bg-amber-400/80'
              : idx < 14
                ? 'bg-red-500/85'
                : idx < 21
                  ? 'bg-teal-500/80'
                  : 'bg-emerald-500/80';
          const hasPeakDot = idx === 3 || idx === 10 || idx === 16 || idx === 24;
          return (
            <div key={idx} className="flex-1 flex flex-col items-center justify-end h-full relative">
              {hasPeakDot && (
                <span
                  className={`w-2 h-2 rounded-full mb-1 ring-2 ring-white dark:ring-slate-900 transition-all duration-300 ${
                    idx === 3
                      ? 'bg-amber-500'
                      : idx === 10
                        ? 'bg-red-600'
                        : idx === 16
                          ? 'bg-teal-500'
                          : 'bg-emerald-600'
                  }`}
                />
              )}
              <div
                className={`w-full rounded-t-xs transition-all duration-300 ${color}`}
                style={{ height: `${val}%` }}
              />
            </div>
          );
        })}
      </div>
    </section>
  );
}

interface TopRiskRegionsCardProps {
  incidents: ReliefIncident[];
  hazards: { id: string; title: string; areaName: string; severity: string }[];
  onSelectIncident: (id: string) => void;
  onSelectHazard: (id: string) => void;
  onViewAll: () => void;
}

/**
 * Clickable regional risk table matching "Top Risk Regions", sorting by highest
 * live risk score and focusing either hazards or incidents on the map & popover.
 */
export function TopRiskRegionsCard({
  incidents,
  hazards,
  onSelectIncident,
  onSelectHazard,
  onViewAll,
}: TopRiskRegionsCardProps) {
  const rows = [
    ...hazards.slice(0, 2).map((hz) => ({
      id: hz.id,
      kind: 'hazard' as const,
      region: hz.areaName,
      level: hz.severity === 'EXTREME' || hz.severity === 'SEVERE' ? 'High' : 'Moderate',
      score: hz.severity === 'EXTREME' ? 92 : 85,
    })),
    ...incidents.slice(0, 4).map((inc) => {
      const isRerouted = Boolean(inc.routeDecision?.reroutedDueToHazard);
      const isSplit = Boolean(inc.allocation?.isSplitOrder);
      return {
        id: inc.id,
        kind: 'incident' as const,
        region: inc.shelterName.split(' ').slice(0, 3).join(' '),
        level: isRerouted ? 'High' : isSplit ? 'Moderate' : 'Nominal',
        score: isRerouted ? 82 : isSplit ? 64 : 38,
      };
    }),
  ]
    .sort((a, b) => b.score - a.score)
    .slice(0, 5);

  return (
    <section
      aria-label="Top Risk Regions"
      className="bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border border-slate-200/85 dark:border-slate-800 rounded-2xl p-4 shadow-[0_12px_36px_rgb(15,23,42,0.08)] flex flex-col justify-between gap-2.5"
    >
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-white font-display">
          Top Risk Corridors
        </h3>
        <button
          type="button"
          onClick={onViewAll}
          className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 hover:underline"
        >
          View Details
        </button>
      </div>

      <table className="w-full text-left text-xs border-collapse">
        <thead>
          <tr className="text-[10px] text-slate-400 dark:text-slate-500 border-b border-slate-100 dark:border-slate-800">
            <th scope="col" className="pb-1.5 font-medium">Zone / Corridor</th>
            <th scope="col" className="pb-1.5 font-medium">Risk Level</th>
            <th scope="col" className="pb-1.5 font-medium text-right">Score</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
          {rows.map((r) => (
            <tr
              key={`${r.kind}_${r.id}`}
              tabIndex={0}
              onClick={() => (r.kind === 'hazard' ? onSelectHazard(r.id) : onSelectIncident(r.id))}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  if (r.kind === 'hazard') onSelectHazard(r.id);
                  else onSelectIncident(r.id);
                }
              }}
              className="cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
            >
              <td className="py-1.5 pr-2 font-medium text-slate-800 dark:text-slate-200 truncate max-w-[140px]">
                {r.region}
              </td>
              <td className="py-1.5 pr-2">
                <span
                  className={`text-[10px] font-semibold ${
                    r.level === 'High'
                      ? 'text-red-600 dark:text-red-400'
                      : r.level === 'Moderate'
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-emerald-700 dark:text-emerald-400'
                  }`}
                >
                  {r.level}
                </span>
              </td>
              <td className="py-1.5 text-right font-mono tabular-nums text-slate-900 dark:text-white font-semibold">
                {r.score}
                <span className="text-slate-400 font-normal">/100</span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

interface RiskTrendCardProps {
  incidents: ReliefIncident[];
  hazards: HazardEvent[];
  reroutedCount: number;
  hazardsCount: number;
  overviewRange?: TimeframeRange;
}

/**
 * Dynamic SVG risk trend area chart with active hazard surge window computed
 * directly from live incident risk, hazard severity, reroute count, and timeframe.
 */
export function RiskTrendCard({
  incidents,
  hazards,
  reroutedCount,
  hazardsCount,
  overviewRange = 'Today',
}: RiskTrendCardProps) {
  const maxHazardScore = hazards.reduce(
    (max, h) => Math.max(max, h.severity === 'EXTREME' ? 94 : 85),
    40
  );
  const rangeBoost = overviewRange === 'Today' ? 0 : overviewRange === '7 Days' ? 4 : 7;
  const peakScore = Math.min(98, Math.max(maxHazardScore, 62 + hazardsCount * 7 + reroutedCount * 6) + rangeBoost);
  const avgScore =
    incidents.length > 0
      ? Math.min(
          95,
          Math.round(
            incidents.reduce((s, inc) => {
              const incScore = inc.routeDecision?.reroutedDueToHazard
                ? 82
                : inc.allocation?.isSplitOrder
                  ? 64
                  : 42;
              return s + incScore;
            }, 0) / incidents.length
          ) +
            hazardsCount * 6
        )
      : 48;
  const exposureIncrease = Math.min(95, 36 + hazardsCount * 16 + reroutedCount * 14 + rangeBoost);

  // Convert risk values (0..100) to SVG Y coordinates (y=82 at 0, y=14 at 100)
  const toY = (score: number) => Math.max(14, Math.min(82, Math.round(84 - (score / 100) * 68)));
  const p0 = toY(32 + incidents.length * 3);
  const p1 = toY(42 + hazardsCount * 4);
  const p2 = toY(38 + reroutedCount * 5);
  const pPeak = toY(peakScore);
  const p4 = toY(avgScore + 6);
  const p5 = toY(avgScore);
  const p6 = toY(Math.max(38, avgScore - 4 + reroutedCount * 4));

  const lineD = `M 10 ${p0} L 60 ${p1} L 110 ${p2} C 132 ${p2 - 4}, 146 ${pPeak}, 165 ${pPeak} C 184 ${pPeak}, 198 ${p4}, 215 ${p4} L 265 ${p5} L 310 ${p6}`;
  const areaD = `${lineD} L 310 88 L 10 88 Z`;
  const surgeD = `M 110 ${p2} C 132 ${p2 - 4}, 146 ${pPeak}, 165 ${pPeak} C 184 ${pPeak}, 198 ${p4}, 215 ${p4} L 215 88 L 110 88 Z`;

  const rangeLabel =
    overviewRange === 'Today' ? 'Last 24h' : overviewRange === '7 Days' ? 'Last 7 Days' : 'Last 30 Days';

  return (
    <section
      aria-label="Risk Trend All Assets"
      className="bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border border-slate-200/85 dark:border-slate-800 rounded-2xl p-4 shadow-[0_12px_36px_rgb(15,23,42,0.08)] flex flex-col justify-between gap-2"
    >
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-white font-display">
          Risk Trend (All Assets)
        </h3>
        <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
          {rangeLabel}
        </span>
      </div>

      <div className="relative h-24 w-full">
        <svg viewBox="0 0 320 96" className="w-full h-full overflow-visible" aria-hidden="true">
          <defs>
            <linearGradient id="surgeBand" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#EF4444" stopOpacity="0.28" />
              <stop offset="100%" stopColor="#EF4444" stopOpacity="0.02" />
            </linearGradient>
          </defs>
          <path d={areaD} fill="#94A3B8" fillOpacity="0.14" />
          <path d={surgeD} fill="url(#surgeBand)" />
          <path d={lineD} fill="none" stroke="#DC2626" strokeWidth="2.2" />
          <circle cx="165" cy={pPeak} r="5" fill="#DC2626" stroke="#FFFFFF" strokeWidth="2" />
        </svg>
        <div className="absolute top-0 left-1/2 -translate-x-1/2 px-2 py-0.5 rounded bg-white/95 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[10px] font-mono font-semibold text-slate-800 dark:text-slate-100 shadow-xs">
          Peak {peakScore}/100
        </div>
      </div>

      <div className="flex items-center justify-between gap-2 text-[10px] pt-1 border-t border-slate-100 dark:border-slate-800">
        <span className="text-slate-600 dark:text-slate-300">
          Flood exposure <strong className="text-red-600 dark:text-red-400 font-mono">+{exposureIncrease}% ↑</strong>
        </span>
        <span className="text-slate-600 dark:text-slate-300">
          Avg Risk <strong className="text-red-600 dark:text-red-400 font-mono">{avgScore}/100</strong>
        </span>
      </div>
    </section>
  );
}
