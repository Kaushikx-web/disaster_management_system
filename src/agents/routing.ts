import { Type, type GoogleGenAI } from '@google/genai';
import {
  SafeCorridorDecisionSchema,
  type CargoPriority,
  type Coordinates,
  type HazardEvent,
  type RouteOption,
  type SafeCorridorDecision,
} from '../schemas/swarm.ts';
import { GEMINI_SWARM_MODEL, getGeminiClient } from '../services/gemini.ts';
import {
  buildGeometricFallbackRoute,
  computeDetourWaypoints,
  computeRoutesFromApi,
  doesPolylineIntersectPolygon,
  isRouteNearPolygonBuffer,
} from '../services/google_maps.ts';
import { MapsQuotaExceededError } from '../services/weather.ts';

function evaluateHazardsOnRoute(route: RouteOption, hazards: HazardEvent[]): RouteOption {
  let intersects = false;
  let nearBuffer = false;

  for (const h of hazards) {
    if (doesPolylineIntersectPolygon(route.decodedPath, h.polygon)) {
      intersects = true;
    } else if (isRouteNearPolygonBuffer(route.decodedPath, h.center, 3.2)) {
      nearBuffer = true;
    }
  }

  return {
    ...route,
    intersectsHazard: intersects,
    nearYellowAlertBuffer: nearBuffer,
  };
}

/**
 * Agent 3: Safe-Corridor Routing Agent.
 * Computes multi-stop delivery corridors using Google Maps Routes API,
 * detects hazard polygon intersections deterministically, and invokes Gemini
 * strictly for structured tie-breaks between competing safe corridors.
 */
