import { z } from 'zod';

/**
 * Shared validation constants synchronized verbatim with firebase-blueprint.json
 * and firestore.rules for strict cross-layer validation.
 */
export const VALIDATION_LIMITS = {
  ID_PATTERN: '^[a-zA-Z0-9_\\-]+$',
  ID_MAX_LEN: 128,
  NAME_MAX_LEN: 120,
  SUMMARY_MAX_LEN: 500,
  RATIONALE_MAX_LEN: 1200,
  POLYLINE_MAX_LEN: 16000,
  URI_MAX_LEN: 300,
  MAX_STEPS: 40,
  MAX_POLYGON_POINTS: 20,
  MAX_ALLOCATIONS: 6,
} as const;

export const idRegex = new RegExp(VALIDATION_LIMITS.ID_PATTERN);

export const SafeIdSchema = z
  .string()
  .min(1)
  .max(VALIDATION_LIMITS.ID_MAX_LEN)
  .regex(idRegex, 'Identifier must match ^[a-zA-Z0-9_\\-]+$');

export const CoordinatesSchema = z.object({
  lat: z.number().finite().min(-90).max(90),
  lng: z.number().finite().min(-180).max(180),
});
export type Coordinates = z.infer<typeof CoordinatesSchema>;

export const SupplyCategorySchema = z.enum([
  'water_liters',
  'medical_kits',
  'generators',
  'dry_rations',
]);
export type SupplyCategory = z.infer<typeof SupplyCategorySchema>;

export const CargoPrioritySchema = z.enum(['CRITICAL_MEDICAL', 'URGENT_RELIEF', 'STANDARD']);
export type CargoPriority = z.infer<typeof CargoPrioritySchema>;

export const UserRoleSchema = z.enum(['dispatcher', 'supplier', 'driver']);
export type UserRole = z.infer<typeof UserRoleSchema>;

/**
 * Agent 1: Hazard & Telemetry Sentinel Agent output schema.
 */
export const HazardSeveritySchema = z.enum(['MINOR', 'MODERATE', 'SEVERE', 'EXTREME']);
export type HazardSeverity = z.infer<typeof HazardSeveritySchema>;

export const HazardEventSchema = z.object({
  id: SafeIdSchema,
  eventType: z.enum(['FLASH_FLOOD', 'HIGH_WIND', 'ROAD_CLOSURE', 'LANDSLIDE', 'NONE']),
  severity: HazardSeveritySchema,
  title: z.string().min(1).max(VALIDATION_LIMITS.NAME_MAX_LEN),
  areaName: z.string().min(1).max(VALIDATION_LIMITS.NAME_MAX_LEN),
  description: z.string().min(1).max(VALIDATION_LIMITS.SUMMARY_MAX_LEN),
  center: CoordinatesSchema,
  polygon: z.array(CoordinatesSchema).min(3).max(VALIDATION_LIMITS.MAX_POLYGON_POINTS),
  windGustKmh: z.number().min(0).max(400),
  precipMm: z.number().min(0).max(1000),
  temperatureC: z.number().min(-60).max(70),
  conditionText: z.string().min(1).max(120),
  sourceName: z.string().min(1).max(120),
  sourceUri: z.string().url().max(VALIDATION_LIMITS.URI_MAX_LEN),
  thresholdTriggered: z.boolean(),
  isSimulated: z.boolean(),
  triggeredAt: z.string(),
});
export type HazardEvent = z.infer<typeof HazardEventSchema>;

/**
 * Regional Depot & Inventory structures.
 */
export const DepotStockSchema = z.object({
  water_liters: z.number().int().min(0),
  medical_kits: z.number().int().min(0),
  generators: z.number().int().min(0),
  dry_rations: z.number().int().min(0),
});
export type DepotStock = z.infer<typeof DepotStockSchema>;

export const WarehouseDepotSchema = z.object({
  id: SafeIdSchema,
  name: z.string().min(1).max(VALIDATION_LIMITS.NAME_MAX_LEN),
  region: z.string().min(1).max(80),
  location: CoordinatesSchema,
  stock: DepotStockSchema,
  operationalStatus: z.enum(['ONLINE', 'CONSTRAINED', 'OFFLINE']),
});
export type WarehouseDepot = z.infer<typeof WarehouseDepotSchema>;

/**
 * Agent 2: Inventory & Supplier Allocation Agent output schema.
 */
export const DepotReserveLineSchema = z.object({
  depotId: SafeIdSchema,
  depotName: z.string().min(1).max(VALIDATION_LIMITS.NAME_MAX_LEN),
  location: CoordinatesSchema,
  quantityAllocated: z.number().int().positive(),
  distanceKm: z.number().min(0),
});
export type DepotReserveLine = z.infer<typeof DepotReserveLineSchema>;

export const SupplierAllocationSchema = z.object({
  incidentId: SafeIdSchema,
  category: SupplyCategorySchema,
  requestedQuantity: z.number().int().positive(),
  totalAllocated: z.number().int().min(0),
  isSplitOrder: z.boolean(),
  usedGeminiNegotiation: z.boolean(),
  allocations: z.array(DepotReserveLineSchema).min(1).max(VALIDATION_LIMITS.MAX_ALLOCATIONS),
  shortfallQuantity: z.number().int().min(0),
  rationale: z.string().min(1).max(VALIDATION_LIMITS.RATIONALE_MAX_LEN),
});
export type SupplierAllocation = z.infer<typeof SupplierAllocationSchema>;

/**
 * Agent 3: Safe-Corridor Routing Agent output schema.
 */
export const RouteStepSchema = z.object({
  instruction: z.string().min(1).max(260),
  distanceMeters: z.number().min(0),
  durationSeconds: z.number().min(0),
});
export type RouteStep = z.infer<typeof RouteStepSchema>;

