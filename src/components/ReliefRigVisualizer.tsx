import { useState } from 'react';
import { Box, ChevronLeft, ChevronRight, Minus, Plus, RotateCcw, Truck } from 'lucide-react';
import type { FleetTruck, ReliefIncident } from '../schemas/swarm.ts';

interface ReliefRigVisualizerProps {
  incident: ReliefIncident | undefined;
  truck: FleetTruck | undefined;
  onPrevIncident: () => void;
  onNextIncident: () => void;
}

export function ReliefRigVisualizer({
  incident,
  truck,
  onPrevIncident,
  onNextIncident,
}: ReliefRigVisualizerProps) {
  const [zoom, setZoom] = useState(1);
  const [viewMode, setViewMode] = useState<'unit' | 'hub'>('unit');

  const code = incident?.code ?? 'SOS-401';
  const callsign = truck?.callsign ?? 'AEGIS-01';
  const categoryLabel = incident
    ? `${incident.quantity.toLocaleString()} ${incident.category.replace('_', ' ').toUpperCase()}`
    : 'STANDBY PAYLOAD';
  const isRerouted = Boolean(incident?.routeDecision?.reroutedDueToHazard);

  return (
    <section
      aria-label="Unit Digital Twin Visualizer"
      className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-2xl p-5 flex flex-col justify-between gap-4 shadow-sm"
    >
      {/* Top Card Bar */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
          <Truck className="w-4 h-4 text-[#FF551A]" aria-hidden="true" />
          <span>{viewMode === 'unit' ? 'Relief Unit Visual' : 'Isometric Hub Twin'}</span>
        </div>

        <button
          type="button"
          onClick={() => setViewMode((v) => (v === 'unit' ? 'hub' : 'unit'))}
          className="px-3 py-1.5 text-xs font-medium bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-lg transition-colors inline-flex items-center gap-1.5 whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FF551A]"
        >
          <Box className="w-3.5 h-3.5" aria-hidden="true" />
          {viewMode === 'unit' ? 'Hub Schematic' : 'Unit View'}
        </button>
      </div>

      {/* Interactive Zoomable SVG Stage */}
      <div className="relative h-56 sm:h-64 w-full overflow-hidden rounded-xl bg-gradient-to-b from-slate-50 to-slate-100/90 dark:from-slate-950 dark:to-slate-900 border border-slate-200/70 dark:border-slate-800 flex items-center justify-center">
        <div
          style={{ transform: `scale(${zoom})` }}
          className="transition-transform duration-200 ease-out w-full h-full flex items-center justify-center p-4"
        >
          {viewMode === 'unit' ? (
            <svg
              viewBox="0 0 640 260"
              className="w-full h-full max-w-[540px]"
              role="img"
              aria-label={`Stacked relief container carrier ${callsign} assigned to ${code}`}
            >
              {/* Ground Shadow */}
              <ellipse cx="320" cy="232" rx="265" ry="12" fill="rgba(15,23,42,0.12)" />

              {/* Track / Roadway Line */}
              <line x1="32" y1="224" x2="608" y2="224" stroke="#94A3B8" strokeWidth="3" />

              {/* Top Light-Silver Relief Module */}
              <g>
                <rect
                  x="130"
                  y="24"
                  width="380"
                  height="86"
                  rx="4"
                  fill="#E2E8F0"
                  stroke="#94A3B8"
                  strokeWidth="2"
                />
                {Array.from({ length: 18 }).map((_, idx) => (
                  <line
                    key={`top-rib-${idx}`}
                    x1={148 + idx * 20}
                    y1="28"
                    x2={148 + idx * 20}
                    y2="106"
                    stroke="#CBD5E1"
                    strokeWidth="4"
                  />
                ))}
                <rect x="130" y="24" width="380" height="8" fill="#F8FAFC" opacity="0.7" />
              </g>

              {/* Lower Signature Orange Relief Container */}
              <g>
                <rect
                  x="130"
                  y="112"
                  width="380"
                  height="88"
                  rx="4"
                  fill="#FF551A"
                  stroke="#C2410C"
                  strokeWidth="2"
                />
                {Array.from({ length: 18 }).map((_, idx) => (
                  <line
                    key={`bot-rib-${idx}`}
                    x1={148 + idx * 20}
                    y1="116"
                    x2={148 + idx * 20}
                    y2="196"
                    stroke="#EA580C"
                    strokeWidth="4"
                  />
                ))}
                {/* Brand Mark Plate */}
                <rect x="148" y="128" width="96" height="24" rx="4" fill="#FFFFFF" opacity="0.95" />
                <text
                  x="196"
                  y="144"
                  textAnchor="middle"
                  fill="#0F172A"
                  fontSize="12"
                  fontWeight="700"
                  fontFamily="Outfit, sans-serif"
                >
                  AegisGrid
                </text>
                {/* Live Assignment Stencil */}
                <text
                  x="492"
                  y="148"
                  textAnchor="end"
                  fill="#FFFFFF"
                  fontSize="21"
                  fontWeight="700"
                  fontFamily="JetBrains Mono, monospace"
                >
                  #{code}
                </text>
                <text
                  x="492"
                  y="170"
                  textAnchor="end"
                  fill="#FFEDD5"
                  fontSize="13"
                  fontWeight="600"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {callsign}
                </text>
                <text
                  x="150"
                  y="186"
                  fill="#FFEDD5"
                  fontSize="10"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {categoryLabel} · {isRerouted ? 'SAFE BYPASS ACTIVE' : 'PRIMARY CORRIDOR'}
                </text>
              </g>

              {/* Heavy Intermodal Chassis & Bogies */}
              <rect x="74" y="200" width="492" height="10" rx="2" fill="#1E293B" />
              {/* Left Bogie */}
              <rect x="104" y="210" width="84" height="10" rx="3" fill="#334155" />
              <circle cx="122" cy="220" r="11" fill="#0F172A" stroke="#64748B" strokeWidth="3" />
              <circle cx="170" cy="220" r="11" fill="#0F172A" stroke="#64748B" strokeWidth="3" />
              {/* Right Bogie */}
              <rect x="452" y="210" width="84" height="10" rx="3" fill="#334155" />
              <circle cx="470" cy="220" r="11" fill="#0F172A" stroke="#64748B" strokeWidth="3" />
              <circle cx="518" cy="220" r="11" fill="#0F172A" stroke="#64748B" strokeWidth="3" />
            </svg>
          ) : (
            <svg
              viewBox="0 0 640 260"
              className="w-full h-full max-w-[540px]"
              role="img"
              aria-label="Isometric emergency supply depot conveyor schematic"
            >
              {/* Isometric Logistics Grid Base */}
              <polygon points="320,22 570,130 320,238 70,130" fill="#E2E8F0" stroke="#CBD5E1" strokeWidth="2" />
              {/* Warehouse Blocks */}
              <polygon points="180,95 270,56 355,93 265,132" fill="#FFFFFF" stroke="#94A3B8" strokeWidth="1.5" />
              <polygon points="180,95 265,132 265,168 180,131" fill="#CBD5E1" />
              <polygon points="265,132 355,93 355,129 265,168" fill="#94A3B8" />
              {/* Active Dispatch Conveyor Line */}
              <line x1="250" y1="158" x2="465" y2="112" stroke="#3B82F6" strokeWidth="8" strokeLinecap="round" />
              <circle cx="358" cy="135" r="9" fill="#FF551A" stroke="#FFFFFF" strokeWidth="3" />
              {/* Relief Crates */}
              <rect x="304" y="128" width="22" height="16" rx="2" fill="#F59E0B" stroke="#B45309" />
              <rect x="404" y="106" width="22" height="16" rx="2" fill="#FF551A" stroke="#C2410C" />
              <text
                x="320"
                y="214"
                textAnchor="middle"
                fill="#334155"
                fontSize="12"
                fontWeight="600"
                fontFamily="JetBrains Mono, monospace"
              >
                CASCADIA REGIONAL HUB · {incident?.allocation?.isSplitOrder ? 'MULTI-DEPOT SPLIT ACTIVE' : 'PRIMARY DISPATCH BAY'}
              </text>
            </svg>
          )}
        </div>
      </div>

      {/* Bottom Controls Row (Zoom + Reset + Prev/Next Incident) */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <div className="flex items-center bg-slate-100 dark:bg-slate-800 rounded-lg p-0.5">
            <button
              type="button"
              aria-label="Zoom out unit visual"
              onClick={() => setZoom((z) => Math.max(0.8, Number((z - 0.1).toFixed(2))))}
              className="p-1.5 text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FF551A]"
            >
              <Minus className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              aria-label="Zoom in unit visual"
              onClick={() => setZoom((z) => Math.min(1.3, Number((z + 0.1).toFixed(2))))}
              className="p-1.5 text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FF551A]"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => setZoom(1)}
            className="px-3 py-1.5 text-xs font-medium bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-lg transition-colors inline-flex items-center gap-1.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FF551A]"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            Reset View
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            aria-label="Previous relief incident"
            onClick={onPrevIncident}
            className="p-1.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-lg transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FF551A]"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            aria-label="Next relief incident"
            onClick={onNextIncident}
            className="p-1.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-lg transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FF551A]"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </section>
  );
}
