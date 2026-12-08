import { describe, expect, it, vi } from 'vitest';
import type { GoogleGenAI } from '@google/genai';
import { allocateReliefStock } from '../src/agents/inventory.ts';
import { computeSafeCorridor } from '../src/agents/routing.ts';
import { assessZoneWeather, buildHazardPolygon } from '../src/agents/sentinel.ts';
import { INITIAL_DEPOTS } from '../src/data/seedGrid.ts';
import {
  CoordinatesSchema,
  SafeIdSchema,
  SosRequestInputSchema,
  WeatherLookupQuerySchema,
  type HazardEvent,
  type RouteOption,
} from '../src/schemas/swarm.ts';
import { doesPolylineIntersectPolygon } from '../src/services/google_maps.ts';

describe('AegisGrid 4-Agent Swarm Test Suite', () => {
  it('1a. Allocates single depot deterministically with 0 Gemini calls when primary stock suffices', async () => {
    const generateContentSpy = vi.fn();
    const mockAi = { models: { generateContent: generateContentSpy } } as unknown as GoogleGenAI;

    const result = await allocateReliefStock(
      {
        incidentId: 'inc_single_1',
        category: 'water_liters',
        quantity: 5000,
        targetLocation: { lat: 18.995, lng: 73.112 },
      },
      INITIAL_DEPOTS,
      { aiClient: mockAi }
    );

    expect(result.geminiCallsUsed).toBe(0);
    expect(generateContentSpy).not.toHaveBeenCalled();
    expect(result.allocation.isSplitOrder).toBe(false);
    expect(result.allocation.totalAllocated).toBe(5000);
    expect(result.allocation.allocations).toHaveLength(1);
    expect(result.allocation.allocations[0].depotId).toBe('depot_panvel_hub');
  });

  it('1b. Splits a relief order across 2 secondary depots via Gemini Function Calling when primary depot runs short', async () => {
    let turn = 0;
    const mockGenerateContent = vi.fn().mockImplementation(async () => {
      turn++;
      if (turn === 1) {
        return {
          candidates: [
            {
              content: {
                role: 'model',
                parts: [
                  {
                    functionCall: {
                      id: 'call_query_1',
                      name: 'query_nearby_suppliers',
                      args: { category: 'medical_kits', requiredQuantity: 420 },
                    },
                  },
                ],
              },
            },
          ],
          functionCalls: [
            {
              id: 'call_query_1',
              name: 'query_nearby_suppliers',
              args: { category: 'medical_kits', requiredQuantity: 420 },
            },
          ],
        };
      }
      if (turn === 2) {
        return {
          candidates: [
            {
              content: {
                role: 'model',
                parts: [
                  {
                    functionCall: {
                      id: 'call_res_1',
                      name: 'reserve_partial_stock',
                      args: { depotId: 'depot_panvel_hub', category: 'medical_kits', quantity: 140 },
                    },
                  },
                  {
                    functionCall: {
                      id: 'call_res_2',
                      name: 'reserve_partial_stock',
                      args: { depotId: 'depot_thane_east', category: 'medical_kits', quantity: 280 },
                    },
                  },
                ],
              },
            },
          ],
          functionCalls: [
            {
              id: 'call_res_1',
              name: 'reserve_partial_stock',
              args: { depotId: 'depot_panvel_hub', category: 'medical_kits', quantity: 140 },
            },
            {
              id: 'call_res_2',
              name: 'reserve_partial_stock',
              args: { depotId: 'depot_thane_east', category: 'medical_kits', quantity: 280 },
            },
          ],
        };
      }
      return {
        text: 'Split 420 medical kits across Panvel NDRF Hub (140) and Thane Eastside (280).',
      };
    });

    const mockAi = { models: { generateContent: mockGenerateContent } } as unknown as GoogleGenAI;

    const result = await allocateReliefStock(
      {
        incidentId: 'inc_split_test',
        category: 'medical_kits',
        quantity: 420,
        targetLocation: { lat: 19.0771, lng: 72.9986 },
      },
      INITIAL_DEPOTS,
      { aiClient: mockAi }
    );

    expect(result.geminiCallsUsed).toBeGreaterThanOrEqual(2);
    expect(result.allocation.usedGeminiNegotiation).toBe(true);
    expect(result.allocation.isSplitOrder).toBe(true);
    expect(result.allocation.totalAllocated).toBe(420);
    expect(result.allocation.allocations).toHaveLength(2);
    expect(result.allocation.allocations[0].depotId).toBe('depot_panvel_hub');
    expect(result.allocation.allocations[0].quantityAllocated).toBe(140);
    expect(result.allocation.allocations[1].depotId).toBe('depot_thane_east');
    expect(result.allocation.allocations[1].quantityAllocated).toBe(280);
  });

  it('2. Automatically recalculates route when a flood polygon intersects the active path', async () => {
    const origin = { lat: 18.99, lng: 73.11 };
    const destination = { lat: 18.78, lng: 73.12 };
    const floodCenter = { lat: 18.885, lng: 73.115 };

    const floodHazard: HazardEvent = {
      id: 'haz_test_flood',
      eventType: 'FLASH_FLOOD',
      severity: 'EXTREME',
      title: 'Patalganga River Surge',
      areaName: 'NH-66 Corridor',
      description: 'Highway inundated.',
      center: floodCenter,
      polygon: buildHazardPolygon(floodCenter, 0.025, 0.03),
      windGustKmh: 72,
      precipMm: 64,
      temperatureC: 26,
      conditionText: 'Heavy Monsoon Rain',
      sourceName: 'India Meteorological Department',
      sourceUri: 'https://mausam.imd.gov.in/',
      thresholdTriggered: true,
      isSimulated: false,
      triggeredAt: new Date().toISOString(),
    };

    const mockedRouteFetcher = vi.fn().mockImplementation(async (params: { intermediates?: Array<{ lat: number; lng: number }> }) => {
      if (!params.intermediates || params.intermediates.length === 0) {
        const floodedRoute: RouteOption = {
          routeId: 'route_flooded_primary',
          label: 'Primary NH-66 Corridor',
          distanceMeters: 15000,
          durationSeconds: 900,
          encodedPolyline: '',
          decodedPath: [origin, floodCenter, destination],
          intersectsHazard: false,
          nearYellowAlertBuffer: false,
          steps: [{ instruction: 'Take NH-66 S', distanceMeters: 15000, durationSeconds: 900 }],
          source: 'GOOGLE_ROUTES_API',
        };
        return [floodedRoute];
      }
      const wp = params.intermediates[0];
      const safeDetour: RouteOption = {
        routeId: `route_safe_${Math.round(Math.abs(wp.lng * 1000))}`,
        label: 'Sahyadri East Ridge Bypass Corridor',
        distanceMeters: 22400,
        durationSeconds: 1440,
        encodedPolyline: '',
        decodedPath: [origin, { lat: 18.885, lng: 73.23 }, destination],
        intersectsHazard: false,
        nearYellowAlertBuffer: false,
        detourWaypoint: wp,
        steps: [{ instruction: 'Bypass via Khalapur Ridge', distanceMeters: 22400, durationSeconds: 1440 }],
        source: 'GOOGLE_ROUTES_API',
      };
      return [safeDetour];
    });

    const { decision } = await computeSafeCorridor(
      origin,
      destination,
      [floodHazard],
      'CRITICAL_MEDICAL',
      { routeFetcher: mockedRouteFetcher, aiClient: null }
    );

    expect(doesPolylineIntersectPolygon([origin, floodCenter, destination], floodHazard.polygon)).toBe(true);
    expect(decision.reroutedDueToHazard).toBe(true);
    expect(decision.selectedRoute.intersectsHazard).toBe(false);
    expect(decision.rejectedRoutes.some((r) => r.routeId === 'route_flooded_primary')).toBe(true);
    expect(decision.etaMinutes).toBe(24);
    expect(decision.etaDeltaMinutes).toBe(9);
  });

  it('3. Rejects invalid coordinates, negative quantities, and path-poisoned IDs', () => {
    expect(CoordinatesSchema.safeParse({ lat: 95.1, lng: 73.0 }).success).toBe(false);
    expect(CoordinatesSchema.safeParse({ lat: 19.0, lng: 195.0 }).success).toBe(false);
    expect(SafeIdSchema.safeParse('../etc/passwd').success).toBe(false);
    expect(SafeIdSchema.safeParse('a'.repeat(200)).success).toBe(false);

    const badSos = SosRequestInputSchema.safeParse({
      shelterName: 'A',
      shelterLocation: { lat: 19.0, lng: 73.0 },
      category: 'water_liters',
      quantity: -10,
      priority: 'URGENT_RELIEF',
    });
    expect(badSos.success).toBe(false);

    const badWeatherQuery = WeatherLookupQuerySchema.safeParse({ lat: 'not-a-number', lng: 73.0 });
    expect(badWeatherQuery.success).toBe(false);
  });

  it('4. Sentinel Agent suppresses HazardEvent during normal weather and triggers only on threshold breach', async () => {
    const clearResult = await assessZoneWeather(
      { lat: 19.04, lng: 73.08 },
      'Vashi Zone',
      {
        fetchWeather: async () => ({
          conditions: {
            weatherCondition: { description: { text: 'Partly Cloudy' } },
            temperature: { degrees: 28 },
            precipitation: { qpf: { quantity: 1.2 } },
            wind: { gust: { value: 18 } },
          },
          alerts: [],
          apiAvailable: true,
        }),
      }
    );
    expect(clearResult.hazard).toBeNull();

    const stormResult = await assessZoneWeather(
      { lat: 19.04, lng: 73.08 },
      'Vashi Zone',
      {
        fetchWeather: async () => ({
          conditions: {
            weatherCondition: { description: { text: 'Heavy Monsoon Rain' } },
            temperature: { degrees: 25 },
            precipitation: { qpf: { quantity: 58 } },
            wind: { gust: { value: 84 } },
          },
          alerts: [
            {
              alertId: 'imd_1',
              alertTitle: { text: 'Red Alert Flash Flood Warning' },
              eventType: 'FLASH_FLOOD',
              areaName: 'Raigad District',
              severity: 'SEVERE',
              dataSource: {
                name: 'India Meteorological Department',
                authorityUri: 'https://mausam.imd.gov.in/',
              },
            },
          ],
          apiAvailable: true,
        }),
      }
    );
    expect(stormResult.hazard).not.toBeNull();
    expect(stormResult.hazard?.eventType).toBe('FLASH_FLOOD');
    expect(stormResult.hazard?.sourceName).toBe('India Meteorological Department');
  });
});
