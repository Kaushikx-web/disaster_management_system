import type { Coordinates, RouteOption, RouteStep } from '../schemas/swarm.ts';
import { MapsQuotaExceededError } from './weather.ts';

const GMP_SOLUTION_ID = 'gmp_mcp_codeassist_v1_aistudio';

export interface ComputeRouteParams {
  origin: Coordinates;
  destination: Coordinates;
  intermediates?: Coordinates[];
  computeAlternativeRoutes?: boolean;
}

interface RawRoutesApiResponse {
  routes?: Array<{
    distanceMeters?: number;
    duration?: string;
    routeLabels?: string[];
    polyline?: { encodedPolyline?: string };
    legs?: Array<{
      steps?: Array<{
        distanceMeters?: number;
        staticDuration?: string;
        navigationInstruction?: { instructions?: string };
      }>;
    }>;
  }>;
  error?: {
    code?: number;
    status?: string;
    message?: string;
  };
}

/**
 * Decodes a Google Encoded Polyline string into an array of {lat, lng} points.
 */
export function decodeEncodedPolyline(encoded: string): Coordinates[] {
  const points: Coordinates[] = [];
  let index = 0;
  let lat = 0;
  let lng = 0;

  while (index < encoded.length) {
    let shift = 0;
    let result = 0;
    let byte: number;
    do {
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20 && index < encoded.length);
    const dLat = (result & 1) !== 0 ? ~(result >> 1) : result >> 1;
    lat += dLat;

    shift = 0;
    result = 0;
    do {
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20 && index < encoded.length);
    const dLng = (result & 1) !== 0 ? ~(result >> 1) : result >> 1;
    lng += dLng;

    points.push({ lat: lat / 1e5, lng: lng / 1e5 });
  }
  return points;
}

/**
 * Computes great-circle Haversine distance in kilometers between two coordinates.
 */
