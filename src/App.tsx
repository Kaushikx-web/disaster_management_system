import { useCallback, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { collection, limit, onSnapshot, query, where } from 'firebase/firestore';
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  BarChart2,
  Box,
  Calendar,
  CheckCircle2,
  CloudRain,
  Download,
  Droplets,
  ExternalLink,
  FileText,
  LayoutDashboard,
  LogIn,
  LogOut,
  MapPin,
  Moon,
  Package,
  Plus,
  RotateCcw,
  Search,
  ShieldAlert,
  Sun,
  Thermometer,
  Truck,
  Warehouse,
  Waves,
  X,
} from 'lucide-react';
import { AgentPipelinePanel } from './components/AgentPipelinePanel.tsx';
import { DispatchDialog } from './components/DispatchDialog.tsx';
import { IncidentTable } from './components/IncidentTable.tsx';
import {
  InventorySnapshotCard,
  PerformanceInsightsCard,
  PerformanceOverviewCard,
  RiskDistributionCard,
  RiskTrendCard,
  TopRiskRegionsCard,
} from './components/PerformanceCharts.tsx';
import {
  CarrierChassisSvg,
  ContainerInspector3D,
  TopographicRiskMapStage,
  UnitThumbnailSvg,
} from './components/SpatialVisuals.tsx';
import { SwarmMap } from './components/SwarmMap.tsx';
import { REGIONAL_CENTER } from './data/seedGrid.ts';
import {
  auth,
  db,
  ensureOperatorProfile,
  handleFirestoreError,
  OperationType,
  persistSwarmEventToFirestore,
  signInWithGoogle,
  signOutOperator,
  syncRegionalGridToFirestore,
  updateOperatorRole,
} from './firebase.ts';
import type {
  DispatchAuditRow,
  FleetTruck,
  HazardEvent,
  IncidentStatus,
  ReliefIncident,
  SosRequestInput,
  UserRole,
  WarehouseDepot,
} from './schemas/swarm.ts';

type ViewSection = 'command' | 'flow' | 'warehouses' | 'insights' | 'reports';

