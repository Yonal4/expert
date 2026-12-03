import type { CommonIntelligenceResponse } from './intelligenceContract';

export type IndustryId = 'trade' | 'claims' | 'medical' | 'finance';

export type OrgRole = 'admin' | 'supervisor' | 'specialist' | 'operator';

export type CaseStatus =
  | 'intake'
  | 'in_review'
  | 'exception_flagged'
  | 'awaiting_approval'
  | 'approved'
  | 'closed';

export type PriorityLevel = 'low' | 'medium' | 'high' | 'critical';

export type DocumentKind = 'pdf' | 'image' | 'spreadsheet' | 'text';

export type ExtractionStatus = 'pending' | 'extracting' | 'extracted' | 'failed';

export type ValidationSeverity = 'pass' | 'warning' | 'fail';

export type TaskStatus = 'todo' | 'in_progress' | 'blocked' | 'completed';

export type ApprovalStatus =
  | 'pending'
  | 'approved'
  | 'approved_with_edits'
  | 'rejected';

export type ConfidenceLevel = 'high' | 'moderate' | 'low';

export type BillingPlanId = 'pilot' | 'team' | 'enterprise';

export interface User {
  id: string;
  email: string;
  fullName: string;
  title: string;
  createdAt: string;
}

export interface Organization {
  id: string;
  name: string;
  legalCountry: string;
  primaryIndustry: IndustryId;
  enabledIndustries: IndustryId[];
  plan: BillingPlanId;
  retentionDays: number;
  noCrossCustomerLearning: boolean;
  createdAt: string;
  createdByUserId: string;
}

export interface Membership {
  id: string;
  orgId: string;
  userId: string;
  role: OrgRole;
  joinedAt: string;
}

export interface TeamMemberView {
  membershipId: string;
  userId: string;
  email: string;
  fullName: string;
  title: string;
  role: OrgRole;
  joinedAt: string;
}

export interface TeamInvitation {
  id: string;
  orgId: string;
  email: string;
  role: OrgRole;
  token: string;
  invitedByUserId: string;
  invitedByName: string;
  status: 'pending' | 'accepted' | 'revoked';
  createdAt: string;
  expiresAt: string;
}

export interface ExtractedFact {
  id: string;
  fieldKey: string;
  fieldLabel: string;
  value: string;
  numericValue?: number;
  unit?: string;
  sourceDocumentId: string;
  sourceDocumentName: string;
  sourceLocation: string;
  confidence: ConfidenceLevel;
}

export interface DocumentHistoryEntry {
  id: string;
  timestamp: string;
  actorName: string;
  action: string;
  detail: string;
}

export interface DocumentRecord {
  id: string;
  orgId: string;
  caseId: string | null;
  industry: IndustryId;
  fileName: string;
  mimeType: string;
  kind: DocumentKind;
  sizeBytes: number;
  classification: string;
  extractionStatus: ExtractionStatus;
  extractionError?: string;
  summary?: string;
  extractedFacts: ExtractedFact[];
  storageFileName: string;
  uploadedByUserId: string;
  uploadedByName: string;
  uploadedAt: string;
  history: DocumentHistoryEntry[];
}

export interface DeterministicValidationResult {
  id: string;
  ruleId: string;
  ruleTitle: string;
  category: 'arithmetic' | 'cross_document' | 'completeness' | 'compliance_check';
  severity: ValidationSeverity;
  message: string;
  details: string;
  sourceEvidence: string[];
  evaluatedAt: string;
}

export interface CaseRecord {
  id: string;
  orgId: string;
  referenceCode: string;
  title: string;
  industry: IndustryId;
  workflowType: string;
  status: CaseStatus;
  priority: PriorityLevel;
  assignedUserId: string | null;
  assignedUserName: string | null;
  dueDate: string | null;
  counterpartyName: string;
  jurisdiction: string;
  summary: string;
  isSyntheticEvaluation: boolean;
  validationResults: DeterministicValidationResult[];
  createdByUserId: string;
  createdAt: string;
  updatedAt: string;
}