export const RouteOptionSchema = z.object({
  routeId: SafeIdSchema,
  label: z.string().min(1).max(120),
  distanceMeters: z.number().min(0),
  durationSeconds: z.number().min(0),
  encodedPolyline: z.string().max(VALIDATION_LIMITS.POLYLINE_MAX_LEN),
  decodedPath: z.array(CoordinatesSchema).min(2),
  intersectsHazard: z.boolean(),
  nearYellowAlertBuffer: z.boolean(),
  detourWaypoint: CoordinatesSchema.optional(),
  steps: z.array(RouteStepSchema).max(VALIDATION_LIMITS.MAX_STEPS),
  source: z.enum(['GOOGLE_ROUTES_API', 'FALLBACK_GEOMETRIC']),
});
export type RouteOption = z.infer<typeof RouteOptionSchema>;

export const SafeCorridorDecisionSchema = z.object({
  selectedRoute: RouteOptionSchema,
  rejectedRoutes: z.array(RouteOptionSchema).max(4),
  reroutedDueToHazard: z.boolean(),
  usedGeminiTieBreak: z.boolean(),
  etaMinutes: z.number().min(0),
  etaDeltaMinutes: z.number(),
  decisionRationale: z.string().min(1).max(VALIDATION_LIMITS.RATIONALE_MAX_LEN),
});
export type SafeCorridorDecision = z.infer<typeof SafeCorridorDecisionSchema>;

/**
 * Agent 4: Dispatch & Field Comms Coordinator Agent output schema.
 */
export const DriverManifestSchema = z.object({
  manifestId: SafeIdSchema,
  truckId: SafeIdSchema,
  driverName: z.string().min(1).max(80),
  shelterName: z.string().min(1).max(VALIDATION_LIMITS.NAME_MAX_LEN),
  shelterCoordinator: z.string().min(1).max(80),
  pickupStops: z.array(z.string().min(1).max(120)).min(1).max(4),
  checklist: z.array(z.string().min(1).max(200)).min(1).max(10),
  shelterEtaNotification: z.string().min(1).max(VALIDATION_LIMITS.SUMMARY_MAX_LEN),
  acknowledgedByDriver: z.boolean(),
});
export type DriverManifest = z.infer<typeof DriverManifestSchema>;

export const DispatchAuditRowSchema = z.object({
  auditId: SafeIdSchema,
  incidentId: SafeIdSchema,
  truckId: SafeIdSchema,
  timestamp: z.string(),
  triggerType: z.enum(['SOS_DISPATCH', 'FLOOD_SURGE_REROUTE', 'SPLIT_ALLOCATION', 'DRIVER_ACK']),
  summary: z.string().min(1).max(VALIDATION_LIMITS.SUMMARY_MAX_LEN),
  agentsInvoked: z.array(z.string().min(1).max(60)).min(1).max(4),
  geminiCallsUsed: z.number().int().min(0).max(10),
  latencyMs: z.number().int().min(0),
});
export type DispatchAuditRow = z.infer<typeof DispatchAuditRowSchema>;

/**
 * Incident & Fleet Unit composite domain schemas.
 */
export const IncidentStatusSchema = z.enum([
  'PENDING',
  'DISPATCHED',
  'REROUTED_SAFE',
  'SPLIT_FULFILLED',
  'COMPLETED',
]);
export type IncidentStatus = z.infer<typeof IncidentStatusSchema>;

export const ReliefIncidentSchema = z.object({
  id: SafeIdSchema,
  code: z.string().min(1).max(32),
  shelterName: z.string().min(1).max(VALIDATION_LIMITS.NAME_MAX_LEN),
  shelterLocation: CoordinatesSchema,
  category: SupplyCategorySchema,
  quantity: z.number().int().positive().max(100000),
  priority: CargoPrioritySchema,
  status: IncidentStatusSchema,
  assignedTruckId: SafeIdSchema,
  allocation: SupplierAllocationSchema.optional(),
  routeDecision: SafeCorridorDecisionSchema.optional(),
  manifest: DriverManifestSchema.optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type ReliefIncident = z.infer<typeof ReliefIncidentSchema>;

export const FleetTruckSchema = z.object({
  id: SafeIdSchema,
  callsign: z.string().min(1).max(40),
  driverName: z.string().min(1).max(80),
  currentLocation: CoordinatesSchema,
  headingDeg: z.number().min(0).max(360),
  capacityKg: z.number().positive(),
  status: z.enum(['EN_ROUTE', 'REROUTING', 'LOADING', 'STANDBY']),
  activeIncidentId: SafeIdSchema.optional(),
});
export type FleetTruck = z.infer<typeof FleetTruckSchema>;

/**
 * Strict API input validation schemas.
 */
export const SosRequestInputSchema = z.object({
  shelterName: z.string().trim().min(2).max(VALIDATION_LIMITS.NAME_MAX_LEN),
  shelterLocation: CoordinatesSchema,
  category: SupplyCategorySchema,
  quantity: z.number().int().min(1).max(50000),
  priority: CargoPrioritySchema.default('URGENT_RELIEF'),
});
export type SosRequestInput = z.infer<typeof SosRequestInputSchema>;

export const SimulateFloodSurgeInputSchema = z.object({
  incidentId: SafeIdSchema,
  customCenter: CoordinatesSchema.optional(),
  severity: HazardSeveritySchema.default('EXTREME'),
});
export type SimulateFloodSurgeInput = z.infer<typeof SimulateFloodSurgeInputSchema>;

export const WeatherLookupQuerySchema = z.object({
  lat: z.coerce.number().finite().min(-90).max(90),
  lng: z.coerce.number().finite().min(-180).max(180),
});
export type WeatherLookupQuery = z.infer<typeof WeatherLookupQuerySchema>;
