import type {
  AiConversationMessage,
  AnalyticsSummary,
  AuthSessionPayload,
  AutomationTriggerType,
  AutomationWorkflowRunRecord,
  BillingPlanId,
  CalendarCaseLinkRecord,
  CalendarEventView,
  CaseRecord,
  CaseStatus,
  DocumentRecord,
  EmailDraftCategory,
  EmailDraftRecord,
  EvaluationCase,
  HumanApprovalItem,
  IndustryId,
  IntegrationOverviewSummary,
  IntegrationSettingsRecord,
  IntegrationStatusItem,
  KnowledgeArticle,
  Organization,
  OrgRole,
  PriorityLevel,
  TaskRecord,
  TaskStatus,
  TeamInvitation,
  TeamMemberView,
  User,
} from '../../shared/types';

export class ApiError extends Error {
  status: number;
  code?: string;
  requiredScope?: string;
  constructor(message: string, status: number, code?: string, requiredScope?: string) {
    super(message);
    this.status = status;
    this.code = code;
    this.requiredScope = requiredScope;
  }
}

class ApiClient {
  // Held strictly in JS memory (never persisted to localStorage/sessionStorage)
  private token: string | null = null;
  private activeOrgId: string | null = null;

  setToken(token: string | null) {
    this.token = token;
  }

  setActiveOrgId(orgId: string | null) {
    this.activeOrgId = orgId;
  }

