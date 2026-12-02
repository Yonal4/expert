import React, { useCallback, useEffect, useState } from 'react';
import { INDUSTRY_DEFINITIONS } from '../shared/industries';
import type {
  AnalyticsSummary,
  AuthSessionPayload,
  CaseRecord,
  DocumentRecord,
  EvaluationCase,
  HumanApprovalItem,
  IndustryId,
  KnowledgeArticle,
  Organization,
  OrgRole,
  TaskRecord,
  TeamMemberView,
  User,
} from '../shared/types';
import { NewCaseModal } from './components/cases/NewCaseModal';
import { AppShell, type NavRoute, type SettingsTab } from './components/layout/AppShell';
import { ErrorBanner } from './components/ui/Primitives';
import { AiExpertWorkspaceView } from './screens/AiExpertWorkspaceView';
import { AnalyticsView } from './screens/AnalyticsView';
import { ApprovalQueueView } from './screens/ApprovalQueueView';
import { AuthScreen } from './screens/AuthScreen';
import { CaseDetailView } from './screens/CaseDetailView';
import { DocumentCenterView } from './screens/DocumentCenterView';
import { IndustryDashboard } from './screens/IndustryDashboard';
import { KnowledgeCenterView } from './screens/KnowledgeCenterView';
import { OnboardingScreen } from './screens/OnboardingScreen';
import { OverviewDashboard } from './screens/OverviewDashboard';
import { SettingsView } from './screens/SettingsView';
import { TasksAndCasesScreen } from './screens/TasksAndCasesScreen';
import { WorkspaceSelectionScreen } from './screens/WorkspaceSelectionScreen';
import { apiClient } from './services/apiClient';

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [organizations, setOrganizations] = useState<
    Array<{ organization: Organization; role: OrgRole }>
  >([]);
  const [activeOrgId, setActiveOrgId] = useState<string | null>(null);
  const [showOnboarding, setShowOnboarding] = useState(false);

  const [route, setRoute] = useState<NavRoute>('overview');
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('team');
  const [selectedCaseId, setSelectedCaseId] = useState<string | null>(null);
  const [previousIndustryRoute, setPreviousIndustryRoute] = useState<NavRoute>('overview');
  const [selectedDocId, setSelectedDocId] = useState<string | null>(null);
  const [aiCaseId, setAiCaseId] = useState<string | null>(null);

  const [newCaseOpen, setNewCaseOpen] = useState(false);
  const [newCaseDefaultIndustry, setNewCaseDefaultIndustry] = useState<IndustryId>('trade');

  // Organization-scoped data
  const [cases, setCases] = useState<CaseRecord[]>([]);
  const [documents, setDocuments] = useState<DocumentRecord[]>([]);
  const [tasks, setTasks] = useState<TaskRecord[]>([]);
  const [approvals, setApprovals] = useState<HumanApprovalItem[]>([]);
  const [knowledgeArticles, setKnowledgeArticles] = useState<KnowledgeArticle[]>([]);
  const [evaluations, setEvaluations] = useState<EvaluationCase[]>([]);
  const [members, setMembers] = useState<TeamMemberView[]>([]);
  const [analytics, setAnalytics] = useState<AnalyticsSummary | null>(null);
  const [loadingOrgData, setLoadingOrgData] = useState(false);
  const [globalError, setGlobalError] = useState<string | null>(null);

  const activeOrgMembership =
    organizations.find((o) => o.organization.id === activeOrgId) || organizations[0] || null;
  const activeOrg = activeOrgMembership?.organization || null;
  const activeRole = activeOrgMembership?.role || 'operator';

  const loadOrganizationData = useCallback(async (orgId: string) => {
    apiClient.setActiveOrgId(orgId);
    setLoadingOrgData(true);
    setGlobalError(null);
    try {
      const [casesRes, docsRes, tasksRes, approvalsRes, knRes, teamRes, analyticsRes] =
        await Promise.all([
          apiClient.getCases(),
          apiClient.getDocuments(),
          apiClient.getTasks(),
          apiClient.getApprovals(),
          apiClient.getKnowledge(),
          apiClient.getTeam(),
          apiClient.getAnalytics(),
        ]);

      setCases(casesRes.cases);
      setDocuments(docsRes.documents);
      setTasks(tasksRes.tasks);
      setApprovals(approvalsRes.approvals);
      setKnowledgeArticles(knRes.articles);
      setEvaluations(knRes.evaluations);
      setMembers(teamRes.members);
      setAnalytics(analyticsRes.analytics);
    } catch (err) {
      setGlobalError(
        err instanceof Error ? err.message : 'Unable to load organization workspace data.'
      );
    } finally {
      setLoadingOrgData(false);
    }
  }, []);

  useEffect(() => {
    if (user && activeOrg && !showOnboarding) {
      void loadOrganizationData(activeOrg.id);
    }
  }, [user, activeOrg?.id, showOnboarding, loadOrganizationData]);

  function handleAuthenticated(session: AuthSessionPayload) {
    apiClient.setToken(session.token);
    setUser(session.user);
    setOrganizations(session.organizations);
    if (session.organizations.length > 0) {
      const firstId = session.organizations[0].organization.id;
      setActiveOrgId(firstId);
      apiClient.setActiveOrgId(firstId);
      setShowOnboarding(false);
    } else {
      setActiveOrgId(null);
      apiClient.setActiveOrgId(null);
      setShowOnboarding(true);
    }
  }

  function handleSignOut() {
    apiClient.setToken(null);
    apiClient.setActiveOrgId(null);
    setUser(null);
    setOrganizations([]);
    setActiveOrgId(null);
    setShowOnboarding(false);
    setCases([]);
    setDocuments([]);
    setTasks([]);
    setApprovals([]);
    setKnowledgeArticles([]);
    setEvaluations([]);
    setAnalytics(null);
    setRoute('overview');
  }

  function handleNavigate(nextRoute: NavRoute, nextSettingsTab?: SettingsTab) {
    if (nextSettingsTab) {
      setSettingsTab(nextSettingsTab);
    }
    setRoute(nextRoute);
  }

  function handleSelectCase(caseId: string) {
    if (route === 'trade' || route === 'claims' || route === 'medical' || route === 'finance' || route === 'overview' || route === 'tasks_cases') {
      setPreviousIndustryRoute(route);
    }
    setSelectedCaseId(caseId);
    setRoute('case_detail');
  }

  function handleOpenDocument(docId: string) {
    setSelectedDocId(docId);
    setRoute('documents');
  }

  function handleOpenAiWorkspace(caseId: string) {
    setAiCaseId(caseId);
    setRoute('ai_expert');
  }

  function handleOpenNewCase(industry?: IndustryId) {
    setNewCaseDefaultIndustry(industry || activeOrg?.primaryIndustry || 'trade');
    setNewCaseOpen(true);
  }

  if (!user) {
    return <AuthScreen onAuthenticated={handleAuthenticated} />;
  }

  if (!activeOrg || showOnboarding) {
    return (
      <OnboardingScreen
        userEmail={user.email}
        userName={user.fullName}
        canCancel={Boolean(activeOrg)}
        onCancel={() => setShowOnboarding(false)}
        onSignOut={handleSignOut}
        onCompleted={(org, _role, allOrgs) => {
          setOrganizations(allOrgs);
          setActiveOrgId(org.id);
          apiClient.setActiveOrgId(org.id);
          setShowOnboarding(false);
          setRoute('overview');
        }}
      />
    );
  }

  const pendingApprovalsCount = approvals.filter((a) => a.status === 'pending').length;

  const routeMeta: Record<NavRoute, { title: string; breadcrumbs: string[] }> = {
    overview: { title: 'Operations Overview', breadcrumbs: [activeOrg.name, 'Overview'] },
    workspaces: {
      title: 'Industry Workspaces',
      breadcrumbs: [activeOrg.name, 'Industry Workspaces'],
    },
    trade: { title: 'EXPERTOS Trade', breadcrumbs: [activeOrg.name, 'Workspaces', 'Trade'] },
    claims: {
      title: 'EXPERTOS Claims',
      breadcrumbs: [activeOrg.name, 'Workspaces', 'Insurance Claims'],
    },
    medical: {
      title: 'EXPERTOS Medical',
      breadcrumbs: [activeOrg.name, 'Workspaces', 'Medical Billing'],
    },
    finance: {
      title: 'EXPERTOS Finance',
      breadcrumbs: [activeOrg.name, 'Workspaces', 'Tax & Finance'],
    },
    tasks_cases: { title: 'Tasks & Cases', breadcrumbs: [activeOrg.name, 'Tasks & Cases'] },
    case_detail: {
      title: 'Case Detail View',
      breadcrumbs: [
        activeOrg.name,
        'Cases',
        cases.find((c) => c.id === selectedCaseId)?.referenceCode || 'Case Detail',
      ],
    },
    documents: { title: 'Document Center', breadcrumbs: [activeOrg.name, 'Document Center'] },
    ai_expert: {
      title: 'AI Expert Workspace',
      breadcrumbs: [activeOrg.name, 'AI Expert Workspace'],
    },
    knowledge: { title: 'Knowledge Center', breadcrumbs: [activeOrg.name, 'Knowledge Center'] },
    approvals: {
      title: 'Human Review Queue',
      breadcrumbs: [activeOrg.name, 'Human Review Queue'],
    },
    analytics: {
      title: 'Reports & Analytics',
      breadcrumbs: [activeOrg.name, 'Reports & Analytics'],
    },
    settings: { title: 'Organization Settings', breadcrumbs: [activeOrg.name, 'Settings'] },
  };

  const meta = routeMeta[route];

  return (
    <AppShell
      user={user}
      activeOrg={activeOrg}
      activeRole={activeRole}
      organizations={organizations}
      currentRoute={route}
      pendingApprovalsCount={pendingApprovalsCount}
      pageTitle={meta.title}
      breadcrumbs={meta.breadcrumbs}
      cases={cases}
      documents={documents}
      tasks={tasks}
      approvals={approvals}
      primaryAction={{
        label: 'New Case',
        onClick: () =>
          handleOpenNewCase(
            route === 'trade' || route === 'claims' || route === 'medical' || route === 'finance'
              ? route
              : activeOrg.primaryIndustry
          ),
      }}
      onNavigate={handleNavigate}
      onSelectCase={handleSelectCase}
      onOpenDocument={handleOpenDocument}
      onSwitchOrg={(orgId) => {
        setActiveOrgId(orgId);
        setSelectedCaseId(null);
        setSelectedDocId(null);
        setAiCaseId(null);
        setRoute('overview');
      }}
      onOpenNewOrg={() => setShowOnboarding(true)}
      onSignOut={handleSignOut}
    >
      {globalError && (
        <div className="mb-6">
          <ErrorBanner message={globalError} onDismiss={() => setGlobalError(null)} />
        </div>
      )}

      {route === 'overview' && (
        <OverviewDashboard
          organization={activeOrg}
          cases={cases}
          documents={documents}
          tasks={tasks}
          approvals={approvals}
          analytics={analytics}
          loading={loadingOrgData}
          onOpenNewCase={handleOpenNewCase}
          onSelectCase={handleSelectCase}
          onNavigate={handleNavigate}
        />
      )}

      {route === 'workspaces' && (
        <WorkspaceSelectionScreen
          organization={activeOrg}
          cases={cases}
          documents={documents}
          onEnterWorkspace={(r) => handleNavigate(r)}
          onOpenNewCase={(ind) => handleOpenNewCase(ind)}
        />
      )}

      {(route === 'trade' || route === 'claims' || route === 'medical' || route === 'finance') && (
        <IndustryDashboard
          industry={route}
          cases={cases}
          documents={documents}
          approvals={approvals}
          knowledgeArticles={knowledgeArticles}
          onOpenNewCase={(ind) => handleOpenNewCase(ind)}
          onSelectCase={handleSelectCase}
          onOpenDocuments={() => handleNavigate('documents')}
          onOpenKnowledge={() => handleNavigate('knowledge')}
          onNavigate={handleNavigate}
        />
      )}

      {route === 'tasks_cases' && (
        <TasksAndCasesScreen
          cases={cases}
          tasks={tasks}
          documents={documents}
          members={members}
          onSelectCase={handleSelectCase}
          onOpenNewCase={handleOpenNewCase}
          onTaskCreated={(t) => {
            setTasks((prev) => [t, ...prev]);
            void loadOrganizationData(activeOrg.id);
          }}
          onTaskUpdated={(t) => {
            setTasks((prev) => prev.map((item) => (item.id === t.id ? t : item)));
            void loadOrganizationData(activeOrg.id);
          }}
        />
      )}

      {route === 'case_detail' && selectedCaseId && (
        <CaseDetailView
          caseId={selectedCaseId}
          onBack={() =>
            handleNavigate(
              previousIndustryRoute === 'case_detail' ? 'tasks_cases' : previousIndustryRoute
            )
          }
          onOpenDocument={handleOpenDocument}
          onOpenAiWorkspace={handleOpenAiWorkspace}
          onDataChanged={() => void loadOrganizationData(activeOrg.id)}
        />
      )}

      {route === 'documents' && (
        <DocumentCenterView
          documents={documents}
          cases={cases}
          initialSelectedDocId={selectedDocId}
          onDocumentsChanged={() => void loadOrganizationData(activeOrg.id)}
        />
      )}

      {route === 'ai_expert' && (
        <AiExpertWorkspaceView
          cases={cases}
          documents={documents}
          knowledgeArticles={knowledgeArticles}
          initialCaseId={aiCaseId}
          onOpenNewCase={() => handleOpenNewCase()}
          onOpenDocument={handleOpenDocument}
          onApprovalRequested={() => void loadOrganizationData(activeOrg.id)}
        />
      )}

      {route === 'knowledge' && (
        <KnowledgeCenterView
          articles={knowledgeArticles}
          evaluations={evaluations}
          activeRole={activeRole}
          onKnowledgeChanged={() => void loadOrganizationData(activeOrg.id)}
        />
      )}

      {route === 'approvals' && (
        <ApprovalQueueView
          approvals={approvals}
          activeRole={activeRole}
          onSelectCase={handleSelectCase}
          onApprovalsChanged={() => void loadOrganizationData(activeOrg.id)}
        />
      )}

      {route === 'analytics' && (
        <AnalyticsView
          analytics={analytics}
          evaluations={evaluations}
          loading={loadingOrgData}
        />
      )}

      {route === 'settings' && (
        <SettingsView
          initialTab={settingsTab}
          organization={activeOrg}
          activeRole={activeRole}
          analytics={analytics}
          onOrganizationUpdated={(_org, allOrgs) => {
            setOrganizations(allOrgs);
            void loadOrganizationData(activeOrg.id);
          }}
        />
      )}

      <NewCaseModal
        open={newCaseOpen}
        defaultIndustry={newCaseDefaultIndustry}
        members={members}
        onClose={() => setNewCaseOpen(false)}
        onCreated={(created) => {
          setCases((prev) => [created, ...prev]);
          setSelectedCaseId(created.id);
          setPreviousIndustryRoute(
            created.industry in INDUSTRY_DEFINITIONS ? created.industry : 'overview'
          );
          setRoute('case_detail');
          void loadOrganizationData(activeOrg.id);
        }}
      />
    </AppShell>
  );
}
