import {
  DispatchAuditRowSchema,
  DriverManifestSchema,
  type DispatchAuditRow,
  type DriverManifest,
  type FleetTruck,
  type ReliefIncident,
  type SafeCorridorDecision,
  type SupplierAllocation,
} from '../schemas/swarm.ts';

export interface CoordinationOutput {
  manifest: DriverManifest;
  auditRow: DispatchAuditRow;
}

/**
 * Agent 4: Dispatch & Field Comms Coordinator Agent.
 * Generates turn-by-turn driver manifest checklists, shelter coordinator ETA alerts,
 * and immutable dispatch audit rows for Firestore & audit ledger export.
 */
export function coordinateDispatch(params: {
  incident: ReliefIncident;
  truck: FleetTruck;
  allocation: SupplierAllocation;
  routeDecision: SafeCorridorDecision;
  triggerType: DispatchAuditRow['triggerType'];
  agentsInvoked: string[];
  geminiCallsUsed: number;
  latencyMs: number;
}): CoordinationOutput {
  const { incident, truck, allocation, routeDecision, triggerType, agentsInvoked, geminiCallsUsed, latencyMs } =
    params;

  const pickupStops = allocation.allocations.map(
    (a) => `${a.depotName} (${a.quantityAllocated} ${incident.category.replace('_', ' ')})`
  );

  const checklist: string[] = [
    `Verify ${allocation.totalAllocated} ${incident.category.replace('_', ' ')} secured for ${incident.code}`,
    ...routeDecision.selectedRoute.steps.slice(0, 3).map((s) => `Route cue: ${s.instruction}`),
    routeDecision.reroutedDueToHazard
      ? 'Confirm active flood-surge bypass waypoints loaded on cab navigation'
      : 'Confirm primary arterial clearance before departure',
  ];

  const etaMsg = routeDecision.reroutedDueToHazard
    ? `${truck.callsign} rerouted around flood hazard via ${routeDecision.selectedRoute.label}; updated ETA ${routeDecision.etaMinutes} mins (+${Math.max(0, routeDecision.etaDeltaMinutes)}m).`
    : `${truck.callsign} dispatched to ${incident.shelterName}; ETA ${routeDecision.etaMinutes} mins.`;

  const manifest = DriverManifestSchema.parse({
    manifestId: `man_${incident.id}_${Date.now()}`,
    truckId: truck.id,
    driverName: truck.driverName,
    shelterName: incident.shelterName,
    shelterCoordinator: 'Shelter Operations Lead',
    pickupStops,
    checklist,
    shelterEtaNotification: etaMsg.slice(0, 490),
    acknowledgedByDriver: false,
  });

  const auditSummary =
    triggerType === 'FLOOD_SURGE_REROUTE'
      ? `Flood surge detected; ${truck.callsign} rerouted via ${routeDecision.selectedRoute.label} (ETA ${routeDecision.etaMinutes}m).`
      : allocation.isSplitOrder
        ? `Split-allocated ${allocation.totalAllocated} ${incident.category} across ${allocation.allocations.length} depots; dispatched ${truck.callsign}.`
        : `Dispatched ${truck.callsign} with ${allocation.totalAllocated} ${incident.category} (ETA ${routeDecision.etaMinutes}m).`;

  const auditRow = DispatchAuditRowSchema.parse({
    auditId: `aud_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    incidentId: incident.id,
    truckId: truck.id,
    timestamp: new Date().toISOString(),
    triggerType,
    summary: auditSummary.slice(0, 490),
    agentsInvoked: agentsInvoked.slice(0, 4),
    geminiCallsUsed,
    latencyMs: Math.max(1, Math.round(latencyMs)),
  });

  return { manifest, auditRow };
}
