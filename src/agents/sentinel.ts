import {
  HazardEventSchema,
  type Coordinates,
  type HazardEvent,
  type HazardSeverity,
  type ReliefIncident,
} from '../schemas/swarm.ts';
import { fetchLiveWeatherZone, type WeatherLookupResult } from '../services/weather.ts';

export interface SentinelThresholds {
  precipMmCritical: number;
  windGustKmhCritical: number;
}

export const DEFAULT_SENTINEL_THRESHOLDS: SentinelThresholds = {
  precipMmCritical: 25,
  windGustKmhCritical: 65,
};

/**
 * Generates a bounding diamond/hexagon polygon centered on `center` with radius in degrees.
 */
export function buildHazardPolygon(center: Coordinates, radiusLat = 0.026, radiusLng = 0.034): Coordinates[] {
  return [
    { lat: Number((center.lat + radiusLat).toFixed(5)), lng: Number(center.lng.toFixed(5)) },
    { lat: Number((center.lat + radiusLat * 0.5).toFixed(5)), lng: Number((center.lng + radiusLng).toFixed(5)) },
    { lat: Number((center.lat - radiusLat * 0.6).toFixed(5)), lng: Number((center.lng + radiusLng * 0.9).toFixed(5)) },
    { lat: Number((center.lat - radiusLat).toFixed(5)), lng: Number(center.lng.toFixed(5)) },
    { lat: Number((center.lat - radiusLat * 0.5).toFixed(5)), lng: Number((center.lng - radiusLng).toFixed(5)) },
    { lat: Number((center.lat + radiusLat * 0.6).toFixed(5)), lng: Number((center.lng - radiusLng * 0.9).toFixed(5)) },
  ];
}

function parseGeoJsonPolygon(rawPolygon?: string, fallbackCenter?: Coordinates): Coordinates[] {
  if (rawPolygon) {
    try {
      const parsed = JSON.parse(rawPolygon) as { coordinates?: number[][][] };
      const ring = parsed?.coordinates?.[0];
      if (Array.isArray(ring) && ring.length >= 3) {
        const coords = ring.slice(0, 18).map(([lng, lat]) => ({ lat, lng }));
        if (coords.length >= 3) return coords;
      }
    } catch {
      // Fallback to bounded polygon around zone center
    }
  }
  return buildHazardPolygon(fallbackCenter ?? { lat: 19.04, lng: 73.08 });
}

/**
 * Agent 1: Hazard & Telemetry Sentinel Agent.
 * Polls live Google Weather API (`currentConditions:lookup` and `publicAlerts:lookup`)
 * and emits a structured HazardEvent only when weather conditions cross critical boundaries.
 */
export async function assessZoneWeather(
  coords: Coordinates,
  areaLabel: string,
  deps: {
    fetchWeather?: (coords: Coordinates) => Promise<WeatherLookupResult>;
    thresholds?: SentinelThresholds;
  } = {}
): Promise<{ hazard: HazardEvent | null; telemetry: WeatherLookupResult }> {
  const fetchWeather = deps.fetchWeather ?? fetchLiveWeatherZone;
  const thresholds = deps.thresholds ?? DEFAULT_SENTINEL_THRESHOLDS;

  const telemetry = await fetchWeather(coords);
  const precipMm = telemetry.conditions.precipitation?.qpf?.quantity ?? 0;
  const windGustKmh =
    telemetry.conditions.wind?.gust?.value ?? telemetry.conditions.wind?.speed?.value ?? 0;
  const tempC = telemetry.conditions.temperature?.degrees ?? 10;
  const conditionText = telemetry.conditions.weatherCondition?.description?.text ?? 'Clear';

  const severeAlert = telemetry.alerts.find(
    (a) => a.severity === 'EXTREME' || a.severity === 'SEVERE' || a.eventType === 'FLASH_FLOOD'
  );

  const crossedThreshold =
    Boolean(severeAlert) ||
    precipMm >= thresholds.precipMmCritical ||
    windGustKmh >= thresholds.windGustKmhCritical;

  if (!crossedThreshold) {
    return { hazard: null, telemetry };
  }

  const eventType = severeAlert?.eventType?.includes('FLOOD') || precipMm >= thresholds.precipMmCritical
    ? 'FLASH_FLOOD'
    : 'HIGH_WIND';

  const severity: HazardSeverity =
    severeAlert?.severity === 'EXTREME' || precipMm >= 50 || windGustKmh >= 95
      ? 'EXTREME'
      : 'SEVERE';

  const hazard = HazardEventSchema.parse({
    id: `haz_live_${Date.now()}`,
    eventType,
    severity,
    title: severeAlert?.alertTitle?.text || `${eventType === 'FLASH_FLOOD' ? 'Flash Flood' : 'High Wind'} Threshold Breach`,
    areaName: severeAlert?.areaName || areaLabel,
    description:
      severeAlert?.description?.slice(0, 480) ||
      `Live weather telemetry exceeded operational safety thresholds (${precipMm} mm/hr precip, ${windGustKmh} km/h gusts).`,
    center: coords,
    polygon: parseGeoJsonPolygon(severeAlert?.polygon, coords),
    windGustKmh,
    precipMm,
    temperatureC: tempC,
    conditionText,
    sourceName: severeAlert?.dataSource?.name || 'Google Maps Weather API',
    sourceUri: severeAlert?.dataSource?.authorityUri || 'https://weather.googleapis.com/',
    thresholdTriggered: true,
    isSimulated: false,
    triggeredAt: new Date().toISOString(),
  });

  return { hazard, telemetry };
}

/**
 * Injects a targeted Flash Flood Surge directly onto an active incident's primary highway corridor
 * for live deterministic + agentic reroute demonstration.
 */
export function injectFloodSurgeOnCorridor(
  incident: ReliefIncident,
  customCenter?: Coordinates,
  severity: HazardSeverity = 'EXTREME'
): HazardEvent {
  const path = incident.routeDecision?.selectedRoute.decodedPath ?? [];
  const midpoint =
    customCenter ??
    (path.length >= 2
      ? path[Math.floor(path.length / 2)]
      : {
          lat: Number(((18.9894 + incident.shelterLocation.lat) / 2).toFixed(5)),
          lng: Number(((73.1175 + incident.shelterLocation.lng) / 2).toFixed(5)),
        });

  return HazardEventSchema.parse({
    id: `haz_surge_${Date.now()}`,
    eventType: 'FLASH_FLOOD',
    severity,
    title: 'Flash Flood Surge Warning',
    areaName: `${incident.shelterName} Arterial Corridor`,
    description:
      'Sudden embankment overtopping and monsoon flash-flood surge detected across primary highway bridge span. Immediate safe-corridor bypass mandated.',
    center: midpoint,
    polygon: buildHazardPolygon(midpoint, 0.028, 0.036),
    windGustKmh: 78,
    precipMm: 64,
    temperatureC: 26.2,
    conditionText: 'Heavy Monsoon & Flash Flood',
    sourceName: 'India Meteorological Department (Simulated Surge)',
    sourceUri: 'https://mausam.imd.gov.in/',
    thresholdTriggered: true,
    isSimulated: true,
    triggeredAt: new Date().toISOString(),
  });
}
