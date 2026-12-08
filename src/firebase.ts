import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  getDocFromServer,
  getFirestore,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';
import {
  VALIDATION_LIMITS,
  type DispatchAuditRow,
  type HazardEvent,
  type ReliefIncident,
  type UserRole,
  type WarehouseDepot,
} from './schemas/swarm.ts';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

/**
 * Startup connectivity validation required by Firebase integration rules.
 */
export async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testConnection();

export async function signInWithGoogle(): Promise<User> {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const result = await signInWithPopup(auth, provider);
  return result.user;
}

export async function signOutOperator(): Promise<void> {
  await signOut(auth);
}

function clampStr(value: string, maxLen: number): string {
  return value.trim().slice(0, maxLen) || 'N/A';
}

function sanitizeId(value: string): string {
  const cleaned = value.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, VALIDATION_LIMITS.ID_MAX_LEN);
  return cleaned || `id_${Date.now()}`;
}

/**
 * Creates or loads the signed-in operator's profile and PII-isolated email document.
 */
export async function ensureOperatorProfile(user: User): Promise<UserRole> {
  const uid = sanitizeId(user.uid);
  const userRef = doc(db, 'users', uid);
  const privateRef = doc(db, 'users', uid, 'private', 'info');

  try {
    const snap = await getDoc(userRef);
    if (!snap.exists()) {
      await setDoc(userRef, {
        uid,
        displayName: clampStr(user.displayName || 'Field Operator', VALIDATION_LIMITS.NAME_MAX_LEN),
        role: 'dispatcher',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    if (user.email) {
      await setDoc(
        privateRef,
        {
          uid,
          email: clampStr(user.email, 200),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    }
    const refreshed = snap.exists() ? snap.data() : { role: 'dispatcher' };
    return (refreshed?.role as UserRole) || 'dispatcher';
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${uid}`);
  }
}

export async function updateOperatorRole(user: User, role: UserRole): Promise<void> {
  const uid = sanitizeId(user.uid);
  const userRef = doc(db, 'users', uid);
  try {
    await updateDoc(userRef, {
      role,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}`);
  }
}

/**
 * Syncs an initial operational grid snapshot (<= 10 docs) on explicit user click.
 */
export async function syncRegionalGridToFirestore(
  uid: string,
  depots: WarehouseDepot[],
  incidents: ReliefIncident[],
  auditLogs: DispatchAuditRow[]
): Promise<void> {
  const safeUid = sanitizeId(uid);
  const batch = writeBatch(db);

  try {
    for (const d of depots.slice(0, 4)) {
      const id = sanitizeId(d.id);
      batch.set(doc(db, 'depots', id), {
        id,
        ownerId: safeUid,
        name: clampStr(d.name, VALIDATION_LIMITS.NAME_MAX_LEN),
        region: clampStr(d.region, 80),
        operationalStatus: d.operationalStatus,
        lat: d.location.lat,
        lng: d.location.lng,
        water_liters: Math.max(0, Math.round(d.stock.water_liters)),
        medical_kits: Math.max(0, Math.round(d.stock.medical_kits)),
        generators: Math.max(0, Math.round(d.stock.generators)),
        dry_rations: Math.max(0, Math.round(d.stock.dry_rations)),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    for (const inc of incidents.slice(0, 4)) {
      const id = sanitizeId(inc.id);
      batch.set(doc(db, 'incidents', id), {
        id,
        ownerId: safeUid,
        code: clampStr(inc.code, 32),
        shelterName: clampStr(inc.shelterName, VALIDATION_LIMITS.NAME_MAX_LEN),
        category: inc.category,
        quantity: Math.max(1, Math.round(inc.quantity)),
        priority: inc.priority,
        status: inc.status,
        assignedTruckId: sanitizeId(inc.assignedTruckId),
        etaMinutes: Number(inc.routeDecision?.etaMinutes ?? 30),
        isSplitOrder: Boolean(inc.allocation?.isSplitOrder),
        acknowledgedByDriver: Boolean(inc.manifest?.acknowledgedByDriver),
        summary: clampStr(
          inc.routeDecision?.decisionRationale || inc.allocation?.rationale || 'Active relief dispatch',
          VALIDATION_LIMITS.SUMMARY_MAX_LEN
        ),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    for (const log of auditLogs.slice(0, 2)) {
      const auditId = sanitizeId(log.auditId);
      batch.set(doc(db, 'audit_logs', auditId), {
        auditId,
        ownerId: safeUid,
        incidentId: sanitizeId(log.incidentId),
        truckId: sanitizeId(log.truckId),
        triggerType: log.triggerType,
        summary: clampStr(log.summary, VALIDATION_LIMITS.SUMMARY_MAX_LEN),
        geminiCallsUsed: Math.max(0, Math.min(10, log.geminiCallsUsed)),
        latencyMs: Math.max(0, Math.min(120000, log.latencyMs)),
        createdAt: serverTimestamp(),
      });
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'batch_sync');
  }
}

export async function persistSwarmEventToFirestore(params: {
  uid: string;
  incident?: ReliefIncident;
  hazard?: HazardEvent;
  auditRow?: DispatchAuditRow;
}): Promise<void> {
  const safeUid = sanitizeId(params.uid);

  if (params.incident) {
    const inc = params.incident;
    const id = sanitizeId(inc.id);
    try {
      await setDoc(
        doc(db, 'incidents', id),
        {
          id,
          ownerId: safeUid,
          code: clampStr(inc.code, 32),
          shelterName: clampStr(inc.shelterName, VALIDATION_LIMITS.NAME_MAX_LEN),
          category: inc.category,
          quantity: Math.max(1, Math.round(inc.quantity)),
          priority: inc.priority,
          status: inc.status,
          assignedTruckId: sanitizeId(inc.assignedTruckId),
          etaMinutes: Number(inc.routeDecision?.etaMinutes ?? 30),
          isSplitOrder: Boolean(inc.allocation?.isSplitOrder),
          acknowledgedByDriver: Boolean(inc.manifest?.acknowledgedByDriver),
          summary: clampStr(
            inc.routeDecision?.decisionRationale || inc.allocation?.rationale || 'Dispatched',
            VALIDATION_LIMITS.SUMMARY_MAX_LEN
          ),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `incidents/${id}`);
    }
  }

  if (params.hazard) {
    const haz = params.hazard;
    const id = sanitizeId(haz.id);
    try {
      await setDoc(doc(db, 'hazards', id), {
        id,
        ownerId: safeUid,
        eventType: haz.eventType,
        severity: haz.severity,
        title: clampStr(haz.title, VALIDATION_LIMITS.NAME_MAX_LEN),
        areaName: clampStr(haz.areaName, VALIDATION_LIMITS.NAME_MAX_LEN),
        description: clampStr(haz.description, VALIDATION_LIMITS.SUMMARY_MAX_LEN),
        sourceName: clampStr(haz.sourceName, VALIDATION_LIMITS.NAME_MAX_LEN),
        sourceUri: clampStr(haz.sourceUri, VALIDATION_LIMITS.URI_MAX_LEN),
        isSimulated: Boolean(haz.isSimulated),
        createdAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `hazards/${id}`);
    }
  }

  if (params.auditRow) {
    const row = params.auditRow;
    const auditId = sanitizeId(row.auditId);
    try {
      await setDoc(doc(db, 'audit_logs', auditId), {
        auditId,
        ownerId: safeUid,
        incidentId: sanitizeId(row.incidentId),
        truckId: sanitizeId(row.truckId),
        triggerType: row.triggerType,
        summary: clampStr(row.summary, VALIDATION_LIMITS.SUMMARY_MAX_LEN),
        geminiCallsUsed: Math.max(0, Math.min(10, row.geminiCallsUsed)),
        latencyMs: Math.max(0, Math.min(120000, row.latencyMs)),
        createdAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `audit_logs/${auditId}`);
    }
  }
}