export interface TaskRecord {
  id: string;
  orgId: string;
  caseId: string | null;
  caseReferenceCode: string | null;
  industry: IndustryId;
  title: string;
  description: string;
  status: TaskStatus;
  priority: PriorityLevel;
  assignedUserId: string | null;
  assignedUserName: string | null;
  dueDate: string | null;
  associatedDocumentIds: string[];
  aiRecommendation: string | null;
  requiresHumanApproval: boolean;
  createdByUserId: string;
  createdAt: string;
  updatedAt: string;
}

export interface EvidenceReference {
  sourceType: 'document' | 'knowledge' | 'validation_rule';
  sourceId: string;
  title: string;
  location: string;
  excerpt: string;
}

export interface AiConversationMessage {
  id: string;
  orgId: string;
  caseId: string;
  role: 'user' | 'expert_ai';
  authorName: string;
  content: string;
  createdAt: string;
  confidence?: ConfidenceLevel;
  uncertaintyNote?: string;
  evidenceReferences?: EvidenceReference[];
  recommendedActions?: string[];
  requiresHumanReview?: boolean;
  regulatedBoundaryNotice?: string;
  modelUsed?: string;
  structuredOutput?: CommonIntelligenceResponse;
}

export interface HumanApprovalItem {
  id: string;
  orgId: string;
  caseId: string;
  caseReferenceCode: string;
  caseTitle: string;
  industry: IndustryId;
  actionType: string;
  regulatedDomainBoundary: string;
  requestedByUserId: string;
  requestedByName: string;
  requestedAt: string;
  aiSummary: string;
  proposedResolution: string;
  confidence: ConfidenceLevel;
  evidenceCitations: string[];
  validationSnapshot: DeterministicValidationResult[];
  status: ApprovalStatus;
  reviewedByUserId: string | null;
  reviewedByName: string | null;
  reviewedByRole: OrgRole | null;
  reviewedAt: string | null;
  decisionRationale: string | null;
  correctedResolution: string | null;
}

export interface KnowledgeArticle {
  id: string;
  orgId: string;
  industry: IndustryId;
  title: string;
  category: 'sop' | 'policy_reference' | 'jurisdiction_rule' | 'checklist';
  jurisdiction: string;
  version: string;
  status: 'draft' | 'approved' | 'archived';
  content: string;
  sourceReference: string;
  approvedByName: string | null;
  updatedAt: string;
}

export interface EvaluationCase {
  id: string;
  orgId: string;
  industry: IndustryId;
  sourceApprovalId: string;
  scenarioTitle: string;
  expectedOutcome: string;
  aiOriginalProposal: string;
  humanCorrection: string;
  reviewerReason: string;
  status: 'active_regression' | 'verified';
  createdAt: string;
}

export interface AuditEvent {
  id: string;
  orgId: string;
  caseId: string | null;
  actorUserId: string;
  actorName: string;
  actorRole: OrgRole | 'system';
  eventType: string;
  summary: string;
  metadata?: Record<string, string | number | boolean>;
  createdAt: string;
}

export interface IntegrationStatusItem {
  id: string;
  name: string;
  category: 'ai_runtime' | 'database' | 'storage' | 'identity' | 'billing' | 'communications' | 'industry_connector';
  status: 'active' | 'not_configured';
  requiredEnvVars: string[];
  description: string;
  currentMode: string;
}

export interface AnalyticsSummary {
  totalCases: number;
  activeCases: number;
  completedCases: number;
  pendingApprovals: number;
  totalDocuments: number;
  extractedDocuments: number;
  totalTasks: number;
  overdueTasks: number;
  validationPassRate: number | null;
  escalationRate: number | null;
  overrideRate: number | null;
  evaluationCaseCount: number;
  byIndustry: Array<{
    industry: IndustryId;
    caseCount: number;
    pendingApprovals: number;
    flaggedValidations: number;
  }>;
  recentAuditEvents: AuditEvent[];
}

export interface AuthSessionPayload {
  token: string;
  user: User;
  organizations: Array<{
    organization: Organization;
    role: OrgRole;
  }>;
}

export type SyncFrequency = 'manual' | '15m' | 'hourly' | 'daily';

export interface IntegrationWorkflowSettings {
  caseUpdateEmailDraft: boolean;
  missingDocumentRequest: boolean;
  calendarDeadlineReminders: boolean;
  meetingCaseLinking: boolean;
}

