import { useState } from 'react';
import {
  Box,
  ChevronLeft,
  ChevronRight,
  Minus,
  Plus,
  RotateCcw,
} from 'lucide-react';
import type {
  FleetTruck,
  HazardEvent,
  ReliefIncident,
  WarehouseDepot,
} from '../schemas/swarm.ts';

interface TopographicRiskMapStageProps {
  depots: WarehouseDepot[];
  incidents: ReliefIncident[];
  hazards: HazardEvent[];
  selectedIncidentId: string;
  focusedHazardId: string | null;
  onSelectIncident: (id: string) => void;
  onSelectHazard: (id: string) => void;
}

const GLOBAL_SUPPLY_HUBS = [
  { id: 'hub_ny', label: 'NEW YORK', lat: 40.71, lng: -74.01, color: '#0EA5E9' },
  { id: 'hub_lon', label: 'LONDON', lat: 51.51, lng: -0.13, color: '#D97706' },
  { id: 'hub_dxb', label: 'DUBAI', lat: 25.2, lng: 55.27, color: '#F59E0B' },
  { id: 'hub_sin', label: 'SINGAPORE', lat: 1.35, lng: 103.82, color: '#10B981' },
  { id: 'hub_tyo', label: 'TOKYO', lat: 35.68, lng: 139.69, color: '#10B981' },
  { id: 'hub_syd', label: 'SYDNEY', lat: -33.87, lng: 151.21, color: '#0D9488' },
];

/**
 * Animated 3D-extruded World Risk Map rendered behind the floating Command
 * dashboard cards, featuring sculpted continents, India focal relief,
 * sweeping global radar telemetry, and live animated relief arcs.
 */
