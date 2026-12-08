import { useEffect, useRef, useState } from 'react';
import {
  APIProvider,
  AdvancedMarker,
  InfoWindow,
  Map as GoogleMap,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import { AlertOctagon } from 'lucide-react';
import type {
  FleetTruck,
  HazardEvent,
  ReliefIncident,
  WarehouseDepot,
} from '../schemas/swarm.ts';
import { REGIONAL_CENTER } from '../data/seedGrid.ts';

interface SwarmMapProps {
  depots: WarehouseDepot[];
  fleet: FleetTruck[];
  incidents: ReliefIncident[];
  hazards: HazardEvent[];
  selectedIncidentId: string;
  onSelectIncident: (incidentId: string) => void;
  focusHazardId?: string | null;
  onSelectHazard?: (hazardId: string) => void;
  compact?: boolean;
  embedded?: boolean;
  fillParent?: boolean;
}

interface OverlayManagerProps {
  incidents: ReliefIncident[];
  hazards: HazardEvent[];
  selectedIncidentId: string;
  focusHazardId?: string | null;
}

interface MapOverlayHandle {
  setMap: (map: unknown) => void;
}

/**
 * Imperatively renders route Polylines, Flood/Damage Hazard Polygons, and
 * smoothly pans the camera to newly focused damaged zones.
 */
function RouteAndHazardOverlays({
  incidents,
  hazards,
  selectedIncidentId,
  focusHazardId,
}: OverlayManagerProps) {
  const map = useMap();
  const mapsLib = useMapsLibrary('maps');
  const polylinesRef = useRef<MapOverlayHandle[]>([]);
  const polygonsRef = useRef<MapOverlayHandle[]>([]);
  const lastFocusedRef = useRef<string | null>(null);
  const lastIncidentRef = useRef<string | null>(null);

  useEffect(() => {
    if (!map) return;
    if (focusHazardId && lastFocusedRef.current !== focusHazardId) {
      const targetHazard = hazards.find((h) => h.id === focusHazardId);
      if (targetHazard) {
        map.panTo(targetHazard.center);
        const currentZoom = map.getZoom() ?? 10;
        if (currentZoom < 11) {
          map.setZoom(11);
        }
        lastFocusedRef.current = focusHazardId;
      }
      return;
    }
    if (!focusHazardId && selectedIncidentId && lastIncidentRef.current !== selectedIncidentId) {
      const targetIncident = incidents.find((i) => i.id === selectedIncidentId);
      if (targetIncident) {
        map.panTo(targetIncident.shelterLocation);
        lastIncidentRef.current = selectedIncidentId;
      }
    }
  }, [map, hazards, incidents, focusHazardId, selectedIncidentId]);

  useEffect(() => {
    if (!map || !mapsLib) return;

    polylinesRef.current.forEach((p) => p.setMap(null));
    polylinesRef.current = [];
    polygonsRef.current.forEach((pg) => pg.setMap(null));
    polygonsRef.current = [];

    const selected = incidents.find((i) => i.id === selectedIncidentId) ?? incidents[0];

    // Draw rejected flooded route options in dashed crimson for selected incident
    if (selected?.routeDecision) {
      for (const rejected of selected.routeDecision.rejectedRoutes) {
        if (rejected.decodedPath.length < 2) continue;
        const line = new mapsLib.Polyline({
          path: rejected.decodedPath,
          strokeColor: '#DC2626',
          strokeOpacity: 0.65,
          strokeWeight: 3,
          icons: [
            {
              icon: { path: 'M 0,-1 0,1', strokeOpacity: 0.9, scale: 3 },
              offset: '0',
              repeat: '14px',
            },
          ],
          map,
        });
        polylinesRef.current.push(line);
      }

      // Draw active selected corridor in bright emerald / burnt orange
      const activePath = selected.routeDecision.selectedRoute.decodedPath;
      if (activePath.length >= 2) {
        const activeLine = new mapsLib.Polyline({
          path: activePath,
          strokeColor: selected.routeDecision.reroutedDueToHazard ? '#FF5A1F' : '#10B981',
          strokeOpacity: 0.95,
          strokeWeight: 5,
          zIndex: 20,
          map,
        });
        polylinesRef.current.push(activeLine);
      }
    }

    // Draw secondary incident routes subtly
    for (const inc of incidents) {
      if (inc.id === selected?.id) continue;
      const path = inc.routeDecision?.selectedRoute.decodedPath ?? [];
      if (path.length < 2) continue;
      const line = new mapsLib.Polyline({
        path,
        strokeColor: '#64748B',
        strokeOpacity: 0.45,
        strokeWeight: 3,
        zIndex: 5,
        map,
      });
      polylinesRef.current.push(line);
    }

    // Draw Damaged / Flood Hazard Polygons
    for (const hazard of hazards) {
      if (hazard.polygon.length < 3) continue;
      const isFocused = hazard.id === focusHazardId;
      const poly = new mapsLib.Polygon({
        paths: hazard.polygon,
        strokeColor: hazard.severity === 'EXTREME' ? '#DC2626' : '#EA580C',
        strokeOpacity: 0.95,
        strokeWeight: isFocused ? 3 : 2,
        fillColor: hazard.severity === 'EXTREME' ? '#EF4444' : '#F97316',
        fillOpacity: isFocused ? 0.36 : 0.28,
        zIndex: isFocused ? 18 : 15,
        map,
      });
      polygonsRef.current.push(poly);
    }

    return () => {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
      polygonsRef.current.forEach((pg) => pg.setMap(null));
      polygonsRef.current = [];
    };
  }, [map, mapsLib, incidents, hazards, selectedIncidentId, focusHazardId]);

  return null;
}

export function SwarmMap({
  depots,
  fleet,
  incidents,
  hazards,
  selectedIncidentId,
  onSelectIncident,
  focusHazardId = null,
  onSelectHazard,
  compact = false,
  embedded = false,
  fillParent = false,
}: SwarmMapProps) {
  const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined;
  const [activeInfo, setActiveInfo] = useState<{
    title: string;
    subtitle: string;
    detail?: string;
    sourceName?: string;
    sourceUri?: string;
    position: { lat: number; lng: number };
  } | null>(null);

  const heightClass = fillParent
    ? 'h-[460px] lg:h-full'
    : compact
      ? 'h-40 sm:h-44'
      : embedded
        ? 'h-[300px] lg:h-[345px]'
        : 'h-[430px] lg:h-[480px]';

  if (!apiKey) {
    return (
      <div
        className={`${heightClass} w-full bg-slate-100 dark:bg-slate-900 ${
          fillParent ? '' : 'border border-slate-200 dark:border-slate-800 rounded-2xl'
        } flex flex-col items-center justify-center p-6 text-center gap-2`}
      >
        <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
          Google Maps Platform API key not found in environment.
        </p>
        <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md">
          Configure VITE_GOOGLE_MAPS_API_KEY in AI Studio Secrets to render live interactive terrain, corridors, and damaged hazard zones.
        </p>
      </div>
    );
  }

  return (
    <div
      className={`relative ${heightClass} w-full ${
        fillParent ? '' : 'rounded-2xl border border-slate-200/80 dark:border-slate-800'
      } overflow-hidden bg-slate-100 dark:bg-slate-900`}
    >
      <APIProvider apiKey={apiKey} language="en" region="IN">
        <GoogleMap
          defaultCenter={REGIONAL_CENTER}
          defaultZoom={compact ? 9 : 10}
          mapId="DEMO_MAP_ID"
          mapTypeId={compact ? 'roadmap' : 'terrain'}
          gestureHandling="greedy"
          disableDefaultUI={compact}
          zoomControl={true}
          streetViewControl={false}
          mapTypeControl={false}
          internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
          style={{ width: '100%', height: '100%' }}
        >
          <RouteAndHazardOverlays
            incidents={incidents}
            hazards={hazards}
            selectedIncidentId={selectedIncidentId}
            focusHazardId={focusHazardId}
          />

          {/* Damaged / Flooded Location Markers */}
          {hazards.map((hazard) => {
            const isFocused = hazard.id === focusHazardId;
            return (
              <AdvancedMarker
                key={hazard.id}
                position={hazard.center}
                title={`${hazard.title} (${hazard.areaName})`}
                zIndex={35}
                onClick={() => {
                  onSelectHazard?.(hazard.id);
                  setActiveInfo({
                    title: `DAMAGED ZONE · ${hazard.title}`,
                    subtitle: `${hazard.areaName} · ${hazard.severity} (${hazard.center.lat.toFixed(4)}, ${hazard.center.lng.toFixed(4)})`,
                    detail: `${hazard.description} Precip ${hazard.precipMm} mm/h · Gusts ${hazard.windGustKmh} km/h.`,
                    sourceName: hazard.sourceName,
                    sourceUri: hazard.sourceUri,
                    position: hazard.center,
                  });
                }}
              >
                <div
                  className={`px-2 py-1 rounded-lg text-[10px] font-mono font-bold shadow-lg whitespace-nowrap border inline-flex items-center gap-1 transition-transform ${
                    isFocused ? 'scale-110 ring-2 ring-red-400' : ''
                  } bg-red-600 text-white border-red-300`}
                >
                  <AlertOctagon className="w-3 h-3 shrink-0" aria-hidden="true" />
                  DAMAGED · {hazard.areaName.split(' ').slice(0, 2).join(' ')}
                </div>
              </AdvancedMarker>
            );
          })}

          {/* Regional Supply Depots */}
          {depots.map((depot) => (
            <AdvancedMarker
              key={depot.id}
              position={depot.location}
              title={depot.name}
              onClick={() =>
                setActiveInfo({
                  title: depot.name,
                  subtitle: `Water: ${depot.stock.water_liters.toLocaleString()}L · Med Kits: ${depot.stock.medical_kits} · Gen: ${depot.stock.generators}`,
                  position: depot.location,
                })
              }
            >
              <div className="px-2 py-0.5 rounded-md bg-white/95 dark:bg-slate-900/95 border border-sky-500/70 text-[10px] font-mono font-semibold text-sky-700 dark:text-sky-300 shadow-sm whitespace-nowrap">
                {compact || embedded
                  ? depot.id.replace('depot_', '').split('_')[0].toUpperCase()
                  : `DEPOT · ${depot.id.replace('depot_', '').split('_')[0].toUpperCase()}`}
              </div>
            </AdvancedMarker>
          ))}

          {/* Active Emergency Shelters */}
          {incidents.map((inc) => {
            const isSelected = inc.id === selectedIncidentId;
            return (
              <AdvancedMarker
                key={inc.id}
                position={inc.shelterLocation}
                title={inc.shelterName}
                onClick={() => {
                  onSelectIncident(inc.id);
                  setActiveInfo({
                    title: `${inc.code} · ${inc.shelterName}`,
                    subtitle: `${inc.quantity} ${inc.category.replace('_', ' ')} · ETA ${inc.routeDecision?.etaMinutes ?? '--'} mins`,
                    position: inc.shelterLocation,
                  });
                }}
              >
                <div
                  className={`px-2 py-0.5 rounded-md text-[10px] font-mono font-semibold shadow-md whitespace-nowrap border ${
                    isSelected
                      ? 'bg-[#FF5A1F] text-white border-[#D9430D]'
                      : 'bg-white/95 dark:bg-slate-900/95 text-slate-800 dark:text-slate-100 border-slate-300 dark:border-slate-600'
                  }`}
                >
                  {inc.code}
                </div>
              </AdvancedMarker>
            );
          })}

          {/* Fleet Trucks */}
          {!compact &&
            fleet.map((truck) => (
              <AdvancedMarker
                key={truck.id}
                position={truck.currentLocation}
                title={`${truck.callsign} (${truck.driverName})`}
                onClick={() => {
                  if (truck.activeIncidentId) {
                    onSelectIncident(truck.activeIncidentId);
                  }
                  setActiveInfo({
                    title: `${truck.callsign} · ${truck.driverName}`,
                    subtitle: `Status: ${truck.status.replace('_', ' ')} · Cap ${truck.capacityKg.toLocaleString()} kg`,
                    position: truck.currentLocation,
                  });
                }}
              >
                <div
                  className={`px-2 py-0.5 rounded-md text-[10px] font-mono font-semibold shadow-md whitespace-nowrap border ${
                    truck.status === 'REROUTING'
                      ? 'bg-orange-50 dark:bg-orange-950/95 text-[#FF5A1F] dark:text-orange-300 border-[#FF5A1F]'
                      : 'bg-emerald-50 dark:bg-emerald-950/95 text-emerald-700 dark:text-emerald-300 border-emerald-500'
                  }`}
                >
                  {truck.callsign}
                </div>
              </AdvancedMarker>
            ))}

          {activeInfo && (
            <InfoWindow
              position={activeInfo.position}
              onCloseClick={() => setActiveInfo(null)}
            >
              <div className="p-1 text-slate-900 max-w-xs space-y-1">
                <p className="text-xs font-semibold">{activeInfo.title}</p>
                <p className="text-[11px] text-slate-700">{activeInfo.subtitle}</p>
                {activeInfo.detail && (
                  <p className="text-[11px] text-slate-600 leading-snug">{activeInfo.detail}</p>
                )}
                {activeInfo.sourceName && activeInfo.sourceUri && (
                  <a
                    href={activeInfo.sourceUri}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[10px] text-sky-700 underline inline-block"
                  >
                    Source: {activeInfo.sourceName}
                  </a>
                )}
              </div>
            </InfoWindow>
          )}
        </GoogleMap>
      </APIProvider>

      {/* Clean Map Legend Bar (bottom-left inside map container) */}
      {!compact && (
        <div className="absolute bottom-3 left-3 bg-white/92 dark:bg-slate-900/92 backdrop-blur-md border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-1.5 flex flex-wrap items-center gap-3 text-[11px] text-slate-700 dark:text-slate-300 shadow-sm pointer-events-none">
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 bg-red-600 rounded-xs inline-block" aria-hidden="true" />
            Damaged Zone ({hazards.length})
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-3 h-0.5 bg-emerald-500 inline-block" aria-hidden="true" />
            Dry Corridor
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-3 h-0.5 bg-[#FF5A1F] inline-block" aria-hidden="true" />
            Rerouted Bypass
          </span>
        </div>
      )}
    </div>
  );
}