export interface IntegrationSettingsRecord {
  id: string;
  orgId: string;
  providerId: string;
  syncFrequency: SyncFrequency;
  defaultTimezone: string;
  workflows: IntegrationWorkflowSettings;
  updatedByUserId: string;
  updatedAt: string;
}

export type EmailDraftCategory =
  | 'case_update'
  | 'document_request'
  | 'reminder'
  | 'status_update'
  | 'general';

export type EmailDraftStatus =
  | 'draft'
  | 'awaiting_approval'
  | 'approved'
  | 'sent'
  | 'failed'
  | 'cancelled';

export interface EmailDraftRecord {
  id: string;
  orgId: string;
  providerId: 'gmail';
  caseId: string | null;
  caseReferenceCode: string | null;
  workflowRunId: string | null;
  category: EmailDraftCategory;
  recipientEmail: string;
  recipientName: string;
  subject: string;
  body: string;
  aiGenerated: boolean;
  aiModelUsed: string | null;
  aiRationale: string | null;
  status: EmailDraftStatus;
  createdByUserId: string;
  createdByName: string;
  approvedByUserId: string | null;
  approvedByName: string | null;
  approvedAt: string | null;
  approvalNotes: string | null;
  sentAt: string | null;
  gmailMessageId: string | null;
  gmailThreadId: string | null;
  deliveryStatus: 'pending' | 'sent' | 'failed' | null;
  errorMessage: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CalendarCaseLinkRecord {
  id: string;
  orgId: string;
  providerId: 'google-calendar';
  externalEventId: string;
  eventSummary: string;
  eventStartIso: string;
  caseId: string | null;
  caseReferenceCode: string | null;
  taskId: string | null;
  reminderTaskId: string | null;
  linkedByUserId: string;
  linkedAt: string;
}

export interface CalendarEventView {
  id: string;
  summary: string;
  description: string;
  location: string;
  startIso: string;
  endIso: string;
  allDay: boolean;
  timeZone: string;
  htmlLink: string | null;
  status: string;
  attendeesCount: number;
  bucket: 'overdue' | 'today' | 'upcoming';
  linkedCaseId: string | null;
  linkedCaseReferenceCode: string | null;
  linkedTaskId: string | null;
  reminderTaskId: string | null;
}

export type AutomationTriggerType =
  | 'case_update'
  | 'missing_document'
  | 'upcoming_deadline'
  | 'calendar_meeting';

export interface AutomationWorkflowRunRecord {
  id: string;
  orgId: string;
  triggerType: AutomationTriggerType;
  status: 'awaiting_approval' | 'completed' | 'dismissed' | 'failed';
  title: string;
  summary: string;
  caseId: string | null;
  caseReferenceCode: string | null;
  taskId: string | null;
  emailDraftId: string | null;
  externalEventId: string | null;
  aiGenerated: boolean;
  createdByUserId: string;
  createdByName: string;
  resolvedByUserId: string | null;
  resolvedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface IntegrationOverviewSummary {
  timeZone: string;
  calendarConnected: boolean;
  calendarWriteAuthorized: boolean;
  calendarError?: string | null;
  gmailConnected: boolean;
  gmailSendAuthorized: boolean;
  gmailReadBodyAuthorized: boolean;
  todaySchedule: Array<{
    id: string;
    source: 'calendar' | 'task' | 'case';
    title: string;
    subtitle: string;
    startIso: string;
    endIso?: string;
    htmlLink?: string | null;
    caseId: string | null;
    caseReferenceCode: string | null;
    taskId?: string | null;
    externalEventId?: string | null;
    status: 'today' | 'overdue' | 'upcoming';
  }>;
  upcomingDeadlines: Array<{
    id: string;
    source: 'case' | 'task' | 'calendar';
    title: string;
    subtitle: string;
    dueDate: string;
    status: 'overdue' | 'due_today' | 'upcoming';
    priority?: PriorityLevel;
    caseId: string | null;
    caseReferenceCode: string | null;
    taskId?: string | null;
    externalEventId?: string | null;
  }>;
  emailsAwaitingApproval: EmailDraftRecord[];
  pendingAutomationApprovals: AutomationWorkflowRunRecord[];
  recentIntegrationActivity: Array<{
    id: string;
    providerId: string;
    action: string;
    outcome: 'success' | 'error';
    summary: string;
    createdAt: string;
  }>;
}