export function TopographicRiskMapStage({
  depots,
  incidents,
  hazards,
  selectedIncidentId,
  focusedHazardId,
  onSelectIncident,
  onSelectHazard,
}: TopographicRiskMapStageProps) {
  // Global equirectangular projection into SVG 1400x760
  const projectWorld = (lat: number, lng: number) => {
    const x = ((lng + 170) / 345) * 1260 + 70;
    const y = ((78 - lat) / 136) * 620 + 65;
    return {
      x: Math.max(40, Math.min(1360, x)),
      y: Math.max(40, Math.min(710, y)),
    };
  };

  // Mumbai–Raigad India primary anchor (lat 19.04, lng 73.08 -> ~957, 334)
  const indiaAnchor = projectWorld(19.04, 73.08);

  // Fan out dense Maharashtra pins slightly around India's west coast for clean clickability at world scale
  const projectRegionalPin = (lat: number, lng: number, indexOffset = 0, ringRadius = 18) => {
    const dLat = (lat - 19.04) * 38;
    const dLng = (lng - 73.08) * 38;
    const angle = indexOffset * 1.15;
    return {
      x: indiaAnchor.x + dLng + Math.cos(angle) * (ringRadius * 0.35),
      y: indiaAnchor.y - dLat + Math.sin(angle) * (ringRadius * 0.35),
    };
  };

  return (
    <div className="relative w-full h-full min-h-[620px] lg:min-h-[690px] overflow-hidden select-none bg-[#F8FAFC] dark:bg-[#0B1220]">
      <svg
        viewBox="0 0 1400 760"
        preserveAspectRatio="xMidYMid slice"
        className="w-full h-full block"
        role="img"
        aria-label="AegisGrid animated 3D world risk and relief corridor map centered on India operations"
      >
        <defs>
          {/* 3D Extruded Continental Shadows */}
          <filter id="terrainExtrude" x="-10%" y="-10%" width="125%" height="130%">
            <feDropShadow dx="0" dy="9" stdDeviation="5.5" floodColor="#0F172A" floodOpacity="0.16" />
            <feDropShadow dx="0" dy="2.5" stdDeviation="1.8" floodColor="#0F172A" floodOpacity="0.11" />
          </filter>
          <filter id="hotspotGlow" x="-45%" y="-45%" width="190%" height="190%">
            <feGaussianBlur stdDeviation="8" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>

          {/* Sculpted Continental Gradients */}
          <linearGradient id="emeraldRelief" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#6AA158" />
            <stop offset="55%" stopColor="#4F8342" />
            <stop offset="100%" stopColor="#355F2C" />
          </linearGradient>
          <linearGradient id="softEmeraldRelief" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#94C085" />
            <stop offset="100%" stopColor="#6E9D60" />
          </linearGradient>
          <linearGradient id="ochreRelief" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#D6B85A" />
            <stop offset="60%" stopColor="#B59337" />
            <stop offset="100%" stopColor="#856A20" />
          </linearGradient>
          <linearGradient id="tealRelief" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#4BC3B5" />
            <stop offset="55%" stopColor="#2A9D8F" />
            <stop offset="100%" stopColor="#1A6E64" />
          </linearGradient>
          <linearGradient id="coralRelief" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#F2745B" />
            <stop offset="50%" stopColor="#DE523C" />
            <stop offset="100%" stopColor="#A93020" />
          </linearGradient>
          <linearGradient id="meridianSweepGrad" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#0EA5E9" stopOpacity="0" />
            <stop offset="50%" stopColor="#0EA5E9" stopOpacity="0.16" />
            <stop offset="100%" stopColor="#0EA5E9" stopOpacity="0" />
          </linearGradient>
          <radialGradient id="cycloneEyeGrad" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#EF4444" stopOpacity="0.45" />
            <stop offset="55%" stopColor="#F97316" stopOpacity="0.24" />
            <stop offset="100%" stopColor="#0EA5E9" stopOpacity="0" />
          </radialGradient>
          <radialGradient id="firePlumeGrad" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#FF5A1F" stopOpacity="0.65" />
            <stop offset="65%" stopColor="#F59E0B" stopOpacity="0.22" />
            <stop offset="100%" stopColor="#F59E0B" stopOpacity="0" />
          </radialGradient>
          <radialGradient id="studioVignette" cx="50%" cy="48%" r="68%">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0" />
            <stop offset="100%" stopColor="#E2E8F0" stopOpacity="0.42" />
          </radialGradient>
        </defs>

        {/* Subtle Global Latitude / Longitude Graticule */}
        <g opacity="0.26" className="stroke-slate-300 dark:stroke-slate-700" fill="none">
          <line x1="60" y1="185" x2="1340" y2="185" strokeWidth="0.9" strokeDasharray="4 6" />
          <line x1="60" y1="305" x2="1340" y2="305" strokeWidth="0.9" strokeDasharray="4 6" />
          <line x1="60" y1="421" x2="1340" y2="421" strokeWidth="1" />
          <line x1="60" y1="538" x2="1340" y2="538" strokeWidth="0.9" strokeDasharray="4 6" />
          <ellipse cx="700" cy="400" rx="630" ry="315" strokeWidth="1" />
          <ellipse cx="700" cy="400" rx="460" ry="270" strokeWidth="0.9" strokeDasharray="5 5" />
        </g>

        {/* Animated Global Meridian Radar Sweep */}
        <g className="animate-world-sweep" pointerEvents="none">
          <rect x="0" y="0" width="190" height="760" fill="url(#meridianSweepGrad)" />
          <line x1="95" y1="20" x2="95" y2="740" stroke="#38BDF8" strokeOpacity="0.25" strokeWidth="1.2" />
        </g>

        {/* Sculpted 3D World Continents */}
        <g className="animate-world-drift">
          {/* North America (Faded Sage / Emerald Left) */}
          <g filter="url(#terrainExtrude)" opacity="0.62">
            <path
              d="M 88 148 L 152 106 L 245 104 L 325 128 L 382 152 L 420 135 L 488 182 L 465 212 L 428 242 L 400 288 L 392 312 L 368 296 L 342 325 L 360 358 L 394 385 L 372 396 L 332 368 L 294 335 L 284 304 L 258 268 L 240 212 L 210 176 L 145 162 Z"
              fill="url(#softEmeraldRelief)"
            />
            <path
              d="M 225 142 L 310 138 L 390 176 L 368 238 L 288 244 L 236 196 Z"
              fill="#B6D8A8"
              opacity="0.38"
            />
          </g>

          {/* Greenland (Subtle Northern Ice Relief) */}
          <g filter="url(#terrainExtrude)" opacity="0.58">
            <path
              d="M 488 64 L 568 58 L 615 88 L 592 142 L 538 158 L 496 125 Z"
              fill="url(#softEmeraldRelief)"
            />
          </g>

          {/* South America (Warm Ochre & Sage Relief) */}
          <g filter="url(#terrainExtrude)" opacity="0.72">
            <path
              d="M 402 388 L 448 378 L 492 398 L 542 434 L 568 468 L 546 528 L 498 575 L 468 625 L 445 668 L 424 654 L 418 595 L 404 515 L 388 455 Z"
              fill="url(#ochreRelief)"
            />
            <path
              d="M 432 422 L 488 424 L 525 466 L 488 532 L 442 518 L 420 462 Z"
              fill="#EAD282"
              opacity="0.38"
            />
          </g>

          {/* Europe (Amber / Ochre 3D Relief) */}
          <g filter="url(#terrainExtrude)">
            <path
              d="M 652 246 L 664 218 L 690 202 L 705 168 L 742 114 L 796 102 L 828 124 L 838 168 L 822 208 L 796 238 L 758 246 L 732 232 L 712 248 L 675 256 Z"
              fill="url(#ochreRelief)"
            />
            <path
              d="M 696 188 L 756 142 L 802 158 L 788 206 L 718 220 Z"
              fill="#F1D98A"
              opacity="0.4"
            />
            {/* UK / Ireland */}
            <path d="M 662 178 L 680 166 L 686 196 L 666 202 Z" fill="url(#ochreRelief)" />
          </g>

          {/* Africa (Coastal Teal / Aqua 3D Relief) */}
          <g filter="url(#terrainExtrude)">
            <path
              d="M 662 268 L 718 260 L 774 274 L 814 282 L 842 325 L 878 368 L 854 415 L 836 472 L 805 538 L 764 582 L 735 552 L 724 492 L 712 432 L 685 404 L 642 396 L 622 356 L 635 304 Z"
              fill="url(#tealRelief)"
            />
            <path
              d="M 684 302 L 762 296 L 814 342 L 796 422 L 742 448 L 676 376 Z"
              fill="#7CE3D6"
              opacity="0.32"
            />
            {/* Madagascar */}
            <path d="M 852 488 L 868 476 L 866 528 L 848 532 Z" fill="url(#tealRelief)" />
          </g>

          {/* Asia Main Landmass (Rich Forest Emerald 3D Relief) */}
          <g filter="url(#terrainExtrude)">
            <path
              d="M 822 154 L 892 106 L 1018 86 L 1165 98 L 1278 134 L 1255 186 L 1205 215 L 1168 258 L 1148 312 L 1102 356 L 1068 408 L 1042 384 L 1018 338 L 964 275 L 912 268 L 856 266 L 818 228 Z"
              fill="url(#emeraldRelief)"
            />
            <path
              d="M 885 162 L 1020 128 L 1152 154 L 1172 224 L 1075 268 L 952 248 L 872 208 Z"
              fill="#8BC378"
              opacity="0.36"
            />
            {/* Japan */}
            <path
              d="M 1192 224 L 1216 206 L 1222 246 L 1198 272 L 1182 262 Z"
              fill="url(#emeraldRelief)"
            />
          </g>

          {/* Middle East & Arabian Basin (Warm Coral Transition) */}
          <g filter="url(#terrainExtrude)">
            <path
              d="M 818 268 L 868 262 L 908 298 L 896 342 L 854 366 L 826 328 Z"
              fill="url(#coralRelief)"
              opacity="0.88"
            />
          </g>

          {/* INDIA & SOUTH ASIA FOCAL CORRIDOR (Vibrant Coral-Crimson 3D Relief) */}
          <g filter="url(#terrainExtrude)">
            <path
              d="M 918 268 L 964 252 L 1010 278 L 1038 298 L 1014 334 L 986 368 L 972 394 L 952 356 L 938 322 L 914 298 Z"
              fill="url(#coralRelief)"
            />
            {/* Western Ghats & Deccan Plateau Contour Highlight */}
            <path
              d="M 942 284 L 982 282 L 1002 316 L 972 364 L 950 326 Z"
              fill="#F99A86"
              opacity="0.45"
            />
            <path
              d="M 952 316 L 972 314 L 978 342 L 960 348 Z"
              fill="#FECACA"
              opacity="0.42"
            />
            {/* Sri Lanka */}
            <ellipse cx="984" cy="402" rx="6" ry="9" fill="url(#coralRelief)" />
          </g>

          {/* Maritime SE Asia & Indonesia */}
          <g filter="url(#terrainExtrude)" opacity="0.85">
            <path d="M 1038 416 L 1086 432 L 1078 448 L 1032 430 Z" fill="url(#tealRelief)" />
            <path d="M 1104 418 L 1138 408 L 1144 434 L 1108 438 Z" fill="url(#emeraldRelief)" />
            <path d="M 1166 432 L 1220 442 L 1216 462 L 1162 452 Z" fill="url(#tealRelief)" />
          </g>

          {/* Australia (Emerald & Coastal Teal 3D Relief) */}
          <g filter="url(#terrainExtrude)">
            <path
              d="M 1108 518 L 1158 482 L 1214 486 L 1252 528 L 1244 578 L 1198 602 L 1136 588 L 1102 562 Z"
              fill="url(#emeraldRelief)"
            />
            <path
              d="M 1138 514 L 1205 510 L 1225 552 L 1175 574 L 1130 554 Z"
              fill="#84B873"
              opacity="0.42"
            />
            {/* New Zealand */}
            <path d="M 1298 592 L 1316 576 L 1312 616 L 1292 624 Z" fill="url(#tealRelief)" />
          </g>
        </g>

        {/* Animated Global Relief Airlift & Maritime Supply Corridors into India */}
        <g>
          {GLOBAL_SUPPLY_HUBS.map((hub, idx) => {
            const pStart = projectWorld(hub.lat, hub.lng);
            const midX = (pStart.x + indiaAnchor.x) / 2;
            const arcLift = Math.max(42, Math.abs(pStart.x - indiaAnchor.x) * 0.22);
            const midY = Math.min(pStart.y, indiaAnchor.y) - arcLift;
            const pathD = `M ${pStart.x} ${pStart.y} Q ${midX} ${midY} ${indiaAnchor.x} ${indiaAnchor.y}`;
            const durSec = `${4.5 + idx * 0.7}s`;

            return (
              <g key={hub.id}>
                {/* Subtle baseline arc */}
                <path
                  d={pathD}
                  fill="none"
                  stroke={hub.color}
                  strokeWidth="1.5"
                  strokeOpacity="0.22"
                />
                {/* Animated dashed flow */}
                <path
                  d={pathD}
                  fill="none"
                  stroke={hub.color}
                  strokeWidth="2"
                  strokeDasharray="6 12"
                  strokeOpacity="0.72"
                  className="animate-corridor-flow"
                />
                {/* Traveling telemetry orb along global route */}
                <circle r="3.4" fill="#FF5A1F" stroke="#FFFFFF" strokeWidth="1.2">
                  <animateMotion dur={durSec} repeatCount="indefinite" path={pathD} />
                </circle>
                {/* Global Partner Hub Node */}
                <circle cx={pStart.x} cy={pStart.y} r="4.2" fill={hub.color} stroke="#FFFFFF" strokeWidth="1.6" />
                <text
                  x={pStart.x}
                  y={pStart.y - 9}
                  textAnchor="middle"
                  className="fill-slate-600 dark:fill-slate-300 text-[8.5px] font-mono font-semibold tracking-wider"
                >
                  {hub.label}
                </text>
              </g>
            );
          })}
        </g>

        {/* Live Animated Global Disasters Happening Across the World Map */}
        <g pointerEvents="none">
          {/* 1. Arabian Sea / Mumbai–Konkan Monsoon Cyclone & Rain Squalls */}
          {(() => {
            const cyclonePt = projectWorld(17.5, 70.2);
            const isSurgeActive = hazards.length > 1;
            return (
              <g transform={`translate(${cyclonePt.x}, ${cyclonePt.y})`}>
                <circle r={isSurgeActive ? 54 : 44} fill="url(#cycloneEyeGrad)" />
                {/* Spinning 4-arm cyclone vortex */}
                <g className="animate-cyclone-spin">
                  <path
                    d="M 0 -4 C 14 -16, 28 -12, 34 2 C 24 -4, 12 -4, 0 0"
                    fill="none"
                    stroke="#DC2626"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeOpacity="0.78"
                  />
                  <path
                    d="M 4 0 C 16 14, 12 28, -2 34 C 4 24, 4 12, 0 0"
                    fill="none"
                    stroke="#FF5A1F"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeOpacity="0.75"
                  />
                  <path
                    d="M 0 4 C -14 16, -28 12, -34 -2 C -24 4, -12 4, 0 0"
                    fill="none"
                    stroke="#DC2626"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeOpacity="0.78"
                  />
                  <path
                    d="M -4 0 C -16 -14, -12 -28, 2 -34 C -4 -24, -4 -12, 0 0"
                    fill="none"
                    stroke="#0EA5E9"
                    strokeWidth="1.9"
                    strokeLinecap="round"
                    strokeOpacity="0.75"
                  />
                  <circle r="5" fill="#DC2626" fillOpacity="0.85" stroke="#FFFFFF" strokeWidth="1.4" />
                </g>
                {/* Animated Monsoon Rain Streaks sweeping into Konkan / Mumbai */}
                {[
                  { x: 14, y: -18, d: '0s' },
                  { x: 24, y: -8, d: '0.35s' },
                  { x: 18, y: 6, d: '0.7s' },
                  { x: 30, y: -2, d: '0.95s' },
                ].map((drop, i) => (
                  <line
                    key={i}
                    x1={drop.x}
                    y1={drop.y}
                    x2={drop.x - 6}
                    y2={drop.y + 10}
                    stroke="#0284C7"
                    strokeWidth="1.7"
                    strokeLinecap="round"
                    className="animate-rain-fall"
                    style={{ animationDelay: drop.d }}
                  />
                ))}
                <text
                  x="-6"
                  y="45"
                  textAnchor="middle"
                  className="fill-red-700 dark:fill-red-300 text-[8px] font-mono font-bold tracking-wider"
                >
                  CYCLONE SURGE
                </text>
              </g>
            );
          })()}

          {/* 2. Pacific Ring Seismic Tremor Shockwaves (Japan / East Asia) */}
          {(() => {
            const quakePt = projectWorld(34.8, 138.2);
            return (
              <g transform={`translate(${quakePt.x}, ${quakePt.y})`}>
                <circle
                  r="18"
                  fill="none"
                  stroke="#DC2626"
                  strokeWidth="1.8"
                  className="animate-seismic-shock"
                />
                <circle
                  r="18"
                  fill="none"
                  stroke="#FF5A1F"
                  strokeWidth="1.4"
                  className="animate-seismic-shock"
                  style={{ animationDelay: '0.8s' }}
                />
                <circle
                  r="18"
                  fill="none"
                  stroke="#F59E0B"
                  strokeWidth="1.1"
                  className="animate-seismic-shock"
                  style={{ animationDelay: '1.6s' }}
                />
                <g className="animate-quake-jitter">
                  <path
                    d="M -9 0 L -4 -5 L 0 5 L 4 -4 L 9 0"
                    fill="none"
                    stroke="#DC2626"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </g>
                <text
                  y="24"
                  textAnchor="middle"
                  className="fill-red-700 dark:fill-red-300 text-[8px] font-mono font-bold tracking-wider"
                >
                  SEISMIC 6.4M
                </text>
              </g>
            );
          })()}

          {/* 3. Western Ridge Wildfire Thermal Plume (North America) */}
          {(() => {
            const firePt = projectWorld(37.6, -120.4);
            return (
              <g transform={`translate(${firePt.x}, ${firePt.y})`}>
                <circle r="24" fill="url(#firePlumeGrad)" />
                <circle r="11" fill="#FF5A1F" fillOpacity="0.32" className="animate-world-ripple" />
                {[
                  { x: -5, d: '0s', c: '#FF5A1F' },
                  { x: 2, d: '0.55s', c: '#F59E0B' },
                  { x: 6, d: '1.1s', c: '#DC2626' },
                  { x: -1, d: '1.5s', c: '#FB923C' },
                ].map((ember, i) => (
                  <circle
                    key={i}
                    cx={ember.x}
                    cy={0}
                    r="2.6"
                    fill={ember.c}
                    className="animate-ember-rise"
                    style={{ animationDelay: ember.d }}
                  />
                ))}
                <circle r="4.5" fill="#DC2626" stroke="#FEF3C7" strokeWidth="1.4" />
                <text
                  y="19"
                  textAnchor="middle"
                  className="fill-amber-700 dark:fill-amber-300 text-[8px] font-mono font-bold tracking-wider"
                >
                  WILDFIRE PLUME
                </text>
              </g>
            );
          })()}

          {/* 4. Bay of Bengal Coastal Storm Squall */}
          {(() => {
            const bengalPt = projectWorld(14.6, 87.2);
            return (
              <g transform={`translate(${bengalPt.x}, ${bengalPt.y})`}>
                <circle
                  r="16"
                  fill="none"
                  stroke="#0EA5E9"
                  strokeWidth="1.4"
                  className="animate-world-ripple"
                />
                <g className="animate-cyclone-spin" style={{ animationDuration: '9.5s' }}>
                  <path
                    d="M 0 -3 C 8 -10, 18 -6, 20 3"
                    fill="none"
                    stroke="#0284C7"
                    strokeWidth="1.7"
                    strokeLinecap="round"
                  />
                  <path
                    d="M 0 3 C -8 10, -18 6, -20 -3"
                    fill="none"
                    stroke="#0284C7"
                    strokeWidth="1.7"
                    strokeLinecap="round"
                  />
                </g>
                <text
                  y="24"
                  textAnchor="middle"
                  className="fill-sky-700 dark:fill-sky-300 text-[7.5px] font-mono font-bold tracking-wider"
                >
                  BAY SQUALL
                </text>
              </g>
            );
          })()}
        </g>

        {/* India Primary Focal Radar Halo */}
        <g transform={`translate(${indiaAnchor.x}, ${indiaAnchor.y})`} pointerEvents="none">
          <circle r="44" fill="#DC2626" fillOpacity="0.08" className="animate-world-ripple" />
          <circle
            r="32"
            fill="none"
            stroke="#FF5A1F"
            strokeOpacity="0.38"
            strokeWidth="1.4"
            className="animate-world-ripple"
          />
          <rect
            x="-76"
            y="-48"
            width="152"
            height="20"
            rx="10"
            className="fill-white/92 dark:fill-slate-900/92 stroke-slate-200 dark:stroke-slate-700"
          />
          <text
            x="0"
            y="-34.5"
            textAnchor="middle"
            className="fill-slate-900 dark:fill-white text-[9.5px] font-mono font-bold tracking-wide"
          >
            INDIA · MUMBAI-RAIGAD
          </text>
        </g>

        {/* Active Regional India Supply Corridors */}
        {incidents.map((inc, idx) => {
          const origin = inc.allocation?.allocations[0]?.location ?? depots[0]?.location;
          if (!origin) return null;
          const p1 = projectRegionalPin(origin.lat, origin.lng, idx, 16);
          const p2 = projectRegionalPin(inc.shelterLocation.lat, inc.shelterLocation.lng, idx + 2, 26);
          const isSelected = inc.id === selectedIncidentId;
          const isRerouted = Boolean(inc.routeDecision?.reroutedDueToHazard);

          return (
            <path
              key={inc.id}
              d={`M ${p1.x} ${p1.y} Q ${(p1.x + p2.x) / 2 + 16} ${(p1.y + p2.y) / 2 - 18} ${p2.x} ${p2.y}`}
              fill="none"
              stroke={isRerouted ? '#FF5A1F' : '#10B981'}
              strokeWidth={isSelected ? 3 : 2}
              strokeDasharray={isRerouted ? '6 4' : undefined}
              opacity={isSelected ? 0.95 : 0.65}
            />
          );
        })}

        {/* Interactive Hazard / Damaged Hotspots in India */}
        {hazards.map((hz, idx) => {
          const pt = projectRegionalPin(hz.center.lat, hz.center.lng, idx, 18);
          const isFocused = hz.id === focusedHazardId;
          return (
            <g
              key={hz.id}
              transform={`translate(${pt.x}, ${pt.y})`}
              onClick={() => onSelectHazard(hz.id)}
              className="cursor-pointer"
            >
              <circle
                r={isFocused ? 24 : 18}
                fill="#DC2626"
                fillOpacity="0.22"
                className="animate-world-ripple"
              />
              <circle
                r={isFocused ? 22 : 16}
                fill="#FFFFFF"
                fillOpacity="0.35"
                filter="url(#hotspotGlow)"
              />
              <circle
                r={isFocused ? 12 : 9.5}
                fill="#DC2626"
                stroke="#FFFFFF"
                strokeWidth="2.2"
              />
              <text
                y="3.5"
                textAnchor="middle"
                fill="#FFFFFF"
                className="text-[9.5px] font-bold font-mono"
              >
                !
              </text>
            </g>
          );
        })}

        {/* Interactive India Relief Shelter / SOS Pins */}
        {incidents.map((inc, idx) => {
          const pt = projectRegionalPin(inc.shelterLocation.lat, inc.shelterLocation.lng, idx + 1, 28);
          const isSelected = inc.id === selectedIncidentId;
          return (
            <g
              key={inc.id}
              transform={`translate(${pt.x}, ${pt.y})`}
              onClick={() => onSelectIncident(inc.id)}
              className="cursor-pointer"
            >
              <circle
                r={isSelected ? 15 : 11}
                fill="#FFFFFF"
                fillOpacity={isSelected ? 0.58 : 0.35}
              />
              <circle
                r={isSelected ? 9 : 7.5}
                fill={isSelected ? '#FF5A1F' : '#0F172A'}
                stroke="#FFFFFF"
                strokeWidth="2"
              />
              <text
                y="3"
                textAnchor="middle"
                fill="#FFFFFF"
                className="text-[8.5px] font-mono font-bold"
              >
                {idx + 1}
              </text>
            </g>
          );
        })}

        <rect width="1400" height="760" fill="url(#studioVignette)" pointerEvents="none" />
      </svg>
    </div>
  );
}