export async function computeSafeCorridor(
  origin: Coordinates,
  destination: Coordinates,
  hazards: HazardEvent[],
  priority: CargoPriority,
  deps: {
    routeFetcher?: (params: {
      origin: Coordinates;
      destination: Coordinates;
      intermediates?: Coordinates[];
      computeAlternativeRoutes?: boolean;
    }) => Promise<RouteOption[]>;
    aiClient?: GoogleGenAI | null;
    intermediates?: Coordinates[];
  } = {}
): Promise<{ decision: SafeCorridorDecision; geminiCallsUsed: number }> {
  const fetchRoutes = deps.routeFetcher ?? computeRoutesFromApi;
  let geminiCallsUsed = 0;

  let primaryCandidates: RouteOption[] = [];
  try {
    primaryCandidates = await fetchRoutes({
      origin,
      destination,
      intermediates: deps.intermediates,
      computeAlternativeRoutes: true,
    });
  } catch (err) {
    if (err instanceof MapsQuotaExceededError) {
      throw err;
    }
    primaryCandidates = [];
  }

  if (primaryCandidates.length === 0) {
    primaryCandidates = [
      buildGeometricFallbackRoute(origin, destination, deps.intermediates?.[0], 'Primary Arterial Corridor'),
    ];
  }

  const evaluatedPrimary = primaryCandidates.map((r) => evaluateHazardsOnRoute(r, hazards));
  const cleanPrimary = evaluatedPrimary.filter((r) => !r.intersectsHazard);
  const baselineEtaMin = Math.round((evaluatedPrimary[0]?.durationSeconds ?? 1200) / 60);

  // Fast deterministic win: primary corridor is clear of all hazards & buffers (0 LLM calls)
  const pristine = cleanPrimary.find((r) => !r.nearYellowAlertBuffer);
  if (pristine && evaluatedPrimary[0] && !evaluatedPrimary[0].intersectsHazard) {
    const etaMin = Math.round(pristine.durationSeconds / 60);
    return {
      decision: SafeCorridorDecisionSchema.parse({
        selectedRoute: pristine,
        rejectedRoutes: evaluatedPrimary.filter((r) => r.routeId !== pristine.routeId).slice(0, 4),
        reroutedDueToHazard: false,
        usedGeminiTieBreak: false,
        etaMinutes: etaMin,
        etaDeltaMinutes: etaMin - baselineEtaMin,
        decisionRationale: 'Primary highway corridor verified clear of all active hazard polygons.',
      }),
      geminiCallsUsed: 0,
    };
  }

  // Hazard intersection detected: compute bypass corridors around active hazard polygons
  const candidatePool: RouteOption[] = [...evaluatedPrimary];
  const activeFloods = hazards.filter((h) => h.polygon.length >= 3);

  for (const h of activeFloods.slice(0, 2)) {
    const detours = computeDetourWaypoints(origin, destination, h.center, 0.042);
    const detourBatches = await Promise.all(
      detours.map(async (wp, i) => {
        const mergedIntermediates = [...(deps.intermediates ?? []), wp];
        let detourRoutes: RouteOption[] = [];
        try {
          detourRoutes = await fetchRoutes({
            origin,
            destination,
            intermediates: mergedIntermediates,
            computeAlternativeRoutes: false,
          });
        } catch (err) {
          if (err instanceof MapsQuotaExceededError) throw err;
          detourRoutes = [];
        }
        if (detourRoutes.length === 0) {
          detourRoutes = [
            buildGeometricFallbackRoute(
              origin,
              destination,
              wp,
              i === 0 ? 'Northern Ridge Bypass' : 'Southern Upland Detour'
            ),
          ];
        }
        return detourRoutes.map((dr) =>
          evaluateHazardsOnRoute(
            {
              ...dr,
              label:
                dr.label.includes('Bypass') || dr.label.includes('Detour')
                  ? dr.label
                  : `Safe Bypass Corridor ${i + 1}`,
            },
            hazards
          )
        );
      })
    );
    for (const batch of detourBatches) {
      candidatePool.push(...batch);
    }
  }

  const safeCandidates = candidatePool
    .filter((r) => !r.intersectsHazard)
    .sort((a, b) => a.durationSeconds - b.durationSeconds);

  if (safeCandidates.length === 0) {
    // Emergency fallback: pick longest-clearance detour if all intersect
    const best = candidatePool[candidatePool.length - 1];
    const etaMin = Math.round(best.durationSeconds / 60);
    return {
      decision: SafeCorridorDecisionSchema.parse({
        selectedRoute: best,
        rejectedRoutes: candidatePool.slice(0, 3),
        reroutedDueToHazard: true,
        usedGeminiTieBreak: false,
        etaMinutes: etaMin,
        etaDeltaMinutes: etaMin - baselineEtaMin,
        decisionRationale: 'Emergency corridor selected; hazard boundary spans primary roadway.',
      }),
      geminiCallsUsed: 0,
    };
  }

  const fastestSafe = safeCandidates[0];
  const dryRidgeOption = safeCandidates.find((r) => !r.nearYellowAlertBuffer) ?? fastestSafe;

  // Invoke Gemini strictly for tie-breaks when fastest safe corridor skirts a yellow-alert buffer
  // while a dry corridor exists within a reasonable time window.
  let chosen = dryRidgeOption;
  let usedGeminiTieBreak = false;
  let rationale = `Autonomous reroute avoided ${activeFloods[0]?.title ?? 'active hazard polygon'} via ${chosen.label}.`;

  const hasTieBreakConflict =
    fastestSafe.routeId !== dryRidgeOption.routeId && fastestSafe.nearYellowAlertBuffer;

  if (hasTieBreakConflict) {
    let ai: GoogleGenAI | null = null;
    try {
      ai = deps.aiClient === undefined ? getGeminiClient() : deps.aiClient;
    } catch {
      ai = null;
    }

    if (ai) {
      try {
        geminiCallsUsed++;
        const response = await ai.models.generateContent({
          model: GEMINI_SWARM_MODEL,
          contents:
            `Cargo priority: ${priority}. Choose between two non-flooded relief routes:\n` +
            `Option A (${fastestSafe.routeId}): "${fastestSafe.label}", ETA ${Math.round(fastestSafe.durationSeconds / 60)} mins, skirts yellow-alert buffer.\n` +
            `Option B (${dryRidgeOption.routeId}): "${dryRidgeOption.label}", ETA ${Math.round(dryRidgeOption.durationSeconds / 60)} mins, completely dry ridge corridor.`,
          config: {
            systemInstruction:
              'You are AegisGrid Safe-Corridor Routing Tie-Break Agent. For CRITICAL_MEDICAL cargo or narrow ETA gaps (<18 mins), favor zero-buffer dry safety.',
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                selectedRouteId: { type: Type.STRING },
                rationale: { type: Type.STRING },
              },
              required: ['selectedRouteId', 'rationale'],
            },
          },
        });
        const parsed = JSON.parse((response.text ?? '{}').trim()) as {
          selectedRouteId?: string;
          rationale?: string;
        };
        const matched = safeCandidates.find((c) => c.routeId === parsed.selectedRouteId);
        if (matched) {
          chosen = matched;
        }
        if (parsed.rationale) {
          rationale = parsed.rationale.slice(0, 1100);
        }
        usedGeminiTieBreak = true;
      } catch {
        // Fallback deterministically to dry corridor for critical cargo
        chosen = priority === 'CRITICAL_MEDICAL' ? dryRidgeOption : fastestSafe;
      }
    }
  }

  const etaMin = Math.round(chosen.durationSeconds / 60);
  const rejected = candidatePool.filter((r) => r.routeId !== chosen.routeId).slice(0, 4);

  return {
    decision: SafeCorridorDecisionSchema.parse({
      selectedRoute: chosen,
      rejectedRoutes: rejected,
      reroutedDueToHazard: true,
      usedGeminiTieBreak,
      etaMinutes: etaMin,
      etaDeltaMinutes: etaMin - baselineEtaMin,
      decisionRationale: rationale,
    }),
    geminiCallsUsed,
  };
}
