import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { coordinateDispatch } from './src/agents/coordinator.ts';
import { allocateReliefStock } from './src/agents/inventory.ts';
import { computeSafeCorridor } from './src/agents/routing.ts';
import { assessZoneWeather, injectFloodSurgeOnCorridor } from './src/agents/sentinel.ts';
import {
  INITIAL_AUDIT_LOGS,
  INITIAL_DEPOTS,
  INITIAL_FLEET,
  INITIAL_HAZARDS,
  INITIAL_INCIDENTS,
} from './src/data/seedGrid.ts';
import {
  SafeIdSchema,
  SimulateFloodSurgeInputSchema,
  SosRequestInputSchema,
  WeatherLookupQuerySchema,
  type DispatchAuditRow,
  type FleetTruck,
  type HazardEvent,
  type ReliefIncident,
  type WarehouseDepot,
} from './src/schemas/swarm.ts';
import { MapsQuotaExceededError } from './src/services/weather.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = 3000;

interface SwarmMemoryStore {
  depots: WarehouseDepot[];
  fleet: FleetTruck[];
  incidents: ReliefIncident[];
  hazards: HazardEvent[];
  auditLogs: DispatchAuditRow[];
}

function cloneInitialStore(): SwarmMemoryStore {
  return {
    depots: structuredClone(INITIAL_DEPOTS),
    fleet: structuredClone(INITIAL_FLEET),
    incidents: structuredClone(INITIAL_INCIDENTS),
    hazards: structuredClone(INITIAL_HAZARDS),
    auditLogs: structuredClone(INITIAL_AUDIT_LOGS),
  };
}

let store: SwarmMemoryStore = cloneInitialStore();