interface IsometricHubStageProps {
  depots: WarehouseDepot[];
  fleet: FleetTruck[];
  hazards: HazardEvent[];
  selectedIncident: ReliefIncident | undefined;
}

/**
 * Spatial isometric emergency logistics hub canvas matching the architectural
 * aesthetic of the Command Overview reference, reflecting live depot counts,
 * fleet units, and active flood hazard surges without WebGL dependencies.
 */
export function IsometricHubStage({
  depots,
  fleet,
  hazards,
  selectedIncident,
}: IsometricHubStageProps) {
  const hasHazard = hazards.length > 0;
  const activeReroute = Boolean(selectedIncident?.routeDecision?.reroutedDueToHazard);

  return (
    <div className="relative w-full h-full min-h-[340px] lg:min-h-[430px] overflow-hidden select-none bg-gradient-to-br from-[#EDF1F8] via-[#E4EBF5] to-[#D8E2F0] dark:from-[#0C1322] dark:via-[#10192D] dark:to-[#0A101C]">
      {/* Subtle architectural isometric grid lines */}
      <svg
        viewBox="0 0 1200 540"
        preserveAspectRatio="xMidYMid slice"
        className="w-full h-full block"
        aria-label="AegisGrid isometric regional relief logistics complex"
        role="img"
      >
        <defs>
          <pattern id="isoGrid" width="60" height="34.64" patternUnits="userSpaceOnUse">
            <path
              d="M 30 0 L 60 17.32 L 30 34.64 L 0 17.32 Z"
              fill="none"
              stroke="currentColor"
              strokeWidth="0.7"
              className="text-slate-400/20 dark:text-slate-600/25"
            />
          </pattern>
          <linearGradient id="roofLight" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.96" />
            <stop offset="100%" stopColor="#DDE5F2" stopOpacity="0.95" />
          </linearGradient>
          <linearGradient id="roofDark" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#1E293B" />
            <stop offset="100%" stopColor="#0F172A" />
          </linearGradient>
          <linearGradient id="conveyorBlue" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#4F7DF3" />
            <stop offset="100%" stopColor="#2563EB" />
          </linearGradient>
          <linearGradient id="orangeContainer" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#FF703B" />
            <stop offset="100%" stopColor="#E64A12" />
          </linearGradient>
        </defs>

        <rect width="1200" height="540" fill="url(#isoGrid)" />

        {/* Arterial Logistics Highway Corridor */}
        <path
          d="M -60 440 L 1260 -20"
          stroke="currentColor"
          strokeWidth="52"
          className="text-slate-300/65 dark:text-slate-800/80"
          fill="none"
        />
        <path
          d="M -60 440 L 1260 -20"
          stroke="currentColor"
          strokeWidth="2"
          strokeDasharray="16 14"
          className="text-white/80 dark:text-slate-500/60"
          fill="none"
        />

        {/* Secondary Cross Corridor */}
        <path
          d="M 180 -40 L 960 540"
          stroke="currentColor"
          strokeWidth="36"
          className="text-slate-300/55 dark:text-slate-800/65"
          fill="none"
        />

        {/* Hazard Surge Overlay Zone if active */}
        {hasHazard && (
          <g opacity="0.92">
            <ellipse
              cx="655"
              cy="255"
              rx="155"
              ry="76"
              transform="rotate(-18 655 255)"
              fill="#EF4444"
              fillOpacity="0.18"
              stroke="#DC2626"
              strokeWidth="2.5"
              strokeDasharray="6 6"
            />
            <rect
              x="545"
              y="240"
              width="220"
              height="26"
              rx="7"
              fill="#DC2626"
            />
            <text
              x="655"
              y="257"
              textAnchor="middle"
              className="fill-white text-[10px] font-mono font-bold"
            >
              DAMAGED · {hazards[0].areaName.slice(0, 22).toUpperCase()}
            </text>
          </g>
        )}

        {/* Main Regional Warehouse Building (Top-Center) */}
        <g transform="translate(330, 52)">
          {/* Warehouse shadow */}
          <polygon points="10,96 220,20 385,102 175,178" fill="#0F172A" fillOpacity="0.08" />
          {/* Left wall */}
          <polygon
            points="0,78 165,160 165,212 0,130"
            className="fill-[#CBD5E1] dark:fill-slate-800"
          />
          {/* Right wall */}
          <polygon
            points="165,160 375,84 375,136 165,212"
            className="fill-[#B8C5D6] dark:fill-slate-900"
          />
          {/* Roof */}
          <polygon
            points="0,78 210,2 375,84 165,160"
            className="fill-[#F8FAFC] dark:fill-slate-700"
            stroke="#CBD5E1"
            strokeOpacity="0.5"
          />
          {/* Roof skylights */}
          {[0, 1, 2].map((i) => (
            <polygon
              key={i}
              points={`${65 + i * 52},${66 - i * 18} ${105 + i * 52},${51 - i * 18} ${145 + i * 52},${71 - i * 18} ${105 + i * 52},${86 - i * 18}`}
              fill="#93C5FD"
              fillOpacity="0.45"
            />
          ))}
          {/* Loading Bay Doors */}
          {[0, 1, 2, 3].map((bay) => (
            <polygon
              key={bay}
              points={`${185 + bay * 42},${162 - bay * 15} ${212 + bay * 42},${152 - bay * 15} ${212 + bay * 42},${192 - bay * 15} ${185 + bay * 42},${202 - bay * 15}`}
              className="fill-slate-600 dark:fill-slate-950"
            />
          ))}
        </g>

        {/* Relief Tank Silos (Right Cluster) */}
        {[0, 1, 2].map((idx) => {
          const cx = 865 + idx * 66;
          const cy = 96 + idx * 24;
          return (
            <g key={idx}>
              <ellipse cx={cx} cy={cy + 48} rx="24" ry="12" fill="#0F172A" fillOpacity="0.09" />
              <path
                d={`M ${cx - 22} ${cy} L ${cx - 22} ${cy + 44} A 22 11 0 0 0 ${cx + 22} ${cy + 44} L ${cx + 22} ${cy} Z`}
                className="fill-[#DCE4F0] dark:fill-slate-800"
              />
              <ellipse
                cx={cx}
                cy={cy}
                rx="22"
                ry="11"
                className="fill-[#F8FAFC] dark:fill-slate-700"
              />
            </g>
          );
        })}

        {/* Automated Sorting Conveyor Belt (Left-to-Center) */}
        <g>
          {/* Conveyor Bed */}
          <polygon
            points="105,215 510,415 538,401 133,201"
            fill="url(#conveyorBlue)"
            opacity="0.92"
          />
          <polygon
            points="105,215 510,415 510,425 105,225"
            fill="#1D4ED8"
          />
          {/* Relief Cargo Crates moving along belt */}
          {[
            { x: 185, y: 245, orange: false },
            { x: 280, y: 292, orange: true },
            { x: 375, y: 339, orange: false },
            { x: 465, y: 383, orange: true },
          ].map((crate, i) => (
            <g key={i} transform={`translate(${crate.x}, ${crate.y})`}>
              <polygon
                points="0,0 24,-12 46,-1 22,11"
                fill={crate.orange ? '#FF7D4D' : '#F3D299'}
              />
              <polygon
                points="0,0 22,11 22,29 0,18"
                fill={crate.orange ? '#FF5A1F' : '#DFB26B'}
              />
              <polygon
                points="22,11 46,-1 46,17 22,29"
                fill={crate.orange ? '#D9430D' : '#C6954B'}
              />
            </g>
          ))}
          {/* Active Tracking Pin on Conveyor */}
          <circle cx="485" cy="393" r="10" fill="#FF5A1F" fillOpacity="0.22" />
          <circle cx="485" cy="393" r="5" fill="#FF5A1F" stroke="#FFFFFF" strokeWidth="2" />
          {/* Connector line up toward Active Shipments card */}
          <path
            d="M 485 388 L 485 280 L 540 240"
            fill="none"
            stroke="#94A3B8"
            strokeWidth="1.25"
            strokeDasharray="4 4"
          />
        </g>

        {/* Stacked ISO Relief Containers (Center-Right Yard) */}
        {[0, 1, 2, 3].map((stack) => {
          const x = 670 + stack * 46;
          const y = 132 + stack * 18;
          return (
            <g key={stack} transform={`translate(${x}, ${y})`}>
              <polygon points="0,8 34,-8 58,4 24,20" fill="#E2E8F0" />
              <polygon
                points="0,8 24,20 24,42 0,30"
                fill={stack % 2 === 0 ? 'url(#orangeContainer)' : '#94A3B8'}
              />
              <polygon
                points="24,20 58,4 58,26 24,42"
                fill={stack % 2 === 0 ? '#C93D0B' : '#64748B'}
              />
            </g>
          );
        })}

        {/* Active Dispatched Fleet Units on Highway */}
        {fleet.slice(0, 3).map((truck, idx) => {
          const positions = [
            { x: 350, y: 318 },
            { x: 760, y: 175 },
            { x: 930, y: 342 },
          ];
          const pos = positions[idx] ?? positions[0];
          const isRerouting = truck.status === 'REROUTING' || (idx === 0 && activeReroute);
          return (
            <g key={truck.id} transform={`translate(${pos.x}, ${pos.y})`}>
              <polygon points="4,22 36,6 54,15 22,31" fill="#0F172A" fillOpacity="0.16" />
              {/* Trailer */}
              <polygon
                points="0,12 28,-2 44,6 16,20"
                fill={isRerouting ? '#FF703B' : '#3B82F6'}
              />
              <polygon
                points="0,12 16,20 16,32 0,24"
                fill={isRerouting ? '#FF5A1F' : '#2563EB'}
              />
              <polygon
                points="16,20 44,6 44,18 16,32"
                fill={isRerouting ? '#C2410C' : '#1D4ED8'}
              />
              {/* Cab */}
              <polygon points="-10,17 0,12 10,17 0,22" fill="#F8FAFC" />
              <polygon points="-10,17 0,22 0,30 -10,25" fill="#CBD5E1" />
            </g>
          );
        })}

        {/* Depot Labels */}
        {depots.slice(0, 2).map((depot, i) => (
          <g key={depot.id} transform={`translate(${i === 0 ? 415 : 770}, ${i === 0 ? 48 : 88})`}>
            <rect
              x="0"
              y="0"
              width="124"
              height="22"
              rx="6"
              className="fill-white/90 dark:fill-slate-900/90 stroke-slate-300 dark:stroke-slate-700"
            />
            <text
              x="62"
              y="14.5"
              textAnchor="middle"
              className="fill-slate-700 dark:fill-slate-200 text-[10px] font-mono font-semibold"
            >
              {depot.name.split(' ').slice(0, 2).join(' ')}
            </text>
          </g>
        ))}
      </svg>
    </div>
  );
}

