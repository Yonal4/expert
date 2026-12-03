import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ENV_CONFIG } from '../config/env';
import type {
  AiConversationMessage,
  AuditEvent,
  AutomationWorkflowRunRecord,
  CalendarCaseLinkRecord,
  CaseRecord,
  DocumentRecord,
  EmailDraftRecord,
  EvaluationCase,
  HumanApprovalItem,
  IntegrationSettingsRecord,
  KnowledgeArticle,
  Membership,
  Organization,
  TaskRecord,
  TeamInvitation,
  User,
} from '../../shared/types';

export interface StoredUserRecord extends User {
  passwordHash: string;
}

export interface IntegrationConnectionRecord {
  id: string;
  orgId: string;
  providerId: string;
  status: 'connected' | 'reauthorization_required' | 'degraded' | 'revoked';
  grantedScopes: string[];
  connectedByUserId: string;
  connectedAt: string;
  externalAccountRef: string | null;
  lastSyncAt: string | null;
  lastSuccessfulSyncAt: string | null;
  lastErrorCode: string | null;
  lastErrorAt: string | null;
  updatedAt: string;
}

export interface IntegrationCredentialRecord {
  id: string;
  orgId: string;
  connectionId: string;
  providerId: string;
  encryptedAccessToken: string;
  encryptedRefreshToken: string | null;
  tokenExpiresAt: string | null;
  rotatedAt: string;
}

export interface IntegrationOAuthStateRecord {
  nonce: string;
  orgId: string;
  userId: string;
  providerId: string;
  expiresAt: string;
  consumedAt: string | null;
}

export interface IntegrationActivityRecord {
  id: string;
  orgId: string;
  connectionId: string | null;
  providerId: string;
  actorUserId: string | null;
  action: string;
  outcome: 'success' | 'error';
  summary: string;
  metadata?: Record<string, unknown>;
  createdAt: string;
}

interface DatabaseSchema {
  users: StoredUserRecord[];
  organizations: Organization[];
  memberships: Membership[];
  invitations: TeamInvitation[];
  cases: CaseRecord[];
  documents: DocumentRecord[];
  tasks: TaskRecord[];
  aiMessages: AiConversationMessage[];
  approvals: HumanApprovalItem[];
  knowledgeArticles: KnowledgeArticle[];
  evaluationCases: EvaluationCase[];
  auditEvents: AuditEvent[];
  integrationConnections: IntegrationConnectionRecord[];
  integrationCredentials: IntegrationCredentialRecord[];
  integrationOAuthStates: IntegrationOAuthStateRecord[];
  integrationActivityLogs: IntegrationActivityRecord[];
  integrationSettings: IntegrationSettingsRecord[];
  emailDrafts: EmailDraftRecord[];
  calendarCaseLinks: CalendarCaseLinkRecord[];
  automationWorkflowRuns: AutomationWorkflowRunRecord[];
}

const DB_FILE_PATH = path.join(ENV_CONFIG.dataDir, 'expertos-db.json');

function ensureStorageDirs(): void {
  if (!fs.existsSync(ENV_CONFIG.dataDir)) {
    fs.mkdirSync(ENV_CONFIG.dataDir, { recursive: true });
  }
  if (!fs.existsSync(ENV_CONFIG.uploadsDir)) {
    fs.mkdirSync(ENV_CONFIG.uploadsDir, { recursive: true });
  }
}

function emptyDatabase(): DatabaseSchema {
  return {
    users: [],
    organizations: [],
    memberships: [],
    invitations: [],
    cases: [],
    documents: [],
    tasks: [],
    aiMessages: [],
    approvals: [],
    knowledgeArticles: [],
    evaluationCases: [],
    auditEvents: [],
    integrationConnections: [],
    integrationCredentials: [],
    integrationOAuthStates: [],
    integrationActivityLogs: [],
    integrationSettings: [],
    emailDrafts: [],
    calendarCaseLinks: [],
    automationWorkflowRuns: [],
  };
}

let cachedDb: DatabaseSchema | null = null;

