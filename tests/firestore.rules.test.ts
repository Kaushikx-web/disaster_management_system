import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { idRegex, VALIDATION_LIMITS } from '../src/schemas/swarm.ts';

describe('Firestore Security Rules & Blueprint Contract Audit', () => {
  const rulesText = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');

  it('enforces rules_version = 2 and global default-deny catch-all', () => {
    expect(rulesText).toContain("rules_version = '2';");
    expect(rulesText).toContain('match /{document=**} {\n      allow read, write: if false;\n    }');
  });

  it('matches ID regex and maxLength bounds verbatim with schemas and blueprint', () => {
    expect(rulesText).toContain(`id.size() <= ${VALIDATION_LIMITS.ID_MAX_LEN}`);
    expect(rulesText).toContain("id.matches('^[a-zA-Z0-9_\\\\-]+$')");
    expect(idRegex.test('inc_001-alpha')).toBe(true);
    expect(idRegex.test('bad/id')).toBe(false);
  });

  it('isolates PII under users/{userId}/private/{docId} and avoids blanket list reads', () => {
    expect(rulesText).toContain('match /private/{docId}');
    expect(rulesText).not.toMatch(/allow\s+list:\s*if\s+isSignedIn\(\)\s*;/);
    expect(rulesText).toContain('request.auth.token.email_verified == true');
  });

  it('locks COMPLETED incidents and makes audit_logs append-only', () => {
    expect(rulesText).toContain("existing().status != 'COMPLETED'");
    expect(rulesText).toContain('match /audit_logs/{auditId}');
    expect(rulesText).toContain('allow update: if false;');
  });
});
