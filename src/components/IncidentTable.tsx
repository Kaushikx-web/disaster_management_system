import { AlertTriangle, CheckCircle2, Navigation, Split } from 'lucide-react';
import type { IncidentStatus, ReliefIncident } from '../schemas/swarm.ts';

interface IncidentTableProps {
  incidents: ReliefIncident[];
  selectedIncidentId: string;
  searchQuery: string;
  statusFilter: 'ALL' | IncidentStatus;
  onSearchChange: (value: string) => void;
  onStatusFilterChange: (value: 'ALL' | IncidentStatus) => void;
  onSelectIncident: (id: string) => void;
}

function StatusLabel({ status }: { status: IncidentStatus }) {
  switch (status) {
    case 'REROUTED_SAFE':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#D9430D] dark:text-orange-300">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          Rerouted Safe
        </span>
      );
    case 'SPLIT_FULFILLED':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-sky-700 dark:text-sky-300">
          <Split className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          Split Fulfilled
        </span>
      );
    case 'COMPLETED':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          Completed
        </span>
      );
    default:
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-300">
          <Navigation className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          Dispatched
        </span>
      );
  }
}

export function IncidentTable({
  incidents,
  selectedIncidentId,
  searchQuery,
  statusFilter,
  onSearchChange,
  onStatusFilterChange,
  onSelectIncident,
}: IncidentTableProps) {
  const filtered = incidents.filter((inc) => {
    const matchesStatus = statusFilter === 'ALL' || inc.status === statusFilter;
    const q = searchQuery.trim().toLowerCase();
    const matchesQuery =
      !q ||
      inc.code.toLowerCase().includes(q) ||
      inc.shelterName.toLowerCase().includes(q) ||
      inc.category.toLowerCase().includes(q);
    return matchesStatus && matchesQuery;
  });

  return (
    <section
      aria-label="Emergency Incident Queue"
      className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl shadow-[0_8px_30px_rgb(15,23,42,0.05)] flex flex-col h-full overflow-hidden"
    >
      <div className="p-4 border-b border-slate-200/80 dark:border-slate-800 space-y-3">
        <div className="flex items-center justify-between gap-4">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white font-display">
            Active Incident Queue
          </h2>
          <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
            {filtered.length} of {incidents.length} shown
          </span>
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <label htmlFor="incident-search" className="sr-only">
            Filter incidents by shelter or code
          </label>
          <input
            id="incident-search"
            type="search"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search shelter, SOS code, or cargo..."
            className="flex-1 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FF5A1F]"
          />

          <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl p-0.5">
            {(
              [
                ['ALL', 'All'],
                ['REROUTED_SAFE', 'Rerouted'],
                ['SPLIT_FULFILLED', 'Split'],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => onStatusFilterChange(val)}
                className={`px-2.5 py-1 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FF5A1F] ${
                  statusFilter === val
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="overflow-x-auto flex-1">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-slate-200/80 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
              <th scope="col" className="py-2.5 px-4 font-medium">
                Incident
              </th>
              <th scope="col" className="py-2.5 px-3 font-medium">
                Cargo
              </th>
              <th scope="col" className="py-2.5 px-3 font-medium">
                Status
              </th>
              <th scope="col" className="py-2.5 px-4 font-medium text-right">
                ETA
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={4} className="py-8 px-4 text-center text-slate-500 dark:text-slate-400">
                  No relief incidents match the active filter.
                </td>
              </tr>
            ) : (
              filtered.map((inc) => {
                const isSelected = inc.id === selectedIncidentId;
                return (
                  <tr
                    key={inc.id}
                    tabIndex={0}
                    aria-selected={isSelected}
                    onClick={() => onSelectIncident(inc.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onSelectIncident(inc.id);
                      }
                    }}
                    className={`cursor-pointer transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#FF5A1F] ${
                      isSelected
                        ? 'bg-orange-50/85 dark:bg-orange-950/30'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <td className="py-3 px-4 align-top">
                      <div className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                        {inc.code}
                      </div>
                      <div className="text-slate-600 dark:text-slate-300 mt-0.5 line-clamp-1">
                        {inc.shelterName}
                      </div>
                    </td>
                    <td className="py-3 px-3 align-top text-slate-700 dark:text-slate-300">
                      <div className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                        {inc.quantity.toLocaleString()}
                      </div>
                      <div className="text-slate-500 dark:text-slate-400 mt-0.5">
                        {inc.category.replace('_', ' ')}
                      </div>
                    </td>
                    <td className="py-3 px-3 align-top whitespace-nowrap">
                      <StatusLabel status={inc.status} />
                      {inc.allocation?.isSplitOrder && (
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          {inc.allocation.allocations.length} depots
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 align-top text-right font-mono tabular-nums text-slate-900 dark:text-slate-100 whitespace-nowrap">
                      {inc.routeDecision?.etaMinutes ?? '--'} min
                      {inc.routeDecision && inc.routeDecision.etaDeltaMinutes !== 0 && (
                        <div className="text-[11px] text-[#FF5A1F] dark:text-orange-300">
                          {inc.routeDecision.etaDeltaMinutes > 0 ? '+' : ''}
                          {inc.routeDecision.etaDeltaMinutes}m
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
