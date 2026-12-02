import type {
  AiConversationMessage,
  AnalyticsSummary,
  AuthSessionPayload,
  BillingPlanId,
  CaseRecord,
  CaseStatus,
  DocumentRecord,
  EvaluationCase,
  HumanApprovalItem,
  IndustryId,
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

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error((data as { error?: string }).error || `Request failed (${res.status})`);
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