/**
 * Compact side-profile relief container & carrier illustration used in
 * Carrier Information and Recent Units cards.
 */
export function UnitThumbnailSvg({
  accentOrange = true,
  className = 'w-full h-24',
}: {
  accentOrange?: boolean;
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 260 110"
      className={className}
      aria-hidden="true"
    >
      {/* Rail / road base */}
      <line x1="8" y1="95" x2="252" y2="95" stroke="#94A3B8" strokeWidth="2" />
      {/* Chassis frame */}
      <rect x="20" y="79" width="220" height="7" rx="2" fill="#334155" />
      {/* Bogies / wheels */}
      {[42, 62, 198, 218].map((cx) => (
        <g key={cx}>
          <circle cx={cx} cy="90" r="6" fill="#1E293B" stroke="#64748B" strokeWidth="1.5" />
          <circle cx={cx} cy="90" r="2" fill="#94A3B8" />
        </g>
      ))}
      {/* Lower Container */}
      <rect
        x="34"
        y="46"
        width="192"
        height="33"
        rx="2"
        fill={accentOrange ? '#FF5A1F' : '#CBD5E1'}
      />
      {/* Upper Container */}
      <rect
        x="34"
        y="14"
        width="192"
        height="31"
        rx="2"
        fill="#E2E8F0"
      />
      {/* Corrugation ribs */}
      {Array.from({ length: 17 }).map((_, idx) => (
        <g key={idx}>
          <line
            x1={42 + idx * 11}
            y1="17"
            x2={42 + idx * 11}
            y2="42"
            stroke="#94A3B8"
            strokeOpacity="0.45"
            strokeWidth="2"
          />
          <line
            x1={42 + idx * 11}
            y1="49"
            x2={42 + idx * 11}
            y2="76"
            stroke={accentOrange ? '#B8360A' : '#94A3B8'}
            strokeOpacity="0.4"
            strokeWidth="2"
          />
        </g>
      ))}
    </svg>
  );
}