async function createApp() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      mapsConfigured: Boolean(process.env.VITE_GOOGLE_MAPS_API_KEY || process.env.GOOGLE_MAPS_API_KEY),
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
    });
  });

  app.get('/api/swarm/state', (_req, res) => {
    res.json(store);
  });

  app.post('/api/swarm/reset', (_req, res) => {
    store = cloneInitialStore();
    res.json(store);
  });

  app.post('/api/swarm/weather-check', async (req, res) => {
    const parsed = WeatherLookupQuerySchema.extend({
      areaLabel: z.string().trim().min(1).max(120).optional(),
    }).safeParse(req.body);

    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid coordinates or query parameters.', details: parsed.error.flatten() });
      return;
    }

    try {
      const { lat, lng, areaLabel } = parsed.data;
      const result = await assessZoneWeather(
        { lat, lng },
        areaLabel ?? `Zone ${lat.toFixed(2)}, ${lng.toFixed(2)}`
      );

      if (result.hazard) {
        store.hazards = [result.hazard, ...store.hazards.slice(0, 9)];
      }

      res.json(result);
    } catch (err) {
      if (err instanceof MapsQuotaExceededError) {
        res.status(429).json({
          error: err.message,
          quotaExceeded: true,
          status: 'RESOURCE_EXHAUSTED',
        });
        return;
      }
      const message = err instanceof Error ? err.message : 'Weather Sentinel lookup failed.';
      res.status(502).json({ error: message });
    }
  });

  app.post('/api/swarm/dispatch-sos', async (req, res) => {
    const parsed = SosRequestInputSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid SOS relief request payload.', details: parsed.error.flatten() });
      return;
    }

    const startMs = Date.now();
    try {
      const input = parsed.data;
      const incidentId = `inc_${Date.now()}`;
      const code = `SOS-${Math.floor(410 + Math.random() * 580)}`;

      // Agent 2: Inventory & Supplier Allocation
      const allocResult = await allocateReliefStock(
        {
          incidentId,
          category: input.category,
          quantity: input.quantity,
          targetLocation: input.shelterLocation,
        },
        store.depots
      );

      store.depots = allocResult.updatedDepots;

      // Pick standby or first available truck
      const truck =
        store.fleet.find((t) => t.status === 'STANDBY') ??
        store.fleet[store.incidents.length % store.fleet.length];

      const primaryDepot = allocResult.allocation.allocations[0];
      const intermediateStops = allocResult.allocation.allocations
        .slice(1)
        .map((a) => a.location);

      // Agent 3: Safe-Corridor Routing
      const routeResult = await computeSafeCorridor(
        primaryDepot.location,
        input.shelterLocation,
        store.hazards,
        input.priority,
        { intermediates: intermediateStops }
      );

      const newIncident: ReliefIncident = {
        id: incidentId,
        code,
        shelterName: input.shelterName,
        shelterLocation: input.shelterLocation,
        category: input.category,
        quantity: input.quantity,
        priority: input.priority,
        status: allocResult.allocation.isSplitOrder
          ? 'SPLIT_FULFILLED'
          : routeResult.decision.reroutedDueToHazard
            ? 'REROUTED_SAFE'
            : 'DISPATCHED',
        assignedTruckId: truck.id,
        allocation: allocResult.allocation,
        routeDecision: routeResult.decision,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      const totalGemini = allocResult.geminiCallsUsed + routeResult.geminiCallsUsed;
      const latencyMs = Date.now() - startMs;

      // Agent 4: Dispatch & Field Comms Coordinator
      const coord = coordinateDispatch({
        incident: newIncident,
        truck,
        allocation: allocResult.allocation,
        routeDecision: routeResult.decision,
        triggerType: allocResult.allocation.isSplitOrder ? 'SPLIT_ALLOCATION' : 'SOS_DISPATCH',
        agentsInvoked: ['Inventory Agent', 'Routing Agent', 'Coordinator Agent'],
        geminiCallsUsed: totalGemini,
        latencyMs,
      });

      newIncident.manifest = coord.manifest;

      // Update fleet truck state
      const updatedTruck: FleetTruck = {
        ...truck,
        currentLocation: primaryDepot.location,
        status: routeResult.decision.reroutedDueToHazard ? 'REROUTING' : 'EN_ROUTE',
        activeIncidentId: incidentId,
      };
      store.fleet = store.fleet.map((t) => (t.id === updatedTruck.id ? updatedTruck : t));
      store.incidents = [newIncident, ...store.incidents];
      store.auditLogs = [coord.auditRow, ...store.auditLogs];

      res.status(201).json({
        incident: newIncident,
        truck: updatedTruck,
        depots: store.depots,
        auditRow: coord.auditRow,
        geminiCallsUsed: totalGemini,
        latencyMs,
      });
    } catch (err) {
      if (err instanceof MapsQuotaExceededError) {
        res.status(429).json({
          error: err.message,
          quotaExceeded: true,
          status: 'RESOURCE_EXHAUSTED',
        });
        return;
      }
      const message = err instanceof Error ? err.message : 'Failed to dispatch SOS swarm.';
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/swarm/simulate-flood-surge', async (req, res) => {
    const parsed = SimulateFloodSurgeInputSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid flood surge simulation request.', details: parsed.error.flatten() });
      return;
    }

    const startMs = Date.now();
    try {
      const { incidentId, customCenter, severity } = parsed.data;
      const targetIncident = store.incidents.find((inc) => inc.id === incidentId);
      if (!targetIncident) {
        res.status(404).json({ error: `Incident ${incidentId} not found.` });
        return;
      }

      const truck =
        store.fleet.find((t) => t.id === targetIncident.assignedTruckId) ?? store.fleet[0];

      // 1. Inventory Agent re-verifies / splits backup stock if primary depot is affected or forced split check
      const allocResult = await allocateReliefStock(
        {
          incidentId: targetIncident.id,
          category: targetIncident.category,
          quantity: targetIncident.quantity,
          targetLocation: targetIncident.shelterLocation,
        },
        store.depots,
        { forceSplitCheck: true }
      );
      store.depots = allocResult.updatedDepots;

      const primaryOrigin =
        truck.currentLocation ?? allocResult.allocation.allocations[0].location;
      const extraStops = allocResult.allocation.allocations.slice(1).map((a) => a.location);

      // Determine true active highway midpoint so the flood polygon intersects the live corridor
      let surgeCenter = customCenter;
      if (!surgeCenter) {
        try {
          const { computeRoutesFromApi } = await import('./src/services/google_maps.ts');
          const livePrimary = await computeRoutesFromApi({
            origin: primaryOrigin,
            destination: targetIncident.shelterLocation,
            intermediates: extraStops,
            computeAlternativeRoutes: false,
          });
          const livePath = livePrimary[0]?.decodedPath;
          if (livePath && livePath.length >= 3) {
            surgeCenter = livePath[Math.floor(livePath.length / 2)];
          }
        } catch {
          // Fallback to geometric midpoint between primaryOrigin and shelter
        }
        if (!surgeCenter) {
          surgeCenter = {
            lat: Number(((primaryOrigin.lat + targetIncident.shelterLocation.lat) / 2).toFixed(5)),
            lng: Number(((primaryOrigin.lng + targetIncident.shelterLocation.lng) / 2).toFixed(5)),
          };
        }
      }

      // 2. Sentinel Agent emits Flood Surge hazard polygon intersecting active highway corridor
      const hazard = injectFloodSurgeOnCorridor(targetIncident, surgeCenter, severity);
      store.hazards = [hazard, ...store.hazards.filter((h) => h.id !== hazard.id).slice(0, 8)];

      // 3. Safe-Corridor Routing Agent recalculates detour avoiding the Flood Surge polygon
      const routeResult = await computeSafeCorridor(
        primaryOrigin,
        targetIncident.shelterLocation,
        store.hazards,
        targetIncident.priority,
        { intermediates: extraStops }
      );

      const updatedIncident: ReliefIncident = {
        ...targetIncident,
        status: 'REROUTED_SAFE',
        allocation: allocResult.allocation,
        routeDecision: routeResult.decision,
        updatedAt: new Date().toISOString(),
      };

      const totalGemini = allocResult.geminiCallsUsed + routeResult.geminiCallsUsed;
      const latencyMs = Date.now() - startMs;

      // 4. Coordinator Agent issues driver manifest update & shelter ETA alert
      const coord = coordinateDispatch({
        incident: updatedIncident,
        truck,
        allocation: allocResult.allocation,
        routeDecision: routeResult.decision,
        triggerType: 'FLOOD_SURGE_REROUTE',
        agentsInvoked: [
          'Sentinel Agent',
          'Inventory Agent',
          'Routing Agent',
          'Coordinator Agent',
        ],
        geminiCallsUsed: totalGemini,
        latencyMs,
      });

      updatedIncident.manifest = coord.manifest;

      const updatedTruck: FleetTruck = {
        ...truck,
        status: 'REROUTING',
      };

      store.incidents = store.incidents.map((inc) =>
        inc.id === updatedIncident.id ? updatedIncident : inc
      );
      store.fleet = store.fleet.map((t) => (t.id === updatedTruck.id ? updatedTruck : t));
      store.auditLogs = [coord.auditRow, ...store.auditLogs];

      res.json({
        hazard,
        incident: updatedIncident,
        truck: updatedTruck,
        depots: store.depots,
        auditRow: coord.auditRow,
        geminiCallsUsed: totalGemini,
        latencyMs,
      });
    } catch (err) {
      if (err instanceof MapsQuotaExceededError) {
        res.status(429).json({
          error: err.message,
          quotaExceeded: true,
          status: 'RESOURCE_EXHAUSTED',
        });
        return;
      }
      const message = err instanceof Error ? err.message : 'Flood surge swarm simulation failed.';
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/swarm/acknowledge-manifest', (req, res) => {
    const parsed = z.object({ incidentId: SafeIdSchema }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid incidentId.' });
      return;
    }

    const target = store.incidents.find((i) => i.id === parsed.data.incidentId);
    if (!target || !target.manifest) {
      res.status(404).json({ error: 'Incident manifest not found.' });
      return;
    }

    const updatedIncident: ReliefIncident = {
      ...target,
      manifest: { ...target.manifest, acknowledgedByDriver: true },
      updatedAt: new Date().toISOString(),
    };
    store.incidents = store.incidents.map((i) => (i.id === updatedIncident.id ? updatedIncident : i));

    const auditRow: DispatchAuditRow = {
      auditId: `aud_ack_${Date.now()}`,
      incidentId: updatedIncident.id,
      truckId: updatedIncident.assignedTruckId,
      timestamp: new Date().toISOString(),
      triggerType: 'DRIVER_ACK',
      summary: `Driver ${target.manifest.driverName} acknowledged updated route manifest for ${updatedIncident.code}.`,
      agentsInvoked: ['Coordinator Agent'],
      geminiCallsUsed: 0,
      latencyMs: 12,
    };
    store.auditLogs = [auditRow, ...store.auditLogs];

    res.json({ incident: updatedIncident, auditRow });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      const indexHtml = path.join(distPath, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build output missing. Run npm run build.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`AegisGrid Swarm Command Server listening on http://localhost:${PORT}`);
  });
}

createApp();
