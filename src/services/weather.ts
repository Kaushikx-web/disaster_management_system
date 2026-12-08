import type { Coordinates } from '../schemas/swarm.ts';

const GMP_SOLUTION_ID = 'gmp_mcp_codeassist_v1_aistudio';

export class MapsQuotaExceededError extends Error {
  readonly status = 429;
  readonly quotaExceeded = true;
  constructor(message: string) {
    super(message);
    this.name = 'MapsQuotaExceededError';
  }
}

export interface WeatherCurrentConditions {
  currentTime?: string;
  weatherCondition?: {
    type?: string;
    description?: { text?: string };
  };
  temperature?: { degrees?: number; unit?: string };
  precipitation?: {
    probability?: { percent?: number; type?: string };
    qpf?: { quantity?: number; unit?: string };
  };
  wind?: {
    speed?: { value?: number; unit?: string };
    gust?: { value?: number; unit?: string };
  };
}

export interface WeatherPublicAlert {
  alertId: string;
  alertTitle?: { text?: string };
  eventType?: string;
  areaName?: string;
  polygon?: string;
  description?: string;
  severity?: 'EXTREME' | 'SEVERE' | 'MODERATE' | 'MINOR' | 'UNKNOWN';
  dataSource?: {
    publisher?: string;
    name?: string;
    authorityUri?: string;
  };
}

export interface WeatherLookupResult {
  conditions: WeatherCurrentConditions;
  alerts: WeatherPublicAlert[];
  regionCode?: string;
  apiAvailable: boolean;
}

function getMapsApiKey(): string | undefined {
  return process.env.VITE_GOOGLE_MAPS_API_KEY || process.env.GOOGLE_MAPS_API_KEY;
}

function checkMapsQuotaError(status: number, bodyText: string): void {
  if (status === 429 || bodyText.includes('RESOURCE_EXHAUSTED') || bodyText.includes('OVER_QUERY_LIMIT')) {
    throw new MapsQuotaExceededError('Google Maps Platform Weather API quota reached.');
  }
}

/**
 * Fetches live currentConditions and publicAlerts from Google Maps Weather API.
 */
export async function fetchLiveWeatherZone(
  coords: Coordinates,
  fetchFn: typeof fetch = fetch
): Promise<WeatherLookupResult> {
  const apiKey = getMapsApiKey();
  if (!apiKey) {
    throw new Error('Google Maps API key is not configured.');
  }

  const currentUrl = new URL('https://weather.googleapis.com/v1/currentConditions:lookup');
  currentUrl.searchParams.set('key', apiKey);
  currentUrl.searchParams.set('location.latitude', String(coords.lat));
  currentUrl.searchParams.set('location.longitude', String(coords.lng));

  const alertsUrl = new URL('https://weather.googleapis.com/v1/publicAlerts:lookup');
  alertsUrl.searchParams.set('key', apiKey);
  alertsUrl.searchParams.set('location.latitude', String(coords.lat));
  alertsUrl.searchParams.set('location.longitude', String(coords.lng));
  alertsUrl.searchParams.set('languageCode', 'en');

  const headers = {
    'X-Goog-Maps-Solution-ID': GMP_SOLUTION_ID,
  };

  const [currentRes, alertsRes] = await Promise.all([
    fetchFn(currentUrl.toString(), { method: 'GET', headers }),
    fetchFn(alertsUrl.toString(), { method: 'GET', headers }),
  ]);

  if (!currentRes.ok) {
    const errText = await currentRes.text().catch(() => '');
    checkMapsQuotaError(currentRes.status, errText);
    throw new Error(`Weather currentConditions error (${currentRes.status}): ${errText.slice(0, 200)}`);
  }

  const conditions = (await currentRes.json()) as WeatherCurrentConditions;

  let alerts: WeatherPublicAlert[] = [];
  let regionCode: string | undefined;

  if (alertsRes.ok) {
    const alertsPayload = (await alertsRes.json()) as {
      weatherAlerts?: WeatherPublicAlert[];
      regionCode?: string;
    };
    alerts = alertsPayload.weatherAlerts ?? [];
    regionCode = alertsPayload.regionCode;
  } else {
    const errText = await alertsRes.text().catch(() => '');
    checkMapsQuotaError(alertsRes.status, errText);
  }

  return {
    conditions,
    alerts,
    regionCode,
    apiAvailable: true,
  };
}