/**
 * Side-profile carrier chassis illustration for the Carrier Information card.
 */
export function CarrierChassisSvg() {
  return (
    <svg viewBox="0 0 300 54" className="w-full h-12" aria-hidden="true">
      <line x1="6" y1="45" x2="294" y2="45" stroke="#94A3B8" strokeWidth="1.5" />
      <rect x="24" y="26" width="252" height="7" rx="2" fill="#334155" />
      <rect x="14" y="28" width="12" height="4" rx="1" fill="#475569" />
      <rect x="274" y="28" width="12" height="4" rx="1" fill="#475569" />
      {[48, 70, 230, 252].map((cx) => (
        <g key={cx}>
          <circle cx={cx} cy="38" r="7" fill="#0F172A" stroke="#64748B" strokeWidth="1.8" />
          <circle cx={cx} cy="38" r="2.5" fill="#94A3B8" />
        </g>
      ))}
    </svg>
  );
}

interface ContainerInspector3DProps {
  incident: ReliefIncident | undefined;
  truck: FleetTruck | undefined;
  onPrevUnit: () => void;
  onNextUnit: () => void;
}

/**
 * Interactive 3D/Side container & cargo visual matching the center stage of
 * the Smart Logistics Hub screenshot, displaying real AegisGrid SOS metadata.
 */