export function haversineDistanceKm(a: Coordinates, b: Coordinates): number {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h =
    sinLat * sinLat +
    Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * sinLng * sinLng;
  return 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

/**
 * Ray-casting point-in-polygon check.
 */
export function isPointInPolygon(point: Coordinates, polygon: Coordinates[]): boolean {
  if (polygon.length < 3) return false;
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i].lng;
    const yi = polygon[i].lat;
    const xj = polygon[j].lng;
    const yj = polygon[j].lat;
    const intersect =
      yi > point.lat !== yj > point.lat &&
      point.lng < ((xj - xi) * (point.lat - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function orientation(p: Coordinates, q: Coordinates, r: Coordinates): number {
  const val = (q.lng - p.lng) * (r.lat - q.lat) - (q.lat - p.lat) * (r.lng - q.lng);
  if (Math.abs(val) < 1e-12) return 0;
  return val > 0 ? 1 : 2;
}

function onSegment(p: Coordinates, q: Coordinates, r: Coordinates): boolean {
  return (
    q.lng <= Math.max(p.lng, r.lng) + 1e-9 &&
    q.lng >= Math.min(p.lng, r.lng) - 1e-9 &&
    q.lat <= Math.max(p.lat, r.lat) + 1e-9 &&
    q.lat >= Math.min(p.lat, r.lat) - 1e-9
  );
}

function segmentsIntersect(p1: Coordinates, q1: Coordinates, p2: Coordinates, q2: Coordinates): boolean {
  const o1 = orientation(p1, q1, p2);
  const o2 = orientation(p1, q1, q2);
  const o3 = orientation(p2, q2, p1);
  const o4 = orientation(p2, q2, q1);
  if (o1 !== o2 && o3 !== o4) return true;
  if (o1 === 0 && onSegment(p1, p2, q1)) return true;
  if (o2 === 0 && onSegment(p1, q2, q1)) return true;
  if (o3 === 0 && onSegment(p2, p1, q2)) return true;
  if (o4 === 0 && onSegment(p2, q1, q2)) return true;
  return false;
}

/**
 * Deterministic check verifying if any vertex or segment of a route polyline
 * enters or crosses a hazard polygon.
 */
export function doesPolylineIntersectPolygon(path: Coordinates[], polygon: Coordinates[]): boolean {
  if (path.length < 2 || polygon.length < 3) return false;
  for (const pt of path) {
    if (isPointInPolygon(pt, polygon)) return true;
  }
  for (let i = 0; i < path.length - 1; i++) {
    const a = path[i];
    const b = path[i + 1];
    for (let k = 0; k < polygon.length; k++) {
      const p1 = polygon[k];
      const p2 = polygon[(k + 1) % polygon.length];
      if (segmentsIntersect(a, b, p1, p2)) return true;
    }
  }
  return false;
}

/**
 * Checks if a route passes within `bufferKm` of the polygon centroid without entering it.
 */
export function isRouteNearPolygonBuffer(
  path: Coordinates[],
  polygonCenter: Coordinates,
  bufferKm = 3.5
): boolean {
  return path.some((pt) => haversineDistanceKm(pt, polygonCenter) <= bufferKm);
}

/**
 * Generates candidate bypass waypoints perpendicular to the origin-destination chord,
 * outside the hazard polygon radius.
 */
export function computeDetourWaypoints(
  origin: Coordinates,
  destination: Coordinates,
  hazardCenter: Coordinates,
  offsetDeg = 0.085
): Coordinates[] {
  const dx = destination.lng - origin.lng;
  const dy = destination.lat - origin.lat;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  return [
    {
      lat: Number((hazardCenter.lat + ny * offsetDeg).toFixed(5)),
      lng: Number((hazardCenter.lng + nx * offsetDeg).toFixed(5)),
    },
    {
      lat: Number((hazardCenter.lat - ny * offsetDeg * 1.15).toFixed(5)),
      lng: Number((hazardCenter.lng - nx * offsetDeg * 1.15).toFixed(5)),
    },
  ];
}

function parseDurationSeconds(durationStr?: string): number {
  if (!durationStr) return 0;
  const match = durationStr.match(/^(\d+(?:\.\d+)?)s$/);
  return match ? Math.round(Number(match[1])) : 0;
}

function getMapsApiKey(): string | undefined {
  return process.env.VITE_GOOGLE_MAPS_API_KEY || process.env.GOOGLE_MAPS_API_KEY;
}

/**
 * Calls the Google Maps Platform Routes API (`directions/v2:computeRoutes`).
 */
export async function computeRoutesFromApi(
  params: ComputeRouteParams,
  fetchFn: typeof fetch = fetch
): Promise<RouteOption[]> {
  const apiKey = getMapsApiKey();
  if (!apiKey) {
    throw new Error('Google Maps API key is not configured.');
  }

  const body = {
    origin: {
      location: {
        latLng: { latitude: params.origin.lat, longitude: params.origin.lng },
      },
    },
    destination: {
      location: {
        latLng: { latitude: params.destination.lat, longitude: params.destination.lng },
      },
    },
    ...(params.intermediates && params.intermediates.length > 0
      ? {
          intermediates: params.intermediates.map((wp) => ({
            via: true,
            location: { latLng: { latitude: wp.lat, longitude: wp.lng } },
          })),
        }
      : {}),
    travelMode: 'DRIVE',
    routingPreference: 'TRAFFIC_AWARE',
    computeAlternativeRoutes: params.computeAlternativeRoutes ?? false,
    languageCode: 'en-US',
    units: 'METRIC',
  };

  const response = await fetchFn('https://routes.googleapis.com/directions/v2:computeRoutes', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': apiKey,
      'X-Goog-FieldMask':
        'routes.duration,routes.distanceMeters,routes.polyline.encodedPolyline,routes.legs.steps.navigationInstruction,routes.legs.steps.distanceMeters,routes.legs.steps.staticDuration,routes.routeLabels',
      'X-Goog-Maps-Solution-ID': GMP_SOLUTION_ID,
    },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    if (
      response.status === 429 ||
      errText.includes('RESOURCE_EXHAUSTED') ||
      errText.includes('OVER_QUERY_LIMIT')
    ) {
      throw new MapsQuotaExceededError('Google Maps Routes API quota reached.');
    }
    throw new Error(`Routes API error (${response.status}): ${errText.slice(0, 200)}`);
  }

  const payload = (await response.json()) as RawRoutesApiResponse;
  if (!payload.routes || payload.routes.length === 0) {
    return [];
  }

  return payload.routes.map((r, idx) => {
    const encoded = r.polyline?.encodedPolyline ?? '';
    const decoded = encoded.length > 0 ? decodeEncodedPolyline(encoded) : [params.origin, params.destination];
    const path = decoded.length >= 2 ? decoded : [params.origin, params.destination];
    const steps: RouteStep[] = (r.legs ?? [])
      .flatMap((leg) => leg.steps ?? [])
      .slice(0, 20)
      .map((s) => ({
        instruction: s.navigationInstruction?.instructions || 'Continue along designated corridor',
        distanceMeters: s.distanceMeters ?? 0,
        durationSeconds: parseDurationSeconds(s.staticDuration),
      }));

    return {
      routeId: `route_${idx + 1}_${Date.now()}`,
      label: r.routeLabels?.[0] === 'DEFAULT_ROUTE' ? 'Primary Highway Corridor' : `Corridor Option ${idx + 1}`,
      distanceMeters: r.distanceMeters ?? Math.round(haversineDistanceKm(params.origin, params.destination) * 1250),
      durationSeconds: parseDurationSeconds(r.duration) || 1200,
      encodedPolyline: encoded.slice(0, 15900),
      decodedPath: path,
      intersectsHazard: false,
      nearYellowAlertBuffer: false,
      ...(params.intermediates?.[0] ? { detourWaypoint: params.intermediates[0] } : {}),
      steps:
        steps.length > 0
          ? steps
          : [{ instruction: 'Proceed along primary corridor to shelter destination', distanceMeters: r.distanceMeters ?? 1000, durationSeconds: parseDurationSeconds(r.duration) || 600 }],
      source: 'GOOGLE_ROUTES_API' as const,
    };
  });
}

/**
 * Deterministic geometric corridor fallback used when Routes API is unavailable
 * in offline test environments or rate-limited scenarios (tagged FALLBACK_GEOMETRIC).
 */
export function buildGeometricFallbackRoute(
  origin: Coordinates,
  destination: Coordinates,
  detourWaypoint?: Coordinates,
  label = 'Geometric Corridor'
): RouteOption {
  const waypoints = detourWaypoint ? [origin, detourWaypoint, destination] : [origin, destination];
  let totalKm = 0;
  for (let i = 0; i < waypoints.length - 1; i++) {
    totalKm += haversineDistanceKm(waypoints[i], waypoints[i + 1]) * 1.24;
  }
  const distanceMeters = Math.round(totalKm * 1000);
  const durationSeconds = Math.round((totalKm / 58) * 3600);

  // Interpolate smooth intermediate points so polygon intersection checks work accurately
  const path: Coordinates[] = [];
  for (let i = 0; i < waypoints.length - 1; i++) {
    const start = waypoints[i];
    const end = waypoints[i + 1];
    const segments = 10;
    for (let s = 0; s < segments; s++) {
      const t = s / segments;
      path.push({
        lat: Number((start.lat + (end.lat - start.lat) * t).toFixed(5)),
        lng: Number((start.lng + (end.lng - start.lng) * t).toFixed(5)),
      });
    }
  }
  path.push(destination);

  return {
    routeId: `geom_${Math.random().toString(36).slice(2, 8)}`,
    label,
    distanceMeters,
    durationSeconds,
    encodedPolyline: '',
    decodedPath: path,
    intersectsHazard: false,
    nearYellowAlertBuffer: false,
    ...(detourWaypoint ? { detourWaypoint } : {}),
    steps: detourWaypoint
      ? [
          {
            instruction: `Depart origin and divert via safe ridge waypoint (${detourWaypoint.lat.toFixed(3)}, ${detourWaypoint.lng.toFixed(3)})`,
            distanceMeters: Math.round(distanceMeters * 0.52),
            durationSeconds: Math.round(durationSeconds * 0.52),
          },
          {
            instruction: 'Rejoin dry arterial corridor and complete final approach to shelter',
            distanceMeters: Math.round(distanceMeters * 0.48),
            durationSeconds: Math.round(durationSeconds * 0.48),
          },
        ]
      : [
          {
            instruction: 'Follow primary arterial highway to shelter triage point',
            distanceMeters,
            durationSeconds,
          },
        ],
    source: 'FALLBACK_GEOMETRIC',
  };
}