function loadDb(): DatabaseSchema {
  if (cachedDb) return cachedDb;
  ensureStorageDirs();
  if (!fs.existsSync(DB_FILE_PATH)) {
    cachedDb = emptyDatabase();
    saveDb(cachedDb);
    return cachedDb;
  }
  try {
    const raw = fs.readFileSync(DB_FILE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<DatabaseSchema>;
    cachedDb = {
      ...emptyDatabase(),
      ...parsed,
    };
    return cachedDb;
  } catch {
    cachedDb = emptyDatabase();
    return cachedDb;
  }
}

function saveDb(db: DatabaseSchema): void {
  ensureStorageDirs();
  const tempPath = `${DB_FILE_PATH}.${crypto.randomUUID()}.tmp`;
  fs.writeFileSync(tempPath, JSON.stringify(db, null, 2), 'utf8');
  fs.renameSync(tempPath, DB_FILE_PATH);
}

export function mutateDb<T>(fn: (db: DatabaseSchema) => T): T {
  const db = loadDb();
  const result = fn(db);
  saveDb(db);
  return result;
}

export function readDb(): DatabaseSchema {
  return loadDb();
}

export function sanitizePublicUser(record: StoredUserRecord): User {
  return {
    id: record.id,
    email: record.email,
    fullName: record.fullName,
    title: record.title,
    createdAt: record.createdAt,
  };
}

export function getUserById(userId: string): User | null {
  const db = loadDb();
  const found = db.users.find((u) => u.id === userId);
  return found ? sanitizePublicUser(found) : null;
}

export function getStoredUserByEmail(email: string): StoredUserRecord | null {
  const db = loadDb();
  const normalized = email.trim().toLowerCase();
  return db.users.find((u) => u.email.toLowerCase() === normalized) || null;
}

export function getMembership(orgId: string, userId: string): Membership | null {
  const db = loadDb();
  return db.memberships.find((m) => m.orgId === orgId && m.userId === userId) || null;
}

export function getUserOrganizations(userId: string): Array<{ organization: Organization; role: Membership['role'] }> {
  const db = loadDb();
  const userMemberships = db.memberships.filter((m) => m.userId === userId);
  const results: Array<{ organization: Organization; role: Membership['role'] }> = [];
  for (const m of userMemberships) {
    const org = db.organizations.find((o) => o.id === m.orgId);
    if (org) {
      results.push({ organization: org, role: m.role });
    }
  }
  return results;
}

export function recordAuditEvent(
  db: DatabaseSchema,
  event: Omit<AuditEvent, 'id' | 'createdAt'>
): AuditEvent {
  const fullEvent: AuditEvent = {
    ...event,
    id: `aud_${crypto.randomUUID()}`,
    createdAt: new Date().toISOString(),
  };
  db.auditEvents.unshift(fullEvent);
  if (db.auditEvents.length > 5000) {
    db.auditEvents.length = 5000;
  }
  return fullEvent;
}

export function saveUploadedFile(orgId: string, originalFileName: string, buffer: Buffer): string {
  ensureStorageDirs();
  const safeOrg = orgId.replace(/[^a-zA-Z0-9_-]/g, '');
  const orgUploadDir = path.resolve(ENV_CONFIG.uploadsDir, safeOrg);
  if (!orgUploadDir.startsWith(ENV_CONFIG.uploadsDir + path.sep)) {
    throw new Error('Invalid organization upload path.');
  }
  if (!fs.existsSync(orgUploadDir)) {
    fs.mkdirSync(orgUploadDir, { recursive: true });
  }
  const ext = path.extname(originalFileName).replace(/[^a-zA-Z0-9.]/g, '').slice(0, 12);
  const storageFileName = `${safeOrg}/${crypto.randomUUID()}${ext}`;
  const resolvedTarget = path.resolve(ENV_CONFIG.uploadsDir, storageFileName);
  if (!resolvedTarget.startsWith(ENV_CONFIG.uploadsDir + path.sep)) {
    throw new Error('Invalid storage file path.');
  }
  fs.writeFileSync(resolvedTarget, buffer);
  return storageFileName;
}

export function readUploadedFile(storageFileName: string): Buffer {
  ensureStorageDirs();
  const resolvedTarget = path.resolve(ENV_CONFIG.uploadsDir, storageFileName);
  if (!resolvedTarget.startsWith(ENV_CONFIG.uploadsDir + path.sep)) {
    throw new Error('Access outside uploads directory is forbidden.');
  }
  if (!fs.existsSync(resolvedTarget)) {
    throw new Error('Stored document binary not found.');
  }
  return fs.readFileSync(resolvedTarget);
}