export default function App() {
  const [activeView, setActiveView] = useState<ViewSection>('command');
  const [heroCanvasMode, setHeroCanvasMode] = useState<'relief' | 'map'>('relief');
  const [detailCardOpen, setDetailCardOpen] = useState(true);
  const [overviewRange, setOverviewRange] = useState<'Today' | '7 Days' | '30 Days'>('Today');
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return localStorage.getItem('aegisgrid_theme') === 'dark';
  });

  const [depots, setDepots] = useState<WarehouseDepot[]>([]);
  const [fleet, setFleet] = useState<FleetTruck[]>([]);
  const [incidents, setIncidents] = useState<ReliefIncident[]>([]);
  const [hazards, setHazards] = useState<HazardEvent[]>([]);
  const [focusedHazardId, setFocusedHazardId] = useState<string | null>(null);
  const [auditLogs, setAuditLogs] = useState<DispatchAuditRow[]>([]);

  const [selectedIncidentId, setSelectedIncidentId] = useState<string>('inc_001');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | IncidentStatus>('ALL');

  const [loadingInitial, setLoadingInitial] = useState(true);
  const [simulatingSurge, setSimulatingSurge] = useState(false);
  const [checkingWeather, setCheckingWeather] = useState(false);
  const [dispatchingSos, setDispatchingSos] = useState(false);
  const [acknowledgingId, setAcknowledgingId] = useState<string | null>(null);
  const [sosDialogOpen, setSosDialogOpen] = useState(false);

  const [liveAlertBanner, setLiveAlertBanner] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [mapsQuotaExceeded, setMapsQuotaExceeded] = useState(false);

  // Live weather telemetry snapshot for Flow inspector cards
  const [liveTempC, setLiveTempC] = useState<number>(27);
  const [liveHumidityPct, setLiveHumidityPct] = useState<number>(78);
  const [lastTelemetryTime, setLastTelemetryTime] = useState<string>('Nominal · Live');

  // Firebase Auth & RBAC Role state
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [activeRole, setActiveRole] = useState<UserRole>('dispatcher');
  const [cloudSyncedCount, setCloudSyncedCount] = useState<number>(0);

  // Apply light/dark theme class to document root
  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
      localStorage.setItem('aegisgrid_theme', 'dark');
    } else {
      root.classList.remove('dark');
      localStorage.setItem('aegisgrid_theme', 'light');
    }
  }, [darkMode]);

  // Listen for Tier 1 Google Maps Platform quota events
  useEffect(() => {
    const onQuotaExceeded = () => setMapsQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuotaExceeded);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuotaExceeded);
  }, []);

  // Firebase Auth readiness gate
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (currentUser) => {
      setUser(currentUser);
      setAuthReady(true);
      if (currentUser) {
        try {
          const role = await ensureOperatorProfile(currentUser);
          setActiveRole(role);
        } catch (err) {
          console.error(err);
        }
      }
    });
    return unsub;
  }, []);

  // Scoped Firestore real-time listener (attached ONLY when authReady && user)
  useEffect(() => {
    if (!authReady || !user) return;
    const uid = user.uid;
    const path = 'audit_logs';
    const q = query(collection(db, path), where('ownerId', '==', uid), limit(30));

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        setCloudSyncedCount(snapshot.size);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, path);
      }
    );

    return unsubscribe;
  }, [authReady, user]);

  // Initial load + lightweight 12s real-time state sync from Express 4-agent swarm backend
  const loadSwarmState = useCallback(async (isInitial = false) => {
    try {
      const res = await fetch('/api/swarm/state');
      if (!res.ok) throw new Error(`Failed to fetch swarm state (${res.status})`);
      const data = (await res.json()) as {
        depots: WarehouseDepot[];
        fleet: FleetTruck[];
        incidents: ReliefIncident[];
        hazards: HazardEvent[];
        auditLogs: DispatchAuditRow[];
      };
      setDepots(data.depots);
      setFleet(data.fleet);
      setIncidents(data.incidents);
      setHazards(data.hazards);
      if (isInitial && data.hazards[0]) {
        setFocusedHazardId((prev) => prev ?? data.hazards[0].id);
        setLiveTempC(Math.round(data.hazards[0].temperatureC));
      }
      setAuditLogs(data.auditLogs);
      setSelectedIncidentId((prev) =>
        data.incidents[0] && !data.incidents.some((i) => i.id === prev)
          ? data.incidents[0].id
          : prev
      );
    } catch (err) {
      if (isInitial) {
        setErrorBanner(err instanceof Error ? err.message : 'Unable to connect to swarm server.');
      }
    } finally {
      if (isInitial) setLoadingInitial(false);
    }
  }, []);

  useEffect(() => {
    void loadSwarmState(true);
    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void loadSwarmState(false);
      }
    }, 12000);
    return () => window.clearInterval(intervalId);
  }, [loadSwarmState]);

  const selectedIncident = useMemo(
    () => incidents.find((i) => i.id === selectedIncidentId) ?? incidents[0],
    [incidents, selectedIncidentId]
  );

  const selectedTruck = useMemo(
    () => fleet.find((t) => t.id === selectedIncident?.assignedTruckId),
    [fleet, selectedIncident]
  );

  const metrics = useMemo(() => {
    const rerouted = incidents.filter((i) => i.routeDecision?.reroutedDueToHazard).length;
    const splits = incidents.filter((i) => i.allocation?.isSplitOrder).length;
    const geminiTotal = auditLogs.reduce((acc, row) => acc + row.geminiCallsUsed, 0);
    const acked = incidents.filter((i) => i.manifest?.acknowledgedByDriver).length;
    const activeShipmentPct =
      incidents.length > 0 ? Math.min(98, Math.round(58 + (acked / incidents.length) * 34)) : 72;
    const totalStock = depots.reduce(
      (sum, d) =>
        sum +
        d.stock.water_liters +
        d.stock.medical_kits +
        d.stock.generators +
        d.stock.dry_rations,
      0
    );
    const lowestDepot = [...depots].sort(
      (a, b) => a.stock.medical_kits - b.stock.medical_kits
    )[0];

    return {
      activeIncidents: incidents.length,
      rerouted,
      splits,
      geminiTotal,
      activeShipmentPct,
      totalStock,
      lowestDepot,
    };
  }, [incidents, auditLogs, depots]);

  const handleGlobalSearchSubmit = (value: string) => {
    setSearchQuery(value);
    const q = value.trim().toLowerCase();
    if (!q) return;
    const matchIncident = incidents.find(
      (i) =>
        i.code.toLowerCase().includes(q) ||
        i.shelterName.toLowerCase().includes(q) ||
        i.assignedTruckId.toLowerCase().includes(q)
    );
    const matchTruck = fleet.find(
      (t) =>
        t.callsign.toLowerCase().includes(q) ||
        t.driverName.toLowerCase().includes(q)
    );
    if (matchIncident) {
      setSelectedIncidentId(matchIncident.id);
      setFocusedHazardId(null);
    } else if (matchTruck?.activeIncidentId) {
      setSelectedIncidentId(matchTruck.activeIncidentId);
      setFocusedHazardId(null);
    }
  };

  const cycleUnit = (direction: -1 | 1) => {
    if (incidents.length === 0) return;
    const idx = incidents.findIndex((i) => i.id === selectedIncidentId);
    const nextIdx = (idx + direction + incidents.length) % incidents.length;
    setSelectedIncidentId(incidents[nextIdx].id);
  };

  const handleSimulateFloodSurge = async () => {
    const targetId = selectedIncident?.id ?? incidents[0]?.id;
    if (!targetId) return;

    setSimulatingSurge(true);
    setErrorBanner(null);

    try {
      const res = await fetch('/api/swarm/simulate-flood-surge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ incidentId: targetId, severity: 'EXTREME' }),
      });

      const payload = await res.json();
      if (res.status === 429 || payload?.status === 'RESOURCE_EXHAUSTED') {
        setMapsQuotaExceeded(true);
        throw new Error(payload?.error || 'Google Maps Platform quota reached.');
      }
      if (!res.ok) {
        throw new Error(payload?.error || 'Flood surge simulation failed.');
      }

      const { hazard, incident, truck, depots: updatedDepots, auditRow, latencyMs } = payload as {
        hazard: HazardEvent;
        incident: ReliefIncident;
        truck: FleetTruck;
        depots: WarehouseDepot[];
        auditRow: DispatchAuditRow;
        latencyMs: number;
      };

      setHazards((prev) => [hazard, ...prev.filter((h) => h.id !== hazard.id)]);
      setFocusedHazardId(hazard.id);
      setIncidents((prev) => prev.map((inc) => (inc.id === incident.id ? incident : inc)));
      setFleet((prev) => prev.map((t) => (t.id === truck.id ? truck : t)));
      setDepots(updatedDepots);
      setAuditLogs((prev) => [auditRow, ...prev]);
      setLiveTempC(Math.round(hazard.temperatureC));
      setLiveHumidityPct(92);
      setLastTelemetryTime(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));

      setLiveAlertBanner(
        `Flood Surge Detected on ${incident.code} corridor — ${truck.callsign} rerouted via ${incident.routeDecision?.selectedRoute.label} in ${(latencyMs / 1000).toFixed(2)}s (ETA ${incident.routeDecision?.etaMinutes} mins).`
      );

      if (user) {
        await persistSwarmEventToFirestore({
          uid: user.uid,
          incident,
          hazard,
          auditRow,
        });
      }
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Simulation failed.');
    } finally {
      setSimulatingSurge(false);
    }
  };

  const handleCheckLiveWeather = async () => {
    setCheckingWeather(true);
    setErrorBanner(null);
    const coords = selectedIncident?.shelterLocation ?? REGIONAL_CENTER;

    try {
      const res = await fetch('/api/swarm/weather-check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          lat: coords.lat,
          lng: coords.lng,
          areaLabel: selectedIncident?.shelterName ?? 'Mumbai–Raigad Command Zone',
        }),
      });
      const payload = await res.json();
      if (res.status === 429 || payload?.status === 'RESOURCE_EXHAUSTED') {
        setMapsQuotaExceeded(true);
        throw new Error(payload?.error || 'Google Maps Weather API quota reached.');
      }
      if (!res.ok) {
        throw new Error(payload?.error || 'Live weather check unavailable.');
      }

      const { hazard, telemetry } = payload as {
        hazard: HazardEvent | null;
        telemetry: {
          conditions?: {
            weatherCondition?: { description?: { text?: string } };
            temperature?: { degrees?: number };
            relativeHumidity?: number;
            wind?: { gust?: { value?: number } };
          };
          alerts?: Array<{ alertTitle?: { text?: string } }>;
        };
      };

      const temp = telemetry.conditions?.temperature?.degrees;
      const humidity = telemetry.conditions?.relativeHumidity;
      if (typeof temp === 'number') setLiveTempC(Math.round(temp));
      if (typeof humidity === 'number') setLiveHumidityPct(Math.round(humidity));
      setLastTelemetryTime(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));

      if (hazard) {
        setHazards((prev) => [hazard, ...prev]);
        setFocusedHazardId(hazard.id);
        setLiveAlertBanner(
          `Live Weather Sentinel Alert: ${hazard.title} in ${hazard.areaName} (${hazard.sourceName}).`
        );
        if (user) {
          await persistSwarmEventToFirestore({ uid: user.uid, hazard });
        }
      } else {
        const desc = telemetry.conditions?.weatherCondition?.description?.text ?? 'Clear';
        setLiveAlertBanner(
          `Weather Sentinel Live Telemetry (${selectedIncident?.shelterName ?? 'Region'}): ${desc}, ${temp ?? '--'}°C. Within safe corridor thresholds (0 LLM calls).`
        );
      }
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Unable to check live weather.');
    } finally {
      setCheckingWeather(false);
    }
  };

  const handleDispatchSos = async (input: SosRequestInput) => {
    setDispatchingSos(true);
    setErrorBanner(null);

    try {
      const res = await fetch('/api/swarm/dispatch-sos', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      });
      const payload = await res.json();
      if (res.status === 429 || payload?.status === 'RESOURCE_EXHAUSTED') {
        setMapsQuotaExceeded(true);
        throw new Error(payload?.error || 'Google Maps Routes API quota reached.');
      }
      if (!res.ok) {
        throw new Error(payload?.error || 'SOS dispatch failed.');
      }

      const { incident, truck, depots: updatedDepots, auditRow } = payload as {
        incident: ReliefIncident;
        truck: FleetTruck;
        depots: WarehouseDepot[];
        auditRow: DispatchAuditRow;
      };

      setIncidents((prev) => [incident, ...prev]);
      setFleet((prev) => prev.map((t) => (t.id === truck.id ? truck : t)));
      setDepots(updatedDepots);
      setAuditLogs((prev) => [auditRow, ...prev]);
      setSelectedIncidentId(incident.id);
      setFocusedHazardId(null);
      setDetailCardOpen(true);
      setLastTelemetryTime(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
      setSosDialogOpen(false);

      setLiveAlertBanner(
        `${incident.code} dispatched to ${incident.shelterName}${
          incident.allocation?.isSplitOrder
            ? ` via ${incident.allocation.allocations.length}-depot split order`
            : ''
        } (ETA ${incident.routeDecision?.etaMinutes ?? '--'} mins).`
      );

      if (user) {
        await persistSwarmEventToFirestore({
          uid: user.uid,
          incident,
          auditRow,
        });
      }
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'SOS dispatch error.');
    } finally {
      setDispatchingSos(false);
    }
  };

  const handleAcknowledgeManifest = async (incidentId: string) => {
    setAcknowledgingId(incidentId);
    try {
      const res = await fetch('/api/swarm/acknowledge-manifest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ incidentId }),
      });
      if (!res.ok) throw new Error('Failed to acknowledge manifest.');
      const { incident, auditRow } = (await res.json()) as {
        incident: ReliefIncident;
        auditRow: DispatchAuditRow;
      };
      setIncidents((prev) => prev.map((i) => (i.id === incident.id ? incident : i)));
      setAuditLogs((prev) => [auditRow, ...prev]);
      if (user) {
        await persistSwarmEventToFirestore({ uid: user.uid, incident, auditRow });
      }
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Unable to confirm manifest.');
    } finally {
      setAcknowledgingId(null);
    }
  };

  const handleResetGrid = async () => {
    setErrorBanner(null);
    setLiveAlertBanner(null);
    try {
      const res = await fetch('/api/swarm/reset', { method: 'POST' });
      if (!res.ok) throw new Error('Reset failed.');
      const data = await res.json();
      setDepots(data.depots);
      setFleet(data.fleet);
      setIncidents(data.incidents);
      setHazards(data.hazards);
      setFocusedHazardId(data.hazards[0]?.id ?? null);
      setAuditLogs(data.auditLogs);
      setLiveTempC(data.hazards[0]?.temperatureC ? Math.round(data.hazards[0].temperatureC) : 27);
      setLiveHumidityPct(78);
      setLastTelemetryTime('Nominal · Live');
      if (data.incidents[0]) setSelectedIncidentId(data.incidents[0].id);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Unable to reset grid.');
    }
  };

  const handleSignIn = async () => {
    setErrorBanner(null);
    try {
      const signedInUser = await signInWithGoogle();
      await syncRegionalGridToFirestore(signedInUser.uid, depots, incidents, auditLogs);
      setLiveAlertBanner('Signed in with Google and synced operational state to Firestore.');
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Google sign-in failed.');
    }
  };

  const handleRoleChange = async (role: UserRole) => {
    setActiveRole(role);
    if (user) {
      try {
        await updateOperatorRole(user, role);
      } catch (err) {
        console.error(err);
      }
    }
  };

  const handleExportAuditCsv = () => {
    const header = ['AuditID', 'Timestamp', 'Trigger', 'Incident', 'Truck', 'GeminiCalls', 'LatencyMs', 'Summary'];
    const rows = auditLogs.map((r) => [
      r.auditId,
      r.timestamp,
      r.triggerType,
      r.incidentId,
      r.truckId,
      String(r.geminiCallsUsed),
      String(r.latencyMs),
      `"${r.summary.replace(/"/g, '""')}"`,
    ]);
    const csv = [header.join(','), ...rows.map((row) => row.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `aegisgrid_audit_${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const navItems: Array<{ key: ViewSection; label: string; icon: typeof LayoutDashboard }> = [
    { key: 'command', label: 'Command', icon: LayoutDashboard },
    { key: 'flow', label: 'Flow', icon: Box },
    { key: 'warehouses', label: 'Warehouses', icon: Warehouse },
    { key: 'insights', label: 'Insights', icon: BarChart2 },
    { key: 'reports', label: 'Reports', icon: FileText },
  ];

  const originDepotName =
    selectedIncident?.allocation?.allocations[0]?.depotName ?? 'Panvel NDRF Regional Hub';
  const overviewMultiplier = overviewRange === 'Today' ? 1 : overviewRange === '7 Days' ? 7 : 30;

  return (
    <div className="min-h-screen bg-[#F3F5F9] dark:bg-[#090E17] text-slate-900 dark:text-slate-100 flex flex-col">
      {/* Required Google Maps Platform Demo Key Quota Banner */}
      {mapsQuotaExceeded && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}

      {/* Strict 3-Zone Top Bar */}
      <header className="bg-white/90 dark:bg-slate-900/90 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800 px-5 lg:px-7 py-3 flex items-center justify-between gap-8 sticky top-0 z-40">
        {/* Zone 1: Brand Mark */}
        <a
          href="#top"
          onClick={(e) => {
            e.preventDefault();
            setActiveView('command');
          }}
          className="inline-flex items-center gap-2.5 text-lg font-bold tracking-tight text-slate-900 dark:text-white font-display whitespace-nowrap shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FF5A1F] rounded-lg"
        >
          <span className="w-8 h-8 rounded-xl bg-slate-900 dark:bg-[#FF5A1F] text-white flex items-center justify-center shadow-xs">
            <svg viewBox="0 0 24 24" className="w-4 h-4" fill="currentColor" aria-hidden="true">
              <path d="M12 3L20 19H15.5L12 11.8L8.5 19H4L12 3Z" />
            </svg>
          </span>
          AegisGrid
        </a>

        {/* Zone 2: Navigation Tabs */}
        <nav aria-label="Command Center Sections" className="hidden md:flex items-center gap-2 text-xs font-medium">
          {navItems.map(({ key, label }) => (
            <button
              key={key}
              type="button"
              onClick={() => setActiveView(key)}
              className={`px-4 py-2 rounded-xl transition-all whitespace-nowrap shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FF5A1F] ${
                activeView === key
                  ? 'bg-[#FF5A1F] text-white shadow-sm'
                  : 'bg-slate-100/80 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800'
              }`}
            >
              {label}
            </button>
          ))}
        </nav>

        {/* Zone 3: Primary Simulation CTA */}
        <div className="shrink-0">
          <button
            type="button"
            disabled={simulatingSurge || incidents.length === 0}
            onClick={handleSimulateFloodSurge}
            className="px-4 py-2 text-xs font-semibold bg-[#FF5A1F] hover:bg-[#E04810] disabled:opacity-60 text-white rounded-xl transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0 shadow-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FF5A1F]"
          >
            <Waves className="w-4 h-4 shrink-0" aria-hidden="true" />
            {simulatingSurge ? 'Rerouting Swarm...' : 'Simulate Flood Surge'}
          </button>
        </div>
      </header>

      {/* Workspace Search, Role & Utility Controls */}
      <div className="bg-white/70 dark:bg-slate-900/70 border-b border-slate-200/80 dark:border-slate-800 px-5 lg:px-7 py-2.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 flex-1 min-w-[240px] max-w-md">
          <div className="relative flex-1">
            <Search
              className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <label htmlFor="global-unit-search" className="sr-only">
              Track unit or SOS code
            </label>
            <input
              id="global-unit-search"
              type="search"
              value={searchQuery}
              onChange={(e) => handleGlobalSearchSubmit(e.target.value)}
              placeholder="Track unit #AEGIS-01 or SOS-401..."
              className="w-full bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl pl-8 pr-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FF5A1F]"
            />
          </div>

          <div className="hidden xl:flex items-center gap-2 text-[11px] font-mono text-slate-500 dark:text-slate-400 whitespace-nowrap">
            <span>
              <strong className="text-slate-900 dark:text-white">{metrics.activeIncidents}</strong> SOS
            </span>
            <span aria-hidden="true">·</span>
            <span>
              <strong className="text-[#FF5A1F]">{metrics.rerouted}</strong> Rerouted
            </span>
            <span aria-hidden="true">·</span>
            <span>
              <strong className="text-emerald-700 dark:text-emerald-400">{metrics.geminiTotal}</strong> Gemini
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Role Switcher */}
          <div
            role="group"
            aria-label="Operator Role View"
            className="flex items-center gap-0.5 bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl p-0.5"
          >
            {(['dispatcher', 'supplier', 'driver'] as const).map((role) => (
              <button
                key={role}
                type="button"
                onClick={() => handleRoleChange(role)}
                className={`px-2.5 py-1 text-xs font-medium capitalize rounded-lg transition-colors whitespace-nowrap shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FF5A1F] ${
                  activeRole === role
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {role}
              </button>
            ))}
          </div>

          <button
            type="button"
            disabled={checkingWeather}
            onClick={handleCheckLiveWeather}
            className="px-3 py-1.5 text-xs font-medium bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 rounded-xl transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FF5A1F]"
          >
            <CloudRain className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" aria-hidden="true" />
            {checkingWeather ? 'Polling Weather...' : 'Check Live Weather'}
          </button>

          <button
            type="button"
            disabled={activeRole === 'driver'}
            onClick={() => setSosDialogOpen(true)}
            className="px-3 py-1.5 text-xs font-medium bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 rounded-xl transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FF5A1F]"
          >
            <Plus className="w-3.5 h-3.5 text-[#FF5A1F]" aria-hidden="true" />
            New SOS Request
          </button>

          <button
            type="button"
            onClick={handleResetGrid}
            className="px-2.5 py-1.5 text-xs font-medium bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 rounded-xl transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FF5A1F]"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            Reset
          </button>

          {/* Day / Night Theme Toggle */}
          <button
            type="button"
            onClick={() => setDarkMode((d) => !d)}
            aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
            title={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
            className="p-1.5 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 rounded-xl transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FF5A1F]"
          >
            {darkMode ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-slate-600" />}
          </button>

          {user ? (
            <button
              type="button"
              onClick={() => signOutOperator()}
              title={`Signed in as ${user.displayName ?? user.email} (${cloudSyncedCount} synced)`}
              className="px-3 py-1.5 text-xs font-medium bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 border border-emerald-200 dark:border-emerald-700/70 text-emerald-800 dark:text-emerald-200 rounded-xl transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FF5A1F]"
            >
              <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
              {user.displayName?.split(' ')[0] ?? 'Operator'} · Sign Out
            </button>
          ) : (
            <button
              type="button"
              onClick={handleSignIn}
              className="px-3 py-1.5 text-xs font-medium bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 dark:hover:bg-slate-700 text-white rounded-xl transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FF5A1F]"
            >
              <LogIn className="w-3.5 h-3.5" aria-hidden="true" />
              Sign In & Sync Cloud
            </button>
          )}
        </div>
      </div>

      {/* Accessible Live Alert Banner */}
      <div aria-live="assertive" aria-atomic="true">
        {liveAlertBanner && (
          <div className="bg-orange-50 dark:bg-orange-950/60 border-b border-orange-200 dark:border-orange-800/60 px-6 py-2.5 flex items-center justify-between gap-4 text-xs text-orange-950 dark:text-orange-100">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-[#FF5A1F] shrink-0" aria-hidden="true" />
              <span>{liveAlertBanner}</span>
            </div>
            <button
              type="button"
              onClick={() => setLiveAlertBanner(null)}
              className="text-[#D9430D] dark:text-orange-300 hover:underline text-xs font-medium shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}
      </div>

      {errorBanner && (
        <div
          role="alert"
          className="bg-red-50 dark:bg-red-950/60 border-b border-red-200 dark:border-red-800/70 px-6 py-2.5 flex items-center justify-between gap-4 text-xs text-red-900 dark:text-red-200"
        >
          <div className="flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0" aria-hidden="true" />
            <span>{errorBanner}</span>
          </div>
          <button
            type="button"
            onClick={() => setErrorBanner(null)}
            className="text-red-700 dark:text-red-300 hover:underline text-xs font-medium shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Main Content Shell with Left Vertical Icon Rail */}
      <div id="top" className="flex-1 max-w-[1520px] w-full mx-auto p-4 lg:p-6 flex gap-5">
        {/* Left Vertical Icon Rail (matching reference image 2) */}
        <aside
          aria-label="Quick Workspace Rail"
          className="hidden lg:flex w-14 shrink-0 flex-col items-center justify-between py-3 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl shadow-[0_8px_30px_rgb(15,23,42,0.04)] h-fit sticky top-20"
        >
          <div className="flex flex-col items-center gap-2">
            {navItems.map(({ key, label, icon: Icon }) => (
              <button
                key={key}
                type="button"
                title={label}
                aria-label={label}
                onClick={() => setActiveView(key)}
                className={`w-10 h-10 rounded-xl flex items-center justify-center transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FF5A1F] ${
                  activeView === key
                    ? 'bg-[#FF5A1F] text-white shadow-sm'
                    : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4" />
              </button>
            ))}
          </div>

          <div className="w-6 h-px bg-slate-200 dark:bg-slate-800 my-4" />

          <div className="flex flex-col items-center gap-2">
            <button
              type="button"
              title="Check Live Weather"
              aria-label="Check Live Weather"
              onClick={handleCheckLiveWeather}
              className="w-10 h-10 rounded-xl flex items-center justify-center text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <CloudRain className="w-4 h-4" />
            </button>
            <button
              type="button"
              title="Reset Regional Grid"
              aria-label="Reset Regional Grid"
              onClick={handleResetGrid}
              className="w-10 h-10 rounded-xl flex items-center justify-center text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
          </div>
        </aside>

        {/* Active View Stage */}
        <main className="flex-1 min-w-0 space-y-5">
          {/* Mobile Navigation Fallback */}
          <div className="flex md:hidden items-center gap-2 overflow-x-auto pb-1">
            {navItems.map(({ key, label }) => (
              <button
                key={key}
                type="button"
                onClick={() => setActiveView(key)}
                className={`px-3 py-1.5 text-xs font-medium rounded-xl whitespace-nowrap shrink-0 ${
                  activeView === key
                    ? 'bg-[#FF5A1F] text-white'
                    : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-800'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {loadingInitial ? (
            <div className="h-[520px] bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-3xl flex items-center justify-center text-sm text-slate-500 dark:text-slate-400 shadow-sm">
              Initializing Mumbai–Raigad emergency grid and telemetry...
            </div>
          ) : (
            <>
              {/* VIEW 1: COMMAND OVERVIEW (3D Topographic Relief Map Behind Floating Dashboard Cards) */}
              {activeView === 'command' && (
                <div className="space-y-5">
                  {/* Spatial Risk & Corridor Map Stage */}
                  <section
                    aria-label="Regional Risk and Corridor Map"
                    className="relative rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-[0_14px_44px_rgb(15,23,42,0.07)] overflow-hidden bg-[#F8FAFC] dark:bg-[#0B1220]"
                  >
                    {/* Full-bleed Map Backdrop behind the floating dashboard */}
                    <div className="lg:absolute lg:inset-0">
                      {heroCanvasMode === 'map' ? (
                        <div className="h-[460px] lg:h-full w-full">
                          <SwarmMap
                            depots={depots}
                            fleet={fleet}
                            incidents={incidents}
                            hazards={hazards}
                            selectedIncidentId={selectedIncidentId}
                            onSelectIncident={(incId) => {
                              setSelectedIncidentId(incId);
                              setFocusedHazardId(null);
                              setDetailCardOpen(true);
                            }}
                            focusHazardId={focusedHazardId}
                            onSelectHazard={(hzId) => {
                              setFocusedHazardId(hzId);
                              setDetailCardOpen(true);
                            }}
                            fillParent={true}
                          />
                        </div>
                      ) : (
                        <TopographicRiskMapStage
                          depots={depots}
                          incidents={incidents}
                          hazards={hazards}
                          selectedIncidentId={selectedIncidentId}
                          focusedHazardId={focusedHazardId}
                          onSelectIncident={(incId) => {
                            setSelectedIncidentId(incId);
                            setFocusedHazardId(null);
                            setDetailCardOpen(true);
                          }}
                          onSelectHazard={(hzId) => {
                            setFocusedHazardId(hzId);
                            setDetailCardOpen(true);
                          }}
                        />
                      )}
                    </div>

                    {/* Floating Dashboard Overlay Layer */}
                    <div className="relative z-10 p-4 lg:p-6 flex flex-col justify-between min-h-[620px] lg:min-h-[690px] gap-5 pointer-events-none">
                      {/* Top Header & Quick Filter Toolbar over Map */}
                      <div className="flex flex-wrap items-start justify-between gap-4">
                        <div className="bg-white/80 dark:bg-slate-900/80 backdrop-blur-md border border-slate-200/70 dark:border-slate-800 rounded-2xl px-4 py-3 shadow-xs pointer-events-auto">
                          <h1 className="text-xl lg:text-2xl font-bold tracking-tight text-slate-900 dark:text-white font-display">
                            World Risk &amp; Corridor Map
                          </h1>
                          <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                            Explore global weather hazards, India monsoon zones, and live autonomous relief corridors.
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 pointer-events-auto">
                          <select
                            aria-label="Overview timeframe"
                            value={overviewRange}
                            onChange={(e) =>
                              setOverviewRange(e.target.value as 'Today' | '7 Days' | '30 Days')
                            }
                            className="text-xs font-medium bg-white/90 dark:bg-slate-900/90 backdrop-blur-md border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-1.5 text-slate-700 dark:text-slate-200 shadow-xs focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FF5A1F]"
                          >
                            <option value="Today">Today · {metrics.activeIncidents * overviewMultiplier} Runs</option>
                            <option value="7 Days">Last 7 Days</option>
                            <option value="30 Days">Last 30 Days</option>
                          </select>

                          <div className="inline-flex items-center gap-1 bg-white/90 dark:bg-slate-900/90 backdrop-blur-md border border-slate-200 dark:border-slate-700 rounded-xl p-1 shadow-xs">
                            <button
                              type="button"
                              onClick={() => setHeroCanvasMode('relief')}
                              className={`px-3 py-1 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                                heroCanvasMode === 'relief'
                                  ? 'bg-slate-900 dark:bg-[#FF5A1F] text-white'
                                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                              }`}
                            >
                              World Risk Map
                            </button>
                            <button
                              type="button"
                              onClick={() => setHeroCanvasMode('map')}
                              className={`px-3 py-1 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                                heroCanvasMode === 'map'
                                  ? 'bg-slate-900 dark:bg-[#FF5A1F] text-white'
                                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                              }`}
                            >
                              Live Google Map
                            </button>
                          </div>

                          <button
                            type="button"
                            onClick={handleExportAuditCsv}
                            className="px-3.5 py-1.5 text-xs font-semibold bg-slate-900 dark:bg-slate-800 hover:bg-[#FF5A1F] text-white rounded-xl inline-flex items-center gap-1.5 shadow-xs transition-colors"
                          >
                            <Download className="w-3.5 h-3.5" aria-hidden="true" />
                            Export
                          </button>
                        </div>
                      </div>

                      {/* Middle Row: Floating Right-Center Operations Popover Card (mirrors Egypt Operations card) */}
                      <div className="flex flex-col lg:flex-row items-start lg:items-center justify-end gap-4 my-auto">
                        {detailCardOpen ? (
                          (() => {
                            const activeHazard = focusedHazardId
                              ? hazards.find((h) => h.id === focusedHazardId)
                              : undefined;
                            const score = activeHazard
                              ? activeHazard.severity === 'EXTREME'
                                ? 92
                                : 85
                              : selectedIncident?.routeDecision?.reroutedDueToHazard
                                ? 82
                                : selectedIncident?.allocation?.isSplitOrder
                                  ? 64
                                  : 38;
                            return (
                              <div className="relative w-full lg:w-[340px] bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border border-slate-200/90 dark:border-slate-700/90 rounded-2xl p-4 shadow-[0_18px_45px_rgb(15,23,42,0.14)] space-y-3 pointer-events-auto">
                                <button
                                  type="button"
                                  onClick={() => setDetailCardOpen(false)}
                                  aria-label="Close corridor popover"
                                  className="absolute -top-3 left-1/2 -translate-x-1/2 w-7 h-7 rounded-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-md flex items-center justify-center text-slate-600 dark:text-slate-300 hover:text-[#FF5A1F]"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>

                                <div className="flex items-start justify-between gap-2 pt-1">
                                  <div className="min-w-0">
                                    <h2 className="text-sm font-bold text-slate-900 dark:text-white font-display truncate">
                                      {activeHazard
                                        ? activeHazard.areaName
                                        : selectedIncident?.shelterName ?? 'Mumbai–Raigad Corridor'}
                                    </h2>
                                    <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                      {activeHazard
                                        ? activeHazard.title
                                        : `#${selectedIncident?.code ?? 'SOS-401'} Operations`}
                                    </p>
                                  </div>
                                  <div className="text-right shrink-0">
                                    <div className="text-[10px] text-slate-400">Risk Score</div>
                                    <div className="text-lg font-bold font-mono tabular-nums text-red-600 dark:text-red-400 leading-none">
                                      {score}
                                      <span className="text-xs text-slate-400 font-normal">/100</span>
                                    </div>
                                  </div>
                                </div>

                                <div className="grid grid-cols-3 gap-2 text-[10px] pt-1 border-t border-slate-100 dark:border-slate-800">
                                  <div>
                                    <div className="font-semibold text-red-600 dark:text-red-400">
                                      {activeHazard ? activeHazard.severity : 'ACTIVE'}
                                    </div>
                                    <div className="text-slate-500 dark:text-slate-400 truncate">
                                      {selectedTruck?.callsign ?? 'AEGIS-01'}
                                    </div>
                                  </div>
                                  <div>
                                    <div className="font-semibold text-sky-700 dark:text-sky-300">
                                      Primary Risk
                                    </div>
                                    <div className="text-slate-500 dark:text-slate-400 truncate">
                                      {activeHazard ? activeHazard.conditionText : 'Corridor Surge'}
                                    </div>
                                  </div>
                                  <div>
                                    <div className="font-semibold text-[#FF5A1F]">
                                      {selectedIncident?.routeDecision?.etaMinutes ?? '--'}m ETA
                                    </div>
                                    <div className="text-slate-500 dark:text-slate-400 truncate">
                                      {activeHazard ? (
                                        <a
                                          href={activeHazard.sourceUri}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="text-sky-700 dark:text-sky-300 hover:underline inline-flex items-center gap-0.5"
                                        >
                                          IMD/Weather
                                          <ExternalLink className="w-2.5 h-2.5" />
                                        </a>
                                      ) : (
                                        'Safe Corridor'
                                      )}
                                    </div>
                                  </div>
                                </div>

                                {/* Embedded Mini Live Google Map inside floating popover when in Relief mode */}
                                {heroCanvasMode === 'relief' ? (
                                  <div className="rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800">
                                    <SwarmMap
                                      depots={depots}
                                      fleet={fleet}
                                      incidents={incidents}
                                      hazards={hazards}
                                      selectedIncidentId={selectedIncidentId}
                                      onSelectIncident={(incId) => {
                                        setSelectedIncidentId(incId);
                                        setFocusedHazardId(null);
                                      }}
                                      focusHazardId={focusedHazardId}
                                      onSelectHazard={setFocusedHazardId}
                                      compact={true}
                                    />
                                  </div>
                                ) : (
                                  <div className="rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 p-3 space-y-1.5 text-[11px]">
                                    <div className="flex items-center justify-between text-slate-700 dark:text-slate-200 font-medium">
                                      <span>Coordinates</span>
                                      <span className="font-mono tabular-nums text-[10px]">
                                        {(activeHazard?.center.lat ?? selectedIncident?.shelterLocation.lat ?? REGIONAL_CENTER.lat).toFixed(4)},{' '}
                                        {(activeHazard?.center.lng ?? selectedIncident?.shelterLocation.lng ?? REGIONAL_CENTER.lng).toFixed(4)}
                                      </span>
                                    </div>
                                    <p className="text-slate-500 dark:text-slate-400 leading-snug">
                                      {activeHazard
                                        ? activeHazard.description
                                        : selectedIncident?.routeDecision?.decisionRationale ??
                                          'Dry corridor verified around active weather alerts.'}
                                    </p>
                                  </div>
                                )}
                              </div>
                            );
                          })()
                        ) : (
                          <button
                            type="button"
                            onClick={() => setDetailCardOpen(true)}
                            className="px-3.5 py-2 rounded-xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border border-slate-200 dark:border-slate-700 shadow-md text-xs font-semibold text-slate-900 dark:text-white hover:border-[#FF5A1F] pointer-events-auto"
                          >
                            Open Corridor Details
                          </button>
                        )}
                      </div>

                      {/* Bottom Floating 3-Column Bento Row over Map */}
                      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 pointer-events-auto">
                        <div className="lg:col-span-4">
                          <RiskDistributionCard
                            incidents={incidents}
                            hazards={hazards}
                            totalStock={metrics.totalStock}
                            overviewRange={overviewRange}
                          />
                        </div>
                        <div className="lg:col-span-4">
                          <TopRiskRegionsCard
                            incidents={incidents}
                            hazards={hazards}
                            onSelectIncident={(id) => {
                              setSelectedIncidentId(id);
                              setFocusedHazardId(null);
                              setDetailCardOpen(true);
                            }}
                            onSelectHazard={(id) => {
                              setFocusedHazardId(id);
                              setDetailCardOpen(true);
                            }}
                            onViewAll={() => setActiveView('insights')}
                          />
                        </div>
                        <div className="lg:col-span-4">
                          <RiskTrendCard
                            incidents={incidents}
                            hazards={hazards}
                            reroutedCount={metrics.rerouted}
                            hazardsCount={hazards.length}
                            overviewRange={overviewRange}
                          />
                        </div>
                      </div>
                    </div>
                  </section>

                  {/* Operational Support Row: Live Logistics Flow, Tracking Details, Performance & Inventory */}
                  <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
                    {/* Bento 1: Live Logistics Flow */}
                    <section
                      aria-label="Live Logistics Flow"
                      className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 shadow-[0_8px_30px_rgb(15,23,42,0.05)] flex flex-col justify-between gap-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="w-7 h-7 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-600 dark:text-slate-300">
                            <Activity className="w-3.5 h-3.5" aria-hidden="true" />
                          </span>
                          <h3 className="text-sm font-semibold text-slate-900 dark:text-white font-display">
                            Live Logistics Flow
                          </h3>
                        </div>
                        <button
                          type="button"
                          onClick={() => setActiveView('flow')}
                          className="text-[11px] font-medium text-[#FF5A1F] hover:underline"
                        >
                          Inspect
                        </button>
                      </div>

                      <div className="rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-100 dark:border-slate-800 p-2">
                        <UnitThumbnailSvg accentOrange={true} className="w-full h-20" />
                      </div>

                      <div className="grid grid-cols-2 gap-3 pt-1">
                        <div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            Capacity Used
                          </div>
                          <div className="flex items-center gap-2 mt-1">
                            <div className="flex-1 h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                              <div
                                className="h-full rounded-full bg-[#FF5A1F]"
                                style={{ width: `${metrics.activeShipmentPct}%` }}
                              />
                            </div>
                            <span className="text-xs font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                              {metrics.activeShipmentPct}%
                            </span>
                          </div>
                        </div>

                        <div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            Available Stock
                          </div>
                          <div className="text-sm font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-0.5">
                            {metrics.totalStock.toLocaleString()}
                          </div>
                        </div>
                      </div>
                    </section>

                    {/* Bento 2: Tracking Details */}
                    <section
                      aria-label="Tracking Details"
                      className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 shadow-[0_8px_30px_rgb(15,23,42,0.05)] flex flex-col justify-between gap-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="w-7 h-7 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-600 dark:text-slate-300">
                            <MapPin className="w-3.5 h-3.5" aria-hidden="true" />
                          </span>
                          <h3 className="text-sm font-semibold text-slate-900 dark:text-white font-display">
                            Tracking Details
                          </h3>
                        </div>
                        <span className="text-[11px] font-semibold text-[#FF5A1F]">
                          {selectedIncident?.status.replace('_', ' ') ?? 'DISPATCHED'}
                        </span>
                      </div>

                      <div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          Tracking ID
                        </div>
                        <div className="flex items-center justify-between gap-2 mt-0.5">
                          <span className="text-lg font-bold font-mono text-slate-900 dark:text-white">
                            #{selectedIncident?.code ?? 'SOS-401'}
                          </span>
                          <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
                            ETA {selectedIncident?.routeDecision?.etaMinutes ?? '--'}m
                          </span>
                        </div>
                      </div>

                      <div className="space-y-2 text-xs border-t border-slate-100 dark:border-slate-800 pt-2.5">
                        <div className="flex items-start gap-2">
                          <span className="w-2 h-2 rounded-full bg-[#FF5A1F] mt-1 shrink-0" />
                          <div className="min-w-0">
                            <div className="text-[10px] text-slate-500 dark:text-slate-400">
                              Active Corridor
                            </div>
                            <div className="font-medium text-slate-900 dark:text-slate-100 truncate">
                              {selectedIncident?.routeDecision?.selectedRoute.label ?? 'Sion–Panvel Expressway'}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-start gap-2">
                          <span className="w-2 h-2 rounded-full bg-slate-400 mt-1 shrink-0" />
                          <div className="min-w-0">
                            <div className="text-[10px] text-slate-500 dark:text-slate-400">
                              Origin Depot
                            </div>
                            <div className="font-medium text-slate-800 dark:text-slate-200 truncate">
                              {originDepotName}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-start gap-2">
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 mt-0.5 shrink-0" />
                          <div className="min-w-0">
                            <div className="text-[10px] text-slate-500 dark:text-slate-400">
                              Destination Shelter
                            </div>
                            <div className="font-medium text-slate-900 dark:text-slate-100 truncate">
                              {selectedIncident?.shelterName ?? 'Vashi Sector-17 Shelter'}
                            </div>
                          </div>
                        </div>
                      </div>
                    </section>

                    {/* Bento 3: Performance Insights */}
                    <PerformanceInsightsCard
                      incidents={incidents}
                      hazardsCount={hazards.length}
                      reroutedCount={metrics.rerouted}
                      overviewRange={overviewRange}
                    />

                    {/* Bento 4: Inventory Snapshot */}
                    <InventorySnapshotCard depots={depots} />
                  </div>
                </div>
              )}

              {/* VIEW 2: FLOW / SMART LOGISTICS HUB INSPECTOR (Image 2 Aesthetic) */}
              {activeView === 'flow' && (
                <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
                  {/* Left Column: Title + 2x2 Telemetry + Carrier Information */}
                  <div className="xl:col-span-3 space-y-4">
                    <div className="px-1">
                      <h1 className="text-2xl lg:text-3xl font-bold tracking-tight text-slate-900 dark:text-white font-display leading-tight">
                        <span className="text-[#FF5A1F]">AI</span>{' '}
                        <span className="text-[#FF5A1F]" aria-hidden="true">
                          →
                        </span>{' '}
                        Smart
                        <br />
                        Logistics Hub
                      </h1>
                    </div>

                    {/* 2x2 Telemetry Cards */}
                    <div className="grid grid-cols-2 gap-3">
                      <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-3.5 shadow-[0_8px_30px_rgb(15,23,42,0.04)] flex flex-col justify-between gap-4">
                        <div className="flex items-center justify-between">
                          <span className="w-7 h-7 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-600 dark:text-slate-300">
                            <Package className="w-3.5 h-3.5" aria-hidden="true" />
                          </span>
                          <button
                            type="button"
                            onClick={() => setActiveView('insights')}
                            aria-label="Inspect pipeline health"
                            className="w-6 h-6 rounded-full border border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-500 hover:text-[#FF5A1F]"
                          >
                            <ArrowUpRight className="w-3 h-3" />
                          </button>
                        </div>
                        <div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            Cargo Health
                          </div>
                          <div className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                            {selectedIncident?.routeDecision?.reroutedDueToHazard ? '96%' : '98%'}
                          </div>
                        </div>
                      </div>

                      <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-3.5 shadow-[0_8px_30px_rgb(15,23,42,0.04)] flex flex-col justify-between gap-4">
                        <div className="flex items-center justify-between">
                          <span className="w-7 h-7 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-600 dark:text-slate-300">
                            <Thermometer className="w-3.5 h-3.5" aria-hidden="true" />
                          </span>
                          <button
                            type="button"
                            onClick={handleCheckLiveWeather}
                            aria-label="Refresh weather temperature"
                            className="w-6 h-6 rounded-full border border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-500 hover:text-[#FF5A1F]"
                          >
                            <ArrowUpRight className="w-3 h-3" />
                          </button>
                        </div>
                        <div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            Temperature
                          </div>
                          <div className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                            {liveTempC}°C
                          </div>
                        </div>
                      </div>

                      <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-3.5 shadow-[0_8px_30px_rgb(15,23,42,0.04)] flex flex-col justify-between gap-4">
                        <div className="flex items-center justify-between">
                          <span className="w-7 h-7 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-600 dark:text-slate-300">
                            <Droplets className="w-3.5 h-3.5" aria-hidden="true" />
                          </span>
                          <button
                            type="button"
                            onClick={handleCheckLiveWeather}
                            aria-label="Refresh humidity telemetry"
                            className="w-6 h-6 rounded-full border border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-500 hover:text-[#FF5A1F]"
                          >
                            <ArrowUpRight className="w-3 h-3" />
                          </button>
                        </div>
                        <div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            Humidity
                          </div>
                          <div className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                            {liveHumidityPct}%
                          </div>
                        </div>
                      </div>

                      <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-3.5 shadow-[0_8px_30px_rgb(15,23,42,0.04)] flex flex-col justify-between gap-4">
                        <div className="flex items-center justify-between">
                          <span className="w-7 h-7 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-600 dark:text-slate-300">
                            <Calendar className="w-3.5 h-3.5" aria-hidden="true" />
                          </span>
                          <button
                            type="button"
                            onClick={() => setActiveView('reports')}
                            aria-label="View audit ledger"
                            className="w-6 h-6 rounded-full border border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-500 hover:text-[#FF5A1F]"
                          >
                            <ArrowUpRight className="w-3 h-3" />
                          </button>
                        </div>
                        <div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            Last Sentinel Check
                          </div>
                          <div className="text-sm font-bold font-mono text-slate-900 dark:text-white truncate">
                            {lastTelemetryTime}
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Carrier / Fleet Information Card */}
                    <section
                      aria-label="Carrier Information"
                      className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 shadow-[0_8px_30px_rgb(15,23,42,0.05)] space-y-3"
                    >
                      <div className="flex items-center justify-between">
                        <h2 className="text-sm font-semibold text-slate-900 dark:text-white font-display">
                          Carrier Information
                        </h2>
                        <span className="text-xs font-mono text-[#FF5A1F]">
                          {selectedTruck?.driverName ?? 'Ananya Kulkarni'}
                        </span>
                      </div>

                      <div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          Unit Callsign
                        </div>
                        <div className="text-lg font-bold font-mono text-slate-900 dark:text-white">
                          #{selectedTruck?.callsign ?? 'AEGIS-01'}
                        </div>
                      </div>

                      <div className="py-1">
                        <CarrierChassisSvg />
                      </div>

                      <dl className="space-y-2 text-xs border-t border-slate-100 dark:border-slate-800 pt-3">
                        <div className="flex items-center justify-between gap-2">
                          <dt className="text-slate-500 dark:text-slate-400">Type</dt>
                          <dd className="font-medium text-slate-900 dark:text-slate-100">
                            Heavy Relief Carrier
                          </dd>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <dt className="text-slate-500 dark:text-slate-400">Tare Weight</dt>
                          <dd className="font-mono text-slate-900 dark:text-slate-100">12,400 kg</dd>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <dt className="text-slate-500 dark:text-slate-400">Status</dt>
                          <dd className="font-medium text-emerald-700 dark:text-emerald-400">
                            {selectedTruck?.status.replace('_', ' ') ?? 'EN ROUTE'}
                          </dd>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <dt className="text-slate-500 dark:text-slate-400">Max Payload</dt>
                          <dd className="font-mono text-slate-900 dark:text-slate-100">
                            {(selectedTruck?.capacityKg ?? 12000).toLocaleString()} kg
                          </dd>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <dt className="text-slate-500 dark:text-slate-400">Manifest Load</dt>
                          <dd className="font-mono text-slate-900 dark:text-slate-100 truncate">
                            {selectedIncident
                              ? `${selectedIncident.quantity.toLocaleString()} ${selectedIncident.category.replace('_', ' ')}`
                              : '320 medical kits'}
                          </dd>
                        </div>
                      </dl>
                    </section>
                  </div>

                  {/* Center Column: Container Visual 3D + Performance Overview + Route Map */}
                  <div className="xl:col-span-6 space-y-4">
                    <ContainerInspector3D
                      incident={selectedIncident}
                      truck={selectedTruck}
                      onPrevUnit={() => cycleUnit(-1)}
                      onNextUnit={() => cycleUnit(1)}
                    />

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <PerformanceOverviewCard incident={selectedIncident} />

                      {/* Embedded Compact Google Route Map */}
                      <section
                        aria-label="Route map"
                        className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 shadow-[0_8px_30px_rgb(15,23,42,0.05)] flex flex-col justify-between gap-3"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="w-7 h-7 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-600 dark:text-slate-300">
                              <MapPin className="w-3.5 h-3.5" aria-hidden="true" />
                            </span>
                            <h3 className="text-sm font-semibold text-slate-900 dark:text-white font-display">
                              Route map
                            </h3>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setActiveView('command');
                              setHeroCanvasMode('map');
                            }}
                            className="text-xs font-medium text-[#FF5A1F] hover:underline"
                          >
                            Expand Map
                          </button>
                        </div>

                        <SwarmMap
                          depots={depots}
                          fleet={fleet}
                          incidents={incidents}
                          hazards={hazards}
                          selectedIncidentId={selectedIncidentId}
                          onSelectIncident={setSelectedIncidentId}
                          focusHazardId={focusedHazardId}
                          onSelectHazard={setFocusedHazardId}
                          compact={true}
                        />
                      </section>
                    </div>
                  </div>

                  {/* Right Column: Recent Units Sidebar */}
                  <aside
                    aria-label="Recent Relief Units"
                    className="xl:col-span-3 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 shadow-[0_8px_30px_rgb(15,23,42,0.05)] space-y-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="w-7 h-7 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-600 dark:text-slate-300">
                          <Truck className="w-3.5 h-3.5" aria-hidden="true" />
                        </span>
                        <h2 className="text-sm font-semibold text-slate-900 dark:text-white font-display">
                          Recent Units
                        </h2>
                      </div>
                      <button
                        type="button"
                        onClick={() => setActiveView('insights')}
                        className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:border-[#FF5A1F]"
                      >
                        View All
                      </button>
                    </div>

                    <div className="space-y-3">
                      {incidents.slice(0, 4).map((inc, idx) => {
                        const isSelected = inc.id === selectedIncidentId;
                        const depotOrigin =
                          inc.allocation?.allocations[0]?.depotName.split(' ').slice(0, 2).join(' ') ??
                          'Regional Hub';
                        const isDelayedOrRerouted = inc.status === 'REROUTED_SAFE';
                        return (
                          <div
                            key={inc.id}
                            role="button"
                            tabIndex={0}
                            aria-pressed={isSelected}
                            onClick={() => setSelectedIncidentId(inc.id)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                setSelectedIncidentId(inc.id);
                              }
                            }}
                            className={`rounded-2xl border p-3 cursor-pointer transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FF5A1F] ${
                              isSelected
                                ? 'border-[#FF5A1F] bg-orange-50/50 dark:bg-orange-950/25 shadow-sm'
                                : 'border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 hover:border-slate-300 dark:hover:border-slate-700'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div>
                                <div className="text-xs font-bold font-mono text-slate-900 dark:text-white">
                                  #{inc.code}
                                </div>
                                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                  {inc.quantity.toLocaleString()} {inc.category.replace('_', ' ')}
                                </div>
                              </div>
                              <span
                                className={`text-[11px] font-semibold ${
                                  isDelayedOrRerouted
                                    ? 'text-[#FF5A1F]'
                                    : 'text-emerald-700 dark:text-emerald-400'
                                }`}
                              >
                                {inc.status === 'REROUTED_SAFE' ? 'Rerouted' : 'Active'}
                              </span>
                            </div>

                            <div className="my-1.5">
                              <UnitThumbnailSvg accentOrange={idx % 2 === 0} className="w-full h-16" />
                            </div>

                            <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                              <span className="truncate">{depotOrigin}</span>
                              <span className="font-mono shrink-0">
                                ETA {inc.routeDecision?.etaMinutes ?? '--'}m
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </aside>
                </div>
              )}

              {/* VIEW 3: WAREHOUSES & FLEET */}
              {activeView === 'warehouses' && (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  <section className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 shadow-[0_8px_30px_rgb(15,23,42,0.05)] space-y-4">
                    <div className="flex items-center justify-between">
                      <h2 className="text-base font-semibold text-slate-900 dark:text-white font-display">
                        Regional Supply Depots
                      </h2>
                      <span className="text-xs text-slate-500 dark:text-slate-400">
                        {depots.length} Hubs Online
                      </span>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs border-collapse">
                        <thead>
                          <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                            <th scope="col" className="py-2 pr-3 font-medium">Depot</th>
                            <th scope="col" className="py-2 px-2 font-medium text-right">Water (L)</th>
                            <th scope="col" className="py-2 px-2 font-medium text-right">Med Kits</th>
                            <th scope="col" className="py-2 px-2 font-medium text-right">Generators</th>
                            <th scope="col" className="py-2 pl-2 font-medium text-right">Rations</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                          {depots.map((d) => (
                            <tr key={d.id}>
                              <td className="py-3 pr-3">
                                <div className="font-medium text-slate-900 dark:text-slate-100">{d.name}</div>
                                <div className="text-[11px] text-slate-500 dark:text-slate-400">{d.region}</div>
                              </td>
                              <td className="py-3 px-2 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                                {d.stock.water_liters.toLocaleString()}
                              </td>
                              <td className="py-3 px-2 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                                {d.stock.medical_kits.toLocaleString()}
                              </td>
                              <td className="py-3 px-2 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                                {d.stock.generators.toLocaleString()}
                              </td>
                              <td className="py-3 pl-2 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                                {d.stock.dry_rations.toLocaleString()}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </section>

                  <section className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 shadow-[0_8px_30px_rgb(15,23,42,0.05)] space-y-4">
                    <div className="flex items-center justify-between">
                      <h2 className="text-base font-semibold text-slate-900 dark:text-white font-display">
                        Active Relief Fleet
                      </h2>
                      <span className="text-xs text-slate-500 dark:text-slate-400">
                        {fleet.length} Units Tracked
                      </span>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs border-collapse">
                        <thead>
                          <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                            <th scope="col" className="py-2 pr-3 font-medium">Unit</th>
                            <th scope="col" className="py-2 px-2 font-medium">Driver</th>
                            <th scope="col" className="py-2 px-2 font-medium">Status</th>
                            <th scope="col" className="py-2 pl-2 font-medium text-right">Coordinates</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                          {fleet.map((t) => (
                            <tr key={t.id}>
                              <td className="py-3 pr-3 font-mono font-semibold text-slate-900 dark:text-slate-100">
                                {t.callsign}
                              </td>
                              <td className="py-3 px-2 text-slate-700 dark:text-slate-300">{t.driverName}</td>
                              <td className="py-3 px-2 font-medium text-[#FF5A1F] dark:text-orange-300">
                                {t.status.replace('_', ' ')}
                              </td>
                              <td className="py-3 pl-2 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400">
                                {t.currentLocation.lat.toFixed(4)}, {t.currentLocation.lng.toFixed(4)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </section>
                </div>
              )}

              {/* VIEW 4: INSIGHTS (INCIDENT QUEUE + 4-AGENT SWARM PIPELINE) */}
              {activeView === 'insights' && (
                <div className="space-y-5">
                  <IncidentTable
                    incidents={incidents}
                    selectedIncidentId={selectedIncidentId}
                    searchQuery={searchQuery}
                    statusFilter={statusFilter}
                    onSearchChange={setSearchQuery}
                    onStatusFilterChange={setStatusFilter}
                    onSelectIncident={setSelectedIncidentId}
                  />
                  <AgentPipelinePanel
                    incident={selectedIncident}
                    truck={selectedTruck}
                    hazards={hazards}
                    activeRole={activeRole}
                    onAcknowledgeManifest={handleAcknowledgeManifest}
                    acknowledgingId={acknowledgingId}
                  />
                </div>
              )}

              {/* VIEW 5: REPORTS (IMMUTABLE AUDIT LEDGER) */}
              {activeView === 'reports' && (
                <section className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 shadow-[0_8px_30px_rgb(15,23,42,0.05)] space-y-4">
                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <h2 className="text-base font-semibold text-slate-900 dark:text-white font-display">
                        Immutable Dispatch Audit Ledger
                      </h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        Every autonomous allocation, flood-surge reroute, and driver confirmation recorded with LLM call count.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={handleExportAuditCsv}
                      className="px-3.5 py-2 text-xs font-medium bg-slate-900 dark:bg-slate-800 hover:bg-[#FF5A1F] text-white rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
                    >
                      <Download className="w-3.5 h-3.5" aria-hidden="true" />
                      Export CSV
                    </button>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                          <th scope="col" className="py-2 pr-3 font-medium">Timestamp</th>
                          <th scope="col" className="py-2 px-3 font-medium">Trigger</th>
                          <th scope="col" className="py-2 px-3 font-medium">Decision Summary</th>
                          <th scope="col" className="py-2 px-3 font-medium text-right">Gemini Calls</th>
                          <th scope="col" className="py-2 pl-3 font-medium text-right">Latency</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                        {auditLogs.map((row) => (
                          <tr key={row.auditId}>
                            <td className="py-3 pr-3 font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                              {new Date(row.timestamp).toLocaleTimeString()}
                            </td>
                            <td className="py-3 px-3 font-mono text-[#FF5A1F] dark:text-orange-300 whitespace-nowrap">
                              {row.triggerType}
                            </td>
                            <td className="py-3 px-3 text-slate-800 dark:text-slate-200">{row.summary}</td>
                            <td className="py-3 px-3 text-right font-mono tabular-nums text-sky-700 dark:text-sky-300">
                              {row.geminiCallsUsed}
                            </td>
                            <td className="py-3 pl-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                              {row.latencyMs} ms
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}
            </>
          )}
        </main>
      </div>

      <DispatchDialog
        open={sosDialogOpen}
        isSubmitting={dispatchingSos}
        onClose={() => setSosDialogOpen(false)}
        onSubmit={handleDispatchSos}
      />
    </div>
  );
}
