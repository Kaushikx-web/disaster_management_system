import { CheckCircle2, CloudLightning, Compass, ExternalLink, PackageCheck, Radio } from 'lucide-react';
import type {
  FleetTruck,
  HazardEvent,
  ReliefIncident,
  UserRole,
} from '../schemas/swarm.ts';

interface AgentPipelinePanelProps {
  incident: ReliefIncident | undefined;
  truck: FleetTruck | undefined;
  hazards: HazardEvent[];
  activeRole: UserRole;
  onAcknowledgeManifest: (incidentId: string) => void;
  acknowledgingId: string | null;
}

export function AgentPipelinePanel({
  incident,
  truck,
  hazards,
  activeRole,
  onAcknowledgeManifest,
  acknowledgingId,
}: AgentPipelinePanelProps) {
  if (!incident) {
    return (
      <section className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-6 text-sm text-slate-500 dark:text-slate-400 shadow-[0_8px_30px_rgb(15,23,42,0.05)]">
        Select an active SOS incident from the queue or map to inspect the 4-agent swarm pipeline.
      </section>
    );
  }

  const latestHazard = hazards[0];
  const canAcknowledge = activeRole === 'dispatcher' || activeRole === 'driver';

  return (
    <section
      aria-label="Four-Agent Swarm Reasoning Pipeline"
      className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4"
    >
      {/* Agent 1: Hazard & Telemetry Sentinel */}
      <article className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 shadow-[0_8px_30px_rgb(15,23,42,0.05)] flex flex-col justify-between gap-3">
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2 font-display">
              <CloudLightning className="w-4 h-4 text-[#FF5A1F] shrink-0" aria-hidden="true" />
              01. Hazard Sentinel
            </h3>
            <span
              className={`text-xs font-semibold ${
                latestHazard
                  ? 'text-red-600 dark:text-red-400'
                  : 'text-emerald-700 dark:text-emerald-400'
              }`}
            >
              {latestHazard ? latestHazard.severity : 'Nominal'}
            </span>
          </div>

          {latestHazard ? (
            <div className="space-y-1.5 text-xs text-slate-600 dark:text-slate-300">
              <p className="font-medium text-slate-900 dark:text-slate-100">{latestHazard.title}</p>
              <p className="text-slate-500 dark:text-slate-400 leading-relaxed">
                {latestHazard.description}
              </p>
              <p className="font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
                Precip {latestHazard.precipMm} mm/h · Gusts {latestHazard.windGustKmh} km/h
              </p>
            </div>
          ) : (
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              Polling Google Weather conditions and public alerts across Mumbai–Raigad relief corridors. No threshold breaches active.
            </p>
          )}
        </div>

        {latestHazard && (
          <p className="text-[11px] text-slate-500 dark:text-slate-400 pt-2 border-t border-slate-100 dark:border-slate-800">
            Source:{' '}
            <a
              href={latestHazard.sourceUri}
              target="_blank"
              rel="noopener noreferrer"
              className="text-sky-700 dark:text-sky-300 hover:underline inline-flex items-center gap-1"
            >
              {latestHazard.sourceName}
              <ExternalLink className="w-3 h-3" aria-hidden="true" />
            </a>
          </p>
        )}
      </article>

      {/* Agent 2: Inventory & Supplier Allocation */}
      <article className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 shadow-[0_8px_30px_rgb(15,23,42,0.05)] flex flex-col justify-between gap-3">
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2 font-display">
              <PackageCheck className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" aria-hidden="true" />
              02. Inventory Agent
            </h3>
            <span className="text-xs font-semibold text-sky-700 dark:text-sky-300">
              {incident.allocation?.isSplitOrder ? 'Split Order' : 'Single Depot'}
            </span>
          </div>

          {incident.allocation ? (
            <div className="space-y-2 text-xs">
              <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                {incident.allocation.rationale}
              </p>
              <ul className="space-y-1 pt-1">
                {incident.allocation.allocations.map((line) => (
                  <li
                    key={line.depotId}
                    className="flex items-center justify-between gap-2 text-slate-800 dark:text-slate-200 font-mono text-[11px]"
                  >
                    <span className="truncate">{line.depotName}</span>
                    <span className="tabular-nums text-sky-700 dark:text-sky-300 shrink-0">
                      {line.quantityAllocated.toLocaleString()} ({line.distanceKm} km)
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Awaiting regional stock allocation.
            </p>
          )}
        </div>

        <p className="text-[11px] text-slate-500 dark:text-slate-400 pt-2 border-t border-slate-100 dark:border-slate-800">
          {incident.allocation?.usedGeminiNegotiation
            ? 'Gemini Function Calling negotiated split fulfillment'
            : 'Deterministic nearest-depot match (0 LLM calls)'}
        </p>
      </article>

      {/* Agent 3: Safe-Corridor Routing */}
      <article className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 shadow-[0_8px_30px_rgb(15,23,42,0.05)] flex flex-col justify-between gap-3">
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2 font-display">
              <Compass className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
              03. Corridor Router
            </h3>
            <span
              className={`text-xs font-semibold ${
                incident.routeDecision?.reroutedDueToHazard
                  ? 'text-[#FF5A1F] dark:text-orange-300'
                  : 'text-emerald-700 dark:text-emerald-400'
              }`}
            >
              {incident.routeDecision?.reroutedDueToHazard ? 'Detour Active' : 'Clear Path'}
            </span>
          </div>

          {incident.routeDecision ? (
            <div className="space-y-1.5 text-xs">
              <p className="font-medium text-slate-900 dark:text-slate-100">
                {incident.routeDecision.selectedRoute.label}
              </p>
              <p className="text-slate-500 dark:text-slate-400 leading-relaxed">
                {incident.routeDecision.decisionRationale}
              </p>
              <p className="font-mono tabular-nums text-[11px] text-slate-700 dark:text-slate-300">
                {(incident.routeDecision.selectedRoute.distanceMeters / 1000).toFixed(1)} km · ETA{' '}
                {incident.routeDecision.etaMinutes} mins
                {incident.routeDecision.rejectedRoutes.length > 0
                  ? ` · ${incident.routeDecision.rejectedRoutes.length} hazard path rejected`
                  : ''}
              </p>
            </div>
          ) : (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Computing safe corridor geometry.
            </p>
          )}
        </div>

        <p className="text-[11px] text-slate-500 dark:text-slate-400 pt-2 border-t border-slate-100 dark:border-slate-800">
          {incident.routeDecision?.usedGeminiTieBreak
            ? 'Gemini Structured Output resolved corridor tie-break'
            : 'Deterministic polygon-clearance scoring'}
        </p>
      </article>

      {/* Agent 4: Dispatch & Field Comms Coordinator */}
      <article className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 shadow-[0_8px_30px_rgb(15,23,42,0.05)] flex flex-col justify-between gap-3">
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2 font-display">
              <Radio className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
              04. Field Coordinator
            </h3>
            <span className="text-xs font-mono text-slate-600 dark:text-slate-300">
              {truck?.callsign ?? incident.assignedTruckId}
            </span>
          </div>

          {incident.manifest ? (
            <div className="space-y-2 text-xs">
              <p className="text-slate-700 dark:text-slate-200">
                {incident.manifest.shelterEtaNotification}
              </p>
              <ul className="space-y-1 text-slate-500 dark:text-slate-400">
                {incident.manifest.checklist.slice(0, 2).map((item, idx) => (
                  <li key={idx} className="leading-snug">
                    · {item}
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Preparing driver manifest checklist.
            </p>
          )}
        </div>

        <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
          {incident.manifest?.acknowledgedByDriver ? (
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
              <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
              Driver Acknowledged
            </span>
          ) : (
            <button
              type="button"
              disabled={!canAcknowledge || acknowledgingId === incident.id}
              onClick={() => onAcknowledgeManifest(incident.id)}
              className="px-3 py-1.5 text-xs font-medium bg-slate-900 dark:bg-slate-800 hover:bg-[#FF5A1F] dark:hover:bg-[#FF5A1F] disabled:opacity-50 text-white rounded-xl transition-colors whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FF5A1F]"
            >
              {acknowledgingId === incident.id ? 'Confirming...' : 'Acknowledge Manifest'}
            </button>
          )}
          <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
            {incident.manifest?.driverName ?? ''}
          </span>
        </div>
      </article>
    </section>
  );
}
