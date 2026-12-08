import { Type, type FunctionDeclaration, type GoogleGenAI } from '@google/genai';
import {
  SupplierAllocationSchema,
  type Coordinates,
  type DepotReserveLine,
  type SupplyCategory,
  type SupplierAllocation,
  type WarehouseDepot,
} from '../schemas/swarm.ts';
import { GEMINI_SWARM_MODEL, getGeminiClient } from '../services/gemini.ts';
import { haversineDistanceKm } from '../services/google_maps.ts';

export interface AllocationRequest {
  incidentId: string;
  category: SupplyCategory;
  quantity: number;
  targetLocation: Coordinates;
}

export interface AllocationResult {
  allocation: SupplierAllocation;
  updatedDepots: WarehouseDepot[];
  geminiCallsUsed: number;
}

const QUERY_NEARBY_SUPPLIERS_TOOL: FunctionDeclaration = {
  name: 'query_nearby_suppliers',
  description:
    'Query all operational regional depots sorted by distance to the emergency shelter and inspect available stock for a supply category.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      category: {
        type: Type.STRING,
        description: 'Supply category: water_liters, medical_kits, generators, or dry_rations.',
      },
      requiredQuantity: {
        type: Type.INTEGER,
        description: 'Total units requested by the emergency shelter.',
      },
    },
    required: ['category', 'requiredQuantity'],
  },
};

const RESERVE_PARTIAL_STOCK_TOOL: FunctionDeclaration = {
  name: 'reserve_partial_stock',
  description:
    'Reserve a specific quantity of supply stock from a chosen regional depot to fulfill part or all of the relief order.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      depotId: {
        type: Type.STRING,
        description: 'Identifier of the depot to reserve stock from.',
      },
      category: {
        type: Type.STRING,
        description: 'Supply category being reserved.',
      },
      quantity: {
        type: Type.INTEGER,
        description: 'Positive integer units to reserve from this depot.',
      },
    },
    required: ['depotId', 'category', 'quantity'],
  },
};

/**
 * Deterministic multi-depot allocation fallback used when Gemini is unavailable
 * or when a single nearest depot can fulfill 100% of the request without LLM calls.
 */
function deterministicGreedySplit(
  request: AllocationRequest,
  depots: WarehouseDepot[]
): { lines: DepotReserveLine[]; updatedDepots: WarehouseDepot[]; shortfall: number } {
  const cloned = depots.map((d) => ({ ...d, stock: { ...d.stock } }));
  const sorted = cloned
    .filter((d) => d.operationalStatus !== 'OFFLINE' && d.stock[request.category] > 0)
    .map((d) => ({
      depot: d,
      distanceKm: Number(haversineDistanceKm(d.location, request.targetLocation).toFixed(1)),
    }))
    .sort((a, b) => a.distanceKm - b.distanceKm);

  let remaining = request.quantity;
  const lines: DepotReserveLine[] = [];

  for (const { depot, distanceKm } of sorted) {
    if (remaining <= 0) break;
    const available = depot.stock[request.category];
    if (available <= 0) continue;
    const take = Math.min(available, remaining);
    depot.stock[request.category] -= take;
    remaining -= take;
    lines.push({
      depotId: depot.id,
      depotName: depot.name,
      location: depot.location,
      quantityAllocated: take,
      distanceKm,
    });
  }

  return { lines, updatedDepots: cloned, shortfall: Math.max(0, remaining) };
}

/**
 * Agent 2: Inventory & Supplier Allocation Agent.
 * Uses deterministic matching when a primary depot covers 100% of demand;
 * invokes Gemini Function Calling (`query_nearby_suppliers`, `reserve_partial_stock`)
 * to split orders across multiple depots whenever a single depot runs short.
 */