  private async request<T>(path: string, options: RequestInit = {}): Promise<T> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(options.headers as Record<string, string> | undefined),
    };

    if (this.token) {
      headers['Authorization'] = `Bearer ${this.token}`;
    }
    if (this.activeOrgId) {
      headers['x-org-id'] = this.activeOrgId;
    }

    const res = await fetch(`/api${path}`, {
      ...options,
      headers,
    });

    const data = await res.json().catch(() => ({})) as {
      error?: string;
      code?: string;
      requiredScope?: string;
    };
    if (!res.ok) {
      throw new ApiError(
        data.error || `Request failed (${res.status})`,
        res.status,
        data.code,
        data.requiredScope
      );
    }
    return data as T;
  }

  async register(payload: {
    fullName: string;
    email: string;
    password: string;
    title: string;
  }): Promise<AuthSessionPayload> {
    return this.request<AuthSessionPayload>('/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async login(payload: { email: string; password: string }): Promise<AuthSessionPayload> {
    return this.request<AuthSessionPayload>('/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async getMe(): Promise<{
    user: User;
    organizations: Array<{ organization: Organization; role: OrgRole }>;
  }> {
    return this.request('/auth/me');
  }

  async createOrganization(payload: {
    name: string;
    legalCountry: string;
    primaryIndustry: IndustryId;
    enabledIndustries: IndustryId[];
    plan: BillingPlanId;
  }): Promise<{
    organization: Organization;
    role: OrgRole;
    organizations: Array<{ organization: Organization; role: OrgRole }>;
  }> {
    return this.request('/orgs', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async acceptInvitation(token: string): Promise<{
    organization: Organization;
    role: OrgRole;
    organizations: Array<{ organization: Organization; role: OrgRole }>;
  }> {
    return this.request('/orgs/invitations/accept', {
      method: 'POST',
      body: JSON.stringify({ token }),
    });
  }

  async updateOrganization(payload: {
    name?: string;
    legalCountry?: string;
    enabledIndustries?: IndustryId[];
    plan?: BillingPlanId;
    retentionDays?: number;
  }): Promise<{
    organization: Organization;
    organizations: Array<{ organization: Organization; role: OrgRole }>;
  }> {
    return this.request('/orgs/current', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  }

  async getTeam(): Promise<{ members: TeamMemberView[]; invitations: TeamInvitation[] }> {
    return this.request('/orgs/current/team');
  }

  async inviteMember(email: string, role: OrgRole): Promise<{ invitation: TeamInvitation }> {
    return this.request('/orgs/current/invitations', {
      method: 'POST',
      body: JSON.stringify({ email, role }),
    });
  }

  async updateMemberRole(membershipId: string, role: OrgRole): Promise<void> {
    await this.request(`/orgs/current/members/${membershipId}`, {
      method: 'PATCH',
      body: JSON.stringify({ role }),
    });
  }

  async getCases(industry?: IndustryId): Promise<{ cases: CaseRecord[] }> {
    const query = industry ? `?industry=${encodeURIComponent(industry)}` : '';
    return this.request(`/cases${query}`);
  }

  async createCase(payload: {
    title: string;
    industry: IndustryId;
    workflowType: string;
    priority: PriorityLevel;
    dueDate?: string;
    counterpartyName: string;
    jurisdiction: string;
    summary: string;
    assignedUserId?: string | null;
  }): Promise<{ caseRecord: CaseRecord }> {
    return this.request('/cases', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async getCaseDetail(caseId: string): Promise<{
    caseRecord: CaseRecord;
    documents: DocumentRecord[];
    tasks: TaskRecord[];
    approvals: HumanApprovalItem[];
    messages: AiConversationMessage[];
  }> {
    return this.request(`/cases/${caseId}`);
  }

  async updateCase(
    caseId: string,
    payload: {
      status?: CaseStatus;
      priority?: PriorityLevel;
      assignedUserId?: string | null;
      summary?: string;
      dueDate?: string | null;
    }
  ): Promise<{ caseRecord: CaseRecord }> {
    return this.request(`/cases/${caseId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  }

  async validateCase(caseId: string): Promise<{ caseRecord: CaseRecord }> {
    return this.request(`/cases/${caseId}/validate`, { method: 'POST' });
  }

  async getDocuments(): Promise<{ documents: DocumentRecord[] }> {
    return this.request('/documents');
  }

  async uploadDocument(payload: {
    fileName: string;
    mimeType: string;
    contentBase64: string;
    industry: IndustryId;
    caseId?: string | null;
    classification?: string;
    autoExtract?: boolean;
  }): Promise<{ document: DocumentRecord; extractionWarning?: string }> {
    return this.request('/documents', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async extractDocument(
    docId: string
  ): Promise<{ document: DocumentRecord; caseRecord: CaseRecord | null }> {
    return this.request(`/documents/${docId}/extract`, { method: 'POST' });
  }

  async fetchDocumentBlobUrl(docId: string): Promise<{ url: string; textPreview?: string }> {
    const headers: Record<string, string> = {};
    if (this.token) headers['Authorization'] = `Bearer ${this.token}`;
    if (this.activeOrgId) headers['x-org-id'] = this.activeOrgId;

    const res = await fetch(`/api/documents/${docId}/content`, { headers });
    if (!res.ok) {
      throw new Error(`Unable to load document binary (${res.status}).`);
    }
    const contentType = res.headers.get('content-type') || '';
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    let textPreview: string | undefined;
    if (
      contentType.startsWith('text/') ||
      contentType.includes('csv') ||
      contentType.includes('json')
    ) {
      textPreview = await blob.text();
    }
    return { url, textPreview };
  }

  async getTasks(): Promise<{ tasks: TaskRecord[] }> {
    return this.request('/tasks');
  }

  async createTask(payload: {
    caseId?: string | null;
    industry: IndustryId;
    title: string;
    description: string;
    priority: PriorityLevel;
    assignedUserId?: string | null;
    dueDate?: string | null;
    associatedDocumentIds?: string[];
    aiRecommendation?: string | null;
    requiresHumanApproval?: boolean;
  }): Promise<{ task: TaskRecord }> {
    return this.request('/tasks', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async updateTask(
    taskId: string,
    payload: {
      status?: TaskStatus;
      priority?: PriorityLevel;
      assignedUserId?: string | null;
      dueDate?: string | null;
    }
  ): Promise<{ task: TaskRecord }> {
    return this.request(`/tasks/${taskId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  }

  async getAiMessages(caseId: string): Promise<{ messages: AiConversationMessage[] }> {
    return this.request(`/ai/messages/${caseId}`);
  }

  async sendAiMessage(
    caseId: string,
    prompt: string
  ): Promise<{ userMessage: AiConversationMessage; assistantMessage: AiConversationMessage }> {
    return this.request('/ai/chat', {
      method: 'POST',
      body: JSON.stringify({ caseId, prompt }),
    });
  }

  async getApprovals(): Promise<{ approvals: HumanApprovalItem[] }> {
    return this.request('/approvals');
  }

  async requestApproval(payload: {
    caseId: string;
    actionType: string;
    aiSummary: string;
    proposedResolution: string;
    confidence: 'high' | 'moderate' | 'low';
    evidenceCitations: string[];
  }): Promise<{ approval: HumanApprovalItem }> {
    return this.request('/approvals', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async decideApproval(
    approvalId: string,
    payload: {
      decision: 'approved' | 'approved_with_edits' | 'rejected';
      rationale: string;
      correctedResolution?: string;
    }
  ): Promise<{ approval: HumanApprovalItem; createdEvaluation: EvaluationCase | null }> {
    return this.request(`/approvals/${approvalId}/decide`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async getKnowledge(): Promise<{
    articles: KnowledgeArticle[];
    evaluations: EvaluationCase[];
  }> {
    return this.request('/knowledge');
  }

  async createKnowledgeArticle(payload: {
    industry: IndustryId;
    title: string;
    category: KnowledgeArticle['category'];
    jurisdiction: string;
    content: string;
    sourceReference: string;
    status: KnowledgeArticle['status'];
  }): Promise<{ article: KnowledgeArticle }> {
    return this.request('/knowledge', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async updateKnowledgeStatus(
    articleId: string,
    status: KnowledgeArticle['status']
  ): Promise<{ article: KnowledgeArticle }> {
    return this.request(`/knowledge/${articleId}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
  }

  async importSyntheticPack(): Promise<{
    importedCases: number;
    importedDocuments: number;
    importedArticles: number;
  }> {
    return this.request('/knowledge/synthetic-pack', { method: 'POST' });
  }

  async getAnalytics(): Promise<{ analytics: AnalyticsSummary }> {
    return this.request('/analytics');
  }

  async getIntegrationStatuses(): Promise<{ integrations: IntegrationStatusItem[] }> {
    return this.request('/integrations/status');
  }

  async getIntegrations(): Promise<{
    integrations: Array<Record<string, any>>;
    connections: Array<Record<string, any>>;
    activity: Array<Record<string, any>>;
  }> {
    return this.request('/integrations');
  }

  async requestIntegrationConnection(
    providerId: string,
    input: { scopes: string[]; reason: string; storeDomain?: string }
  ): Promise<Record<string, any>> {
    return this.request(`/integrations/${encodeURIComponent(providerId)}/connect`, {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  async verifyIntegrationAccount(providerId: string): Promise<Record<string, any>> {
    return this.request(`/integrations/${encodeURIComponent(providerId)}/account`);
  }

  async previewIntegrationResources(providerId: string): Promise<{
    resources: Array<Record<string, any>>;
    contentIncluded: boolean;
    storedInExpertos: boolean;
  }> {
    return this.request(`/integrations/${encodeURIComponent(providerId)}/resources`);
  }

  async previewGmailMessages(): Promise<{
    messages: Array<{ id: string; from: string; subject: string; date: string }>;
    contentIncluded: boolean;
    storedInExpertos: boolean;
  }> {
    return this.request('/integrations/gmail/messages');
  }

  async disconnectIntegration(providerId: string): Promise<Record<string, any>> {
    return this.request(`/integrations/${encodeURIComponent(providerId)}`, {
      method: 'DELETE',
    });
  }

  async getIntegrationOverviewSummary(timeZone?: string): Promise<IntegrationOverviewSummary> {
    const q = timeZone ? `?tz=${encodeURIComponent(timeZone)}` : '';
    return this.request(`/integrations/overview-summary${q}`);
  }

  async getIntegrationManage(providerId: string): Promise<{
    provider: Record<string, any>;
    connection: {
      id: string;
      status: string;
      externalAccountRef: string | null;
      connectedAt: string;
      lastSyncAt: string | null;
      lastSuccessfulSyncAt: string | null;
      lastErrorCode: string | null;
      lastErrorAt: string | null;
      connectedByMe: boolean;
    } | null;
    settings: IntegrationSettingsRecord;
    capabilities: {
      grantedScopes: string[];
      gmailReadBodyAuthorized: boolean;
      gmailSendAuthorized: boolean;
      calendarWriteAuthorized: boolean;
      availableCapabilities: Array<{
        key: string;
        label: string;
        description: string;
        scope: string;
        granted: boolean;
        incremental: boolean;
      }>;
    };
    activity: Array<{
      id: string;
      providerId: string;
      action: string;
      outcome: 'success' | 'error';
      summary: string;
      createdAt: string;
    }>;
  }> {
    return this.request(`/integrations/${encodeURIComponent(providerId)}/manage`);
  }

  async updateIntegrationSettings(
    providerId: string,
    payload: {
      syncFrequency?: IntegrationSettingsRecord['syncFrequency'];
      defaultTimezone?: string;
      workflows?: Partial<IntegrationSettingsRecord['workflows']>;
    }
  ): Promise<{ settings: IntegrationSettingsRecord }> {
    return this.request(`/integrations/${encodeURIComponent(providerId)}/settings`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  }

  async getGmailInbox(maxResults = 10): Promise<{
    accountEmail: string | null;
    messages: Array<{
      id: string;
      threadId: string | null;
      from: string;
      to: string;
      subject: string;
      date: string;
      snippet: string;
      bodyPreview: string | null;
      contentIncluded: boolean;
    }>;
    contentIncluded: boolean;
    sendAuthorized: boolean;
    grantedScopes: string[];
  }> {
    return this.request(`/integrations/gmail/inbox?maxResults=${maxResults}`);
  }

  async getEmailDrafts(): Promise<{ drafts: EmailDraftRecord[] }> {
    return this.request('/integrations/gmail/drafts');
  }

  async createEmailDraft(payload: {
    caseId?: string | null;
    category: EmailDraftCategory;
    recipientEmail?: string;
    recipientName?: string;
    subject?: string;
    body?: string;
    instructions?: string;
    generateWithAi?: boolean;
    submitForApproval?: boolean;
  }): Promise<{ draft: EmailDraftRecord }> {
    return this.request('/integrations/gmail/drafts', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async updateEmailDraft(
    draftId: string,
    payload: {
      caseId?: string | null;
      category?: EmailDraftCategory;
      recipientEmail?: string;
      recipientName?: string;
      subject?: string;
      body?: string;
      status?: 'draft' | 'awaiting_approval' | 'cancelled';
    }
  ): Promise<{ draft: EmailDraftRecord }> {
    return this.request(`/integrations/gmail/drafts/${encodeURIComponent(draftId)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  }

  async approveEmailDraft(
    draftId: string,
    approvalNotes?: string
  ): Promise<{ draft: EmailDraftRecord }> {
    return this.request(`/integrations/gmail/drafts/${encodeURIComponent(draftId)}/approve`, {
      method: 'POST',
      body: JSON.stringify(approvalNotes ? { approvalNotes } : {}),
    });
  }

  async sendEmailDraft(draftId: string): Promise<{ draft: EmailDraftRecord }> {
    return this.request(`/integrations/gmail/drafts/${encodeURIComponent(draftId)}/send`, {
      method: 'POST',
      body: JSON.stringify({ confirmSend: true }),
    });
  }

  async getCalendarEvents(timeZone?: string): Promise<{
    accountEmail: string | null;
    timeZone: string;
    calendarTimeZone: string;
    writeAuthorized: boolean;
    grantedScopes: string[];
    events: CalendarEventView[];
  }> {
    const q = timeZone ? `?tz=${encodeURIComponent(timeZone)}` : '';
    return this.request(`/integrations/calendar/events${q}`);
  }

  async createCalendarEvent(payload: {
    summary: string;
    description?: string;
    location?: string;
    startIso: string;
    endIso: string;
    timeZone: string;
    attendeeEmails?: string[];
    caseId?: string | null;
    confirmAction: true;
  }): Promise<{ event: Record<string, any> }> {
    return this.request('/integrations/calendar/events', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async updateCalendarEvent(
    eventId: string,
    payload: {
      summary?: string;
      description?: string;
      location?: string;
      startIso?: string;
      endIso?: string;
      timeZone?: string;
      confirmAction: true;
    }
  ): Promise<{ event: Record<string, any> }> {
    return this.request(`/integrations/calendar/events/${encodeURIComponent(eventId)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  }

  async linkCalendarEvent(
    eventId: string,
    payload: {
      eventSummary?: string;
      eventStartIso?: string;
      caseId?: string | null;
      taskId?: string | null;
      createReminderTask?: boolean;
    }
  ): Promise<{ link: CalendarCaseLinkRecord; reminderTaskId: string | null }> {
    return this.request(`/integrations/calendar/events/${encodeURIComponent(eventId)}/link`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async getWorkflowRuns(): Promise<{ runs: AutomationWorkflowRunRecord[] }> {
    return this.request('/integrations/workflows');
  }

  async runWorkflow(payload: {
    triggerType: AutomationTriggerType;
    caseId?: string;
    externalEventId?: string;
    eventSummary?: string;
    eventStartIso?: string;
    recipientEmail?: string;
    instructions?: string;
    timeZone?: string;
  }): Promise<{
    workflowRun: AutomationWorkflowRunRecord;
    emailDraft: EmailDraftRecord | null;
    reminderTask: TaskRecord | null;
  }> {
    return this.request('/integrations/workflows/run', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async decideWorkflowRun(
    runId: string,
    decision: 'approve' | 'dismiss',
    notes?: string
  ): Promise<{
    workflowRun: AutomationWorkflowRunRecord;
    emailDraft: EmailDraftRecord | null;
  }> {
    return this.request(`/integrations/workflows/${encodeURIComponent(runId)}/decision`, {
      method: 'POST',
      body: JSON.stringify({ decision, ...(notes ? { notes } : {}) }),
    });
  }

  async getIntelligenceSpec(): Promise<{
    sharedCorePrompt: string;
    industryConfigs: Record<string, {
      industry: string;
      title: string;
      recommendedModel: string;
      optionalDeepReasoningModel: string;
      thinkingLevel: string;
      supportedDocuments: string[];
      requiredExtractionFields: string[];
      crossDocumentChecks: string[];
      mandatoryEscalationTriggers: string[];
      systemPrompt: string;
    }>;
    responseSchema: Record<string, unknown>;
    testCatalog: Array<{
      id: string;
      industry: string;
      category: string;
      title: string;
    }>;
  }> {
    return this.request('/ai/intelligence-spec');
  }

  async runIntelligenceTestSuite(options?: {
    industry?: 'trade' | 'insurance' | 'medical' | 'finance';
    limit?: number;
  }): Promise<{
    summary: {
      executedAt: string;
      totalCases: number;
      passedCount: number;
      failedCount: number;
      byIndustry: Record<string, { total: number; passed: number }>;
      results: Array<{
        id: string;
        industry: string;
        category: string;
        title: string;
        passed: boolean;
        latencyMs: number;
        assertionFailures: string[];
        contractViolations: string[];
        injectionHitsDetected: number;
        error?: string;
      }>;
    };
  }> {
    return this.request('/ai/run-test-suite', {
      method: 'POST',
      body: JSON.stringify(options || {}),
    });
  }
}

export const apiClient = new ApiClient();
