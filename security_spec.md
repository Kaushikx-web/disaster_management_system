# AegisGrid Security Specification (Phase 0 TDD)

## 1. Data Invariants

1. **Identity Integrity & Ownership**: Every operational document (`depots`, `incidents`, `hazards`, `audit_logs`) must carry an immutable `ownerId` matching `request.auth.uid` on creation and never reassigned on update.
2. **PII Isolation**: Operator email addresses reside exclusively under `users/{userId}/private/info`, readable and writable only by the owning user (`isOwner(userId)`) or a verified admin (`isAdmin()`).
3. **Strict Role-Tiered Updates**:
   - Users cannot self-assign administrative privileges (`admins/{uid}` is read-only from client SDKs; only the bootstrapped verified admin email `giri.koushik0401@gmail.com` holds admin override).
   - Operators with `role == 'driver'` can only update `acknowledgedByDriver`, `status`, and `updatedAt` on `incidents/{incidentId}`.
   - Operators with `role == 'supplier'` can only update stock quantities (`water_liters`, `medical_kits`, `generators`, `dry_rations`), `operationalStatus`, and `updatedAt` on `depots/{depotId}`.
4. **Terminal State Locking**: Once an incident reaches `status == 'COMPLETED'`, no non-admin client write may mutate or delete it.
5. **Immutable Audit Trail**: `audit_logs/{auditId}` records are append-only (`allow create`, never `update` or `delete` by non-admins).
6. **Temporal Integrity**: All `createdAt` and `updatedAt` timestamps must equal `request.time`.
7. **Path & Volumetric Hardening**: Document IDs must match `^[a-zA-Z0-9_\\-]+$` and stay `<= 128` characters; all strings enforce `.size()` bounds.

## 2. The "Dirty Dozen" Malicious Payloads

1. **Unauthenticated Read/Write**: Anonymous caller attempts `get` or `create` on `/incidents/inc_1`. Expected: `PERMISSION_DENIED`.
2. **Unverified Email Write**: Authenticated user with `email_verified: false` attempts to create `/incidents/inc_1`. Expected: `PERMISSION_DENIED`.
3. **Identity Spoofing on Create**: User `uid_a` creates `/incidents/inc_1` with `ownerId: "uid_b"`. Expected: `PERMISSION_DENIED`.
4. **Shadow Field Injection ("Ghost Field")**: User `uid_a` creates `/users/uid_a` including an undeclared field `isAdmin: true`. Expected: `PERMISSION_DENIED`.
5. **Admin Privilege Escalation**: User `uid_a` writes `/admins/uid_a` to promote themselves. Expected: `PERMISSION_DENIED`.
6. **Email Spoofing Without Verification**: Attacker sets token email to admin email with `email_verified: false` to read `/users/uid_b/private/info`. Expected: `PERMISSION_DENIED`.
7. **PII Cross-User Read**: User `uid_a` attempts `get` on `/users/uid_b/private/info`. Expected: `PERMISSION_DENIED`.
8. **Blanket List Query Scraping**: User `uid_a` queries `/incidents` without filtering `where('ownerId', '==', 'uid_a')`. Expected: `PERMISSION_DENIED`.
9. **ID Poisoning**: Caller attempts to create `/incidents/` with a 500-character ID or invalid characters (`../etc/passwd`). Expected: `PERMISSION_DENIED`.
10. **Terminal State Tampering**: Non-admin attempts to update an incident whose `existing().status == 'COMPLETED'` back to `'DISPATCHED'`. Expected: `PERMISSION_DENIED`.
11. **Audit Log Mutation**: Non-admin attempts `update` or `delete` on `/audit_logs/aud_1`. Expected: `PERMISSION_DENIED`.
12. **Client Timestamp Forgery**: Caller submits `createdAt: new Date('2020-01-01')` instead of `serverTimestamp()` (`request.time`). Expected: `PERMISSION_DENIED`.