export function ContainerInspector3D({
  incident,
  truck,
  onPrevUnit,
  onNextUnit,
}: ContainerInspector3DProps) {
  const [is3D, setIs3D] = useState(true);
  const [zoom, setZoom] = useState(1);

  const unitCode = incident?.code ?? 'SOS-401';
  const callsign = truck?.callsign ?? 'AEGIS-01';
  const cargoLabel = incident
    ? `${incident.quantity.toLocaleString()} ${incident.category.replace('_', ' ')}`
    : '320 medical kits';
  const isRerouted = incident?.status === 'REROUTED_SAFE';
  const isSplit = Boolean(incident?.allocation?.isSplitOrder);

  return (
    <section
      aria-label="Relief Container Visual Inspector"
      className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 shadow-[0_8px_30px_rgb(15,23,42,0.05)] flex flex-col justify-between gap-4"
    >
      {/* Top Bar */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="w-8 h-8 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-700 dark:text-slate-200">
            <Box className="w-4 h-4" aria-hidden="true" />
          </span>
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white font-display">
              Container Visual
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {callsign} · {cargoLabel}
              {isSplit ? ' · Split Load' : ''}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setIs3D((prev) => !prev)}
          aria-pressed={is3D}
          className={`px-3 py-1.5 rounded-xl text-xs font-medium border inline-flex items-center gap-1.5 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FF5A1F] ${
            is3D
              ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 border-slate-900 dark:border-white'
              : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
          }`}
        >
          <Box className="w-3.5 h-3.5" aria-hidden="true" />
          {is3D ? '3D View' : 'Side View'}
        </button>
      </div>

      {/* Main Container Canvas */}
      <div className="relative h-[250px] sm:h-[280px] flex items-center justify-center overflow-hidden rounded-xl bg-gradient-to-b from-slate-50/70 to-slate-100/70 dark:from-slate-950/60 dark:to-slate-900/60 border border-slate-100 dark:border-slate-800/70">
        <div
          className="transition-transform duration-300 ease-out w-full max-w-[540px] px-4"
          style={{
            transform: `scale(${zoom}) ${is3D ? 'perspective(900px) rotateY(-8deg) rotateX(2deg)' : ''}`,
          }}
        >
          <svg
            viewBox="0 0 600 265"
            className="w-full h-auto drop-shadow-xl"
            role="img"
            aria-label={`AegisGrid relief carrier ${callsign} carrying ${cargoLabel}`}
          >
            <defs>
              <linearGradient id="silverFace" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#F1F5F9" />
                <stop offset="100%" stopColor="#CBD5E1" />
              </linearGradient>
              <linearGradient id="orangeFace" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#FF6B35" />
                <stop offset="100%" stopColor="#EA4B12" />
              </linearGradient>
            </defs>

            {/* Track & ground shadow */}
            <ellipse cx="300" cy="242" rx="250" ry="11" fill="#0F172A" fillOpacity="0.14" />
            <line x1="20" y1="242" x2="580" y2="242" stroke="#64748B" strokeWidth="3" />

            {/* Side 3D depth face when 3D mode active */}
            {is3D && (
              <g>
                <polygon points="88,28 118,16 118,108 88,116" fill="#94A3B8" />
                <polygon points="88,116 118,108 118,200 88,206" fill="#B8360A" />
              </g>
            )}

            {/* Upper Silver ISO Container */}
            <rect x="118" y="16" width="388" height="94" rx="3" fill="url(#silverFace)" />
            {/* Corrugation stripes */}
            {Array.from({ length: 26 }).map((_, idx) => (
              <rect
                key={idx}
                x={128 + idx * 14.5}
                y="22"
                width="6"
                height="82"
                rx="1"
                fill="#94A3B8"
                fillOpacity="0.28"
              />
            ))}
            <rect x="118" y="16" width="388" height="7" fill="#FFFFFF" fillOpacity="0.5" />

            {/* Lower Burnt-Orange AegisGrid Container */}
            <rect x="118" y="112" width="388" height="92" rx="3" fill="url(#orangeFace)" />
            {Array.from({ length: 26 }).map((_, idx) => (
              <rect
                key={idx}
                x={128 + idx * 14.5}
                y="118"
                width="6"
                height="80"
                rx="1"
                fill="#9A2B06"
                fillOpacity="0.22"
              />
            ))}

            {/* AegisGrid Brand Emblem on Container */}
            <g transform="translate(142, 130)">
              <rect x="0" y="0" width="22" height="22" rx="6" fill="#FFFFFF" />
              <path
                d="M11 4 L17 16 H13.5 L11 11 L8.5 16 H5 Z"
                fill="#FF5A1F"
              />
              <text
                x="30"
                y="16"
                fill="#FFFFFF"
                className="text-[15px] font-bold font-display"
              >
                AegisGrid
              </text>
            </g>

            {/* Right Spec Markings (#SOS Code & Dimensions) */}
            <text
              x="488"
              y="148"
              textAnchor="end"
              fill="#FFFFFF"
              fillOpacity="0.95"
              className="text-[22px] font-bold font-mono"
            >
              #{unitCode}
            </text>
            <text
              x="488"
              y="170"
              textAnchor="end"
              fill="#FFFFFF"
              fillOpacity="0.88"
              className="text-[13px] font-semibold font-mono"
            >
              {callsign} · {isRerouted ? 'REROUTED' : 'ACTIVE'}
            </text>
            <text
              x="142"
              y="194"
              fill="#FFFFFF"
              fillOpacity="0.85"
              className="text-[10px] font-mono"
            >
              L 12.19m · W 2.44m · H 2.89m · {cargoLabel.toUpperCase()}
            </text>

            {/* Heavy Carrier Frame & Bogies */}
            <rect x="64" y="204" width="472" height="14" rx="3" fill="#1E293B" />
            <rect x="44" y="208" width="22" height="7" rx="2" fill="#334155" />
            <rect x="534" y="208" width="22" height="7" rx="2" fill="#334155" />

            {[128, 168, 432, 472].map((cx) => (
              <g key={cx}>
                <circle cx={cx} cy="228" r="13" fill="#0F172A" stroke="#475569" strokeWidth="3" />
                <circle cx={cx} cy="228" r="5" fill="#94A3B8" />
              </g>
            ))}
          </svg>
        </div>
      </div>

      {/* Bottom Controls Row (- / + | Reset View | < / >) */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <div className="inline-flex items-center rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 overflow-hidden">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.8, Number((z - 0.1).toFixed(2))))}
              aria-label="Zoom out container"
              className="p-2 text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-700 transition-colors"
            >
              <Minus className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(1.25, Number((z + 0.1).toFixed(2))))}
              aria-label="Zoom in container"
              className="p-2 text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-700 transition-colors border-l border-slate-200 dark:border-slate-700"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              setZoom(1);
              setIs3D(true);
            }}
            className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            Reset View
          </button>
        </div>

        <div className="inline-flex items-center rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 overflow-hidden">
          <button
            type="button"
            onClick={onPrevUnit}
            aria-label="Previous active unit"
            className="p-2 text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-700 transition-colors"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onNextUnit}
            aria-label="Next active unit"
            className="p-2 text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-700 transition-colors border-l border-slate-200 dark:border-slate-700"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </section>
  );
}