export async function allocateReliefStock(
  request: AllocationRequest,
  depots: WarehouseDepot[],
  deps: { aiClient?: GoogleGenAI | null; forceSplitCheck?: boolean } = {}
): Promise<AllocationResult> {
  const onlineDepots = depots
    .filter((d) => d.operationalStatus !== 'OFFLINE')
    .map((d) => ({
      depot: d,
      distanceKm: Number(haversineDistanceKm(d.location, request.targetLocation).toFixed(1)),
    }))
    .sort((a, b) => a.distanceKm - b.distanceKm);

  const primary = onlineDepots[0];
  // Fast deterministic path: zero LLM calls when primary nearest depot can fulfill entire request
  if (
    !deps.forceSplitCheck &&
    primary &&
    primary.depot.stock[request.category] >= request.quantity
  ) {
    const updatedDepots = depots.map((d) =>
      d.id === primary.depot.id
        ? {
            ...d,
            stock: {
              ...d.stock,
              [request.category]: d.stock[request.category] - request.quantity,
            },
          }
        : d
    );

    const allocation = SupplierAllocationSchema.parse({
      incidentId: request.incidentId,
      category: request.category,
      requestedQuantity: request.quantity,
      totalAllocated: request.quantity,
      isSplitOrder: false,
      usedGeminiNegotiation: false,
      allocations: [
        {
          depotId: primary.depot.id,
          depotName: primary.depot.name,
          location: primary.depot.location,
          quantityAllocated: request.quantity,
          distanceKm: primary.distanceKm,
        },
      ],
      shortfallQuantity: 0,
      rationale: `Single-depot fulfillment from nearest hub ${primary.depot.name} (${primary.distanceKm} km away) with zero LLM overhead.`,
    });

    return { allocation, updatedDepots, geminiCallsUsed: 0 };
  }

  // Split-order path: invoke Gemini Function Calling when primary depot lacks full quantity
  let geminiCallsUsed = 0;
  let ai: GoogleGenAI | null = null;
  try {
    ai = deps.aiClient === undefined ? getGeminiClient() : deps.aiClient;
  } catch {
    ai = null;
  }

  if (ai) {
    const workingDepots = depots.map((d) => ({ ...d, stock: { ...d.stock } }));
    const reservedLines: DepotReserveLine[] = [];
    let remainingToReserve = request.quantity;

    const executeTool = (name: string, args: Record<string, unknown>) => {
      if (name === 'query_nearby_suppliers') {
        const cat = (args.category as SupplyCategory) || request.category;
        return workingDepots
          .filter((d) => d.operationalStatus !== 'OFFLINE')
          .map((d) => ({
            depotId: d.id,
            depotName: d.name,
            availableStock: d.stock[cat] ?? 0,
            distanceKm: Number(haversineDistanceKm(d.location, request.targetLocation).toFixed(1)),
          }))
          .sort((a, b) => a.distanceKm - b.distanceKm);
      }

      if (name === 'reserve_partial_stock') {
        const depotId = String(args.depotId ?? '');
        const qty = Math.max(0, Math.floor(Number(args.quantity ?? 0)));
        const target = workingDepots.find((d) => d.id === depotId);
        if (!target || target.operationalStatus === 'OFFLINE') {
          return { reserved: 0, error: `Depot ${depotId} unavailable` };
        }
        const available = target.stock[request.category];
        const actualTake = Math.min(available, qty, remainingToReserve);
        if (actualTake <= 0) {
          return { reserved: 0, remainingNeeded: remainingToReserve };
        }
        target.stock[request.category] -= actualTake;
        remainingToReserve -= actualTake;

        const existingLine = reservedLines.find((l) => l.depotId === target.id);
        if (existingLine) {
          existingLine.quantityAllocated += actualTake;
        } else {
          reservedLines.push({
            depotId: target.id,
            depotName: target.name,
            location: target.location,
            quantityAllocated: actualTake,
            distanceKm: Number(haversineDistanceKm(target.location, request.targetLocation).toFixed(1)),
          });
        }
        return {
          reserved: actualTake,
          depotId: target.id,
          remainingNeeded: remainingToReserve,
        };
      }
      return { error: `Unknown tool ${name}` };
    };

    try {
      const prompt =
        `An emergency shelter requires ${request.quantity} units of ${request.category}. ` +
        `First call query_nearby_suppliers to inspect stock and distances, then call reserve_partial_stock ` +
        `across the nearest depots to fulfill the entire ${request.quantity} units (splitting across 2+ depots if needed). ` +
        `Finally summarize your allocation strategy concisely.`;

      const contents: Array<Record<string, unknown>> = [
        { role: 'user', parts: [{ text: prompt }] },
      ];

      let finalRationale = '';
      // Bounded multi-turn tool loop (max 3 turns, never an unbounded while loop)
      for (let round = 0; round < 3; round++) {
        geminiCallsUsed++;
        const response = await ai.models.generateContent({
          model: GEMINI_SWARM_MODEL,
          contents: contents as never,
          config: {
            systemInstruction:
              'You are AegisGrid Inventory & Supplier Allocation Agent. Minimize delivery distance while eliminating stock shortfall via partial-order splitting.',
            tools: [
              {
                functionDeclarations: [QUERY_NEARBY_SUPPLIERS_TOOL, RESERVE_PARTIAL_STOCK_TOOL],
              },
            ],
          },
        });

        const candidateContent = response.candidates?.[0]?.content;
        const calls = response.functionCalls;
        if (candidateContent) {
          contents.push(candidateContent as unknown as Record<string, unknown>);
        }

        if (!calls || calls.length === 0) {
          finalRationale = (response.text ?? '').trim();
          break;
        }

        const toolParts = calls.map((call) => {
          const result = executeTool(call.name ?? '', (call.args ?? {}) as Record<string, unknown>);
          return {
            functionResponse: {
              id: call.id,
              name: call.name ?? '',
              response: { result },
            },
          };
        });

        contents.push({ role: 'user', parts: toolParts });

        if (remainingToReserve <= 0 && round >= 1) {
          finalRationale = `Split-fulfilled ${request.quantity} ${request.category} across ${reservedLines.length} depots via Gemini tool negotiation.`;
          break;
        }
      }

      if (reservedLines.length > 0) {
        // Top up deterministically if model left a tiny remainder
        if (remainingToReserve > 0) {
          const topUp = deterministicGreedySplit(
            { ...request, quantity: remainingToReserve },
            workingDepots
          );
          for (const line of topUp.lines) {
            const match = reservedLines.find((r) => r.depotId === line.depotId);
            if (match) match.quantityAllocated += line.quantityAllocated;
            else reservedLines.push(line);
          }
          remainingToReserve = topUp.shortfall;
          const totalAllocated = reservedLines.reduce((acc, l) => acc + l.quantityAllocated, 0);
          const allocation = SupplierAllocationSchema.parse({
            incidentId: request.incidentId,
            category: request.category,
            requestedQuantity: request.quantity,
            totalAllocated,
            isSplitOrder: reservedLines.length > 1,
            usedGeminiNegotiation: true,
            allocations: reservedLines,
            shortfallQuantity: remainingToReserve,
            rationale:
              finalRationale.slice(0, 1100) ||
              `Gemini Function Calling split order across ${reservedLines.map((l) => `${l.depotName} (${l.quantityAllocated})`).join(' + ')}.`,
          });
          return { allocation, updatedDepots: topUp.updatedDepots, geminiCallsUsed };
        }

        const totalAllocated = reservedLines.reduce((acc, l) => acc + l.quantityAllocated, 0);
        const allocation = SupplierAllocationSchema.parse({
          incidentId: request.incidentId,
          category: request.category,
          requestedQuantity: request.quantity,
          totalAllocated,
          isSplitOrder: reservedLines.length > 1,
          usedGeminiNegotiation: true,
          allocations: reservedLines,
          shortfallQuantity: 0,
          rationale:
            finalRationale.slice(0, 1100) ||
            `Gemini Function Calling split order across ${reservedLines.map((l) => `${l.depotName} (${l.quantityAllocated})`).join(' + ')}.`,
        });
        return { allocation, updatedDepots: workingDepots, geminiCallsUsed };
      }
    } catch {
      // Fall through to deterministic split allocation if Gemini call fails
    }
  }

  // Deterministic split fallback
  const fallback = deterministicGreedySplit(request, depots);
  if (fallback.lines.length === 0) {
    throw new Error(`No operational depots hold stock for ${request.category}.`);
  }
  const totalAllocated = fallback.lines.reduce((acc, l) => acc + l.quantityAllocated, 0);
  const allocation = SupplierAllocationSchema.parse({
    incidentId: request.incidentId,
    category: request.category,
    requestedQuantity: request.quantity,
    totalAllocated,
    isSplitOrder: fallback.lines.length > 1,
    usedGeminiNegotiation: false,
    allocations: fallback.lines,
    shortfallQuantity: fallback.shortfall,
    rationale: `Split allocation across ${fallback.lines.map((l) => `${l.depotName} (${l.quantityAllocated})`).join(' + ')}.`,
  });

  return { allocation, updatedDepots: fallback.updatedDepots, geminiCallsUsed };
}
