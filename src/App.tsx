import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { INDUSTRY_DEFINITIONS } from '../shared/industries';
import type {
  AnalyticsSummary,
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
import { EmailOperationsView } from './screens/EmailOperationsView';
import { IndustryDashboard } from './screens/IndustryDashboard';
import { IntegrationMarketplace } from './screens/IntegrationMarketplace';
import { KnowledgeCenterView } from './screens/KnowledgeCenterView';
import { OnboardingScreen } from './screens/OnboardingScreen';
import { OverviewDashboard } from './screens/OverviewDashboard';
import { PlatformCoreView } from './screens/PlatformCoreView';
import { SettingsView } from './screens/SettingsView';
import { SmartCalendarView } from './screens/SmartCalendarView';
import { TasksAndCasesScreen } from './screens/TasksAndCasesScreen';
import { WorkspaceSelectionScreen } from './screens/WorkspaceSelectionScreen';
import { apiClient } from './services/apiClient';

const ROUTE_PATHS: Record<NavRoute, string> = {
  overview: '/',
  workspaces: '/workspaces',
  trade: '/trade',
  claims: '/claims',
  medical: '/medical',
  finance: '/finance',
  tasks_cases: '/tasks-cases',
  case_detail: '/tasks-cases',
  documents: '/documents',
  ai_expert: '/ai-expert',
  knowledge: '/knowledge',
  approvals: '/approvals',
  email_operations: '/email-operations',
  calendar: '/calendar',
  analytics: '/analytics',
  integrations: '/integrations',
  settings: '/settings',
};

function routeFromPathname(pathname: string): NavRoute {
  const clean = pathname.replace(/\/+$/, '') || '/';
  const match = (Object.entries(ROUTE_PATHS) as Array<[NavRoute, string]>).find(
    ([routeKey, routePath]) => routeKey !== 'case_detail' && routePath === clean
  );
  return match ? match[0] : 'overview';
}

export default function App() {
  const isPlatformCoreMode =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('mode') === 'platform';

  if (isPlatformCoreMode) {
    return <PlatformCoreView />;
  }

  return <ExpertosWorkspaceApp />;
}

function ExpertosWorkspaceApp() {
  const [user, setUser] = useState<User | null>(null);
  const [organizations, setOrganizations] = useState<
    Array<{ organization: Organization; role: OrgRole }>
  >([]);
  const [activeOrgId, setActiveOrgId] = useState<string | null>(null);
  const [showOnboardingModal, setShowOnboardingModal] = useState(false);

  const [route, setRoute] = useState<NavRoute>(() =>
    typeof window !== 'undefined' ? routeFromPathname(window.location.pathname) : 'overview'
  );
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('team');
  const [selectedCaseId, setSelectedCaseId] = useState<string | null>(null);
  const [selectedDocId, setSelectedDocId] = useState<string | null>(null);
  const [aiInitialCaseId, setAiInitialCaseId] = useState<string | null>(null);

  const [cases, setCases] = useState<CaseRecord[]>([]);
  const [documents, setDocuments] = useState<DocumentRecord[]>([]);
  const [tasks, setTasks] = useState<TaskRecord[]>([]);
  const [approvals, setApprovals] = useState<HumanApprovalItem[]>([]);
  const [knowledgeArticles, setKnowledgeArticles] = useState<KnowledgeArticle[]>([]);
  const [evaluations, setEvaluations] = useState<EvaluationCase[]>([]);
  const [members, setMembers] = useState<TeamMemberView[]>([]);
  const [analytics, setAnalytics] = useState<AnalyticsSummary | null>(null);

  const [loadingWorkspace, setLoadingWorkspace] = useState(false);
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);

  const [newCaseOpen, setNewCaseOpen] = useState(false);
  const [newCaseDefaultIndustry, setNewCaseDefaultIndustry] = useState<IndustryId>('trade');

  const activeEntry = useMemo(
    () => organizations.find((item) => item.organization.id === activeOrgId) || organizations[0] || null,
    [organizations, activeOrgId]
  );

  const loadWorkspaceData = useCallback(async (orgId: string) => {
    apiClient.setActiveOrgId(orgId);
    setLoadingWorkspace(true);
    setWorkspaceError(null);
    try {
      const [casesRes, docsRes, tasksRes, approvalsRes, knowledgeRes, teamRes, analyticsRes] =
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
      setKnowledgeArticles(knowledgeRes.articles);
      setEvaluations(knowledgeRes.evaluations);
      setMembers(teamRes.members);
      setAnalytics(analyticsRes.analytics);
    } catch (err) {
      setWorkspaceError(
        err instanceof Error ? err.message : 'Unable to synchronize organization workspace.'
      );
    } finally {
      setLoadingWorkspace(false);
    }
  }, []);

  useEffect(() => {
    if (user && activeEntry) {
      void loadWorkspaceData(activeEntry.organization.id);
    }
  }, [user?.id, activeEntry?.organization.id, loadWorkspaceData]);

  useEffect(() => {
    const onPopState = () => {
      setRoute(routeFromPathname(window.location.pathname));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  function syncBrowserUrl(nextRoute: NavRoute) {
    if (typeof window === 'undefined') return;
    const nextPath = ROUTE_PATHS[nextRoute] || '/';
    if (window.location.pathname !== nextPath) {
      window.history.pushState({}, '', nextPath);
    }
  }

  function handleAuthenticated(session: {
    token: string;
    user: User;
    organizations: Array<{ organization: Organization; role: OrgRole }>;
  }) {
    apiClient.setToken(session.token);
    setUser(session.user);
    setOrganizations(session.organizations);
    const firstOrgId = session.organizations[0]?.organization.id || null;
    setActiveOrgId(firstOrgId);
    if (firstOrgId) {
      apiClient.setActiveOrgId(firstOrgId);
    }
    const targetRoute =
      typeof window !== 'undefined' ? routeFromPathname(window.location.pathname) : 'overview';
    setRoute(targetRoute);
  }

  function handleSignOut() {
    apiClient.setToken(null);
    apiClient.setActiveOrgId(null);
    setUser(null);
    setOrganizations([]);
    setActiveOrgId(null);
    setShowOnboardingModal(false);
    setCases([]);
    setDocuments([]);
    setTasks([]);
    setApprovals([]);
    setKnowledgeArticles([]);
    setEvaluations([]);
    setMembers([]);
    setAnalytics(null);
  }

  function handleNavigate(nextRoute: NavRoute, tab?: SettingsTab) {
    setRoute(nextRoute);
    if (tab) setSettingsTab(tab);
    syncBrowserUrl(nextRoute);
  }

  function handleSelectCase(caseId: string) {
    setSelectedCaseId(caseId);
    setRoute('case_detail');
  }

  function handleOpenDocument(docId: string) {
    setSelectedDocId(docId);
    setRoute('documents');
    syncBrowserUrl('documents');
  }

  function handleOpenAiWorkspace(caseId?: string) {
    if (caseId) setAiInitialCaseId(caseId);
    setRoute('ai_expert');
    syncBrowserUrl('ai_expert');
  }

  function handleOpenNewCase(industry?: IndustryId) {
    setNewCaseDefaultIndustry(industry || activeEntry?.organization.primaryIndustry || 'trade');
    setNewCaseOpen(true);
  }

  if (!user) {
    return <AuthScreen onAuthenticated={handleAuthenticated} />;
  }

  if (!activeEntry || showOnboardingModal) {
    return (
      <OnboardingScreen
        userEmail={user.email}
        userName={user.fullName}
        canCancel={Boolean(activeEntry)}
        onCancel={() => setShowOnboardingModal(false)}
        onSignOut={handleSignOut}
        onCompleted={(org, _role, allOrgs) => {
          setOrganizations(allOrgs);
          setActiveOrgId(org.id);
          apiClient.setActiveOrgId(org.id);
          setShowOnboardingModal(false);
          const requestedRoute =
            typeof window !== 'undefined'
              ? routeFromPathname(window.location.pathname)
              : 'overview';
          setRoute(requestedRoute);
        }}
      />
    );
  }

  const activeOrg = activeEntry.organization;
  const activeRole = activeEntry.role;
  const pendingApprovalsCount = approvals.filter((a) => a.status === 'pending').length;

  const { pageTitle, breadcrumbs } = (() => {
    const orgCrumb = activeOrg.name;
    switch (route) {
      case 'overview':
        return { pageTitle: 'Overview Dashboard', breadcrumbs: [orgCrumb, 'Overview'] };
      case 'workspaces':
        return { pageTitle: 'Industry Workspaces', breadcrumbs: [orgCrumb, 'Workspaces'] };
      case 'trade':
      case 'claims':
      case 'medical':
      case 'finance':
        return {
          pageTitle: INDUSTRY_DEFINITIONS[route].name,
          breadcrumbs: [orgCrumb, 'Workspaces', INDUSTRY_DEFINITIONS[route].name],
        };
      case 'tasks_cases':
        return { pageTitle: 'Tasks & Cases', breadcrumbs: [orgCrumb, 'Tasks & Cases'] };
      case 'case_detail': {
        const c = cases.find((item) => item.id === selectedCaseId);
        return {
          pageTitle: c ? c.referenceCode : 'Case Detail',
          breadcrumbs: [orgCrumb, 'Tasks & Cases', c ? c.referenceCode : 'Case Detail'],
        };
      }
      case 'documents':
        return { pageTitle: 'Document Center', breadcrumbs: [orgCrumb, 'Document Center'] };
      case 'ai_expert':
        return { pageTitle: 'AI Expert Workspace', breadcrumbs: [orgCrumb, 'AI Expert Workspace'] };
      case 'knowledge':
        return { pageTitle: 'Knowledge Center', breadcrumbs: [orgCrumb, 'Knowledge Center'] };
      case 'approvals':
        return { pageTitle: 'Human Review Queue', breadcrumbs: [orgCrumb, 'Human Review Queue'] };
      case 'email_operations':
        return { pageTitle: 'Email Operations', breadcrumbs: [orgCrumb, 'Email Operations'] };
      case 'calendar':
        return { pageTitle: 'Smart Calendar', breadcrumbs: [orgCrumb, 'Smart Calendar'] };
      case 'analytics':
        return { pageTitle: 'Reports & Analytics', breadcrumbs: [orgCrumb, 'Reports & Analytics'] };
      case 'integrations':
        return { pageTitle: 'Integrations Center', breadcrumbs: [orgCrumb, 'Integrations'] };
      case 'settings':
        return { pageTitle: 'Settings & Team', breadcrumbs: [orgCrumb, 'Settings & Team'] };
    }
  })();

  const defaultIndustryForCta: IndustryId =
    route === 'trade' || route === 'claims' || route === 'medical' || route === 'finance'
      ? route
      : activeOrg.primaryIndustry;

  return (
    <>
      <AppShell
        user={user}
        activeOrg={activeOrg}
        activeRole={activeRole}
        organizations={organizations}
        currentRoute={route}
        pendingApprovalsCount={pendingApprovalsCount}
        pageTitle={pageTitle}
        breadcrumbs={breadcrumbs}
        primaryAction={{
          label: 'New Case',
          onClick: () => handleOpenNewCase(defaultIndustryForCta),
        }}
        cases={cases}
        documents={documents}
        tasks={tasks}
        approvals={approvals}
        onNavigate={handleNavigate}
        onSelectCase={handleSelectCase}
        onOpenDocument={handleOpenDocument}
        onSwitchOrg={(id) => {
          apiClient.setActiveOrgId(id);
          setActiveOrgId(id);
          setSelectedCaseId(null);
          setSelectedDocId(null);
          if (route === 'case_detail') {
            handleNavigate('overview');
          }
        }}
        onOpenNewOrg={() => setShowOnboardingModal(true)}
        onSignOut={handleSignOut}
      >
        {workspaceError && (
          <div className="mb-6">
            <ErrorBanner message={workspaceError} onDismiss={() => setWorkspaceError(null)} />
          </div>
        )}

        {route === 'overview' && (
          <OverviewDashboard
            organization={activeOrg}
            activeRole={activeRole}
            cases={cases}
            documents={documents}
            tasks={tasks}
            approvals={approvals}
            analytics={analytics}
            loading={loadingWorkspace}
            onOpenNewCase={handleOpenNewCase}
            onSelectCase={handleSelectCase}
            onNavigate={handleNavigate}
            onChanged={() => void loadWorkspaceData(activeOrg.id)}
          />
        )}

        {route === 'workspaces' && (
          <WorkspaceSelectionScreen
            organization={activeOrg}
            cases={cases}
            documents={documents}
            onEnterWorkspace={(next) => handleNavigate(next)}
            onOpenNewCase={handleOpenNewCase}
          />
        )}

        {(route === 'trade' ||
          route === 'claims' ||
          route === 'medical' ||
          route === 'finance') && (
          <IndustryDashboard
            industry={route}
            cases={cases}
            documents={documents}
            approvals={approvals}
            knowledgeArticles={knowledgeArticles}
            onOpenNewCase={handleOpenNewCase}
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
            onTaskCreated={(created) => {
              setTasks((prev) => [created, ...prev]);
              void loadWorkspaceData(activeOrg.id);
            }}
            onTaskUpdated={(updated) => {
              setTasks((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
              void loadWorkspaceData(activeOrg.id);
            }}
          />
        )}

        {route === 'case_detail' && selectedCaseId && (
          <CaseDetailView
            caseId={selectedCaseId}
            onBack={() => {
              const current = cases.find((c) => c.id === selectedCaseId);
              handleNavigate(current ? current.industry : 'tasks_cases');
            }}
            onOpenDocument={handleOpenDocument}
            onOpenAiWorkspace={handleOpenAiWorkspace}
            onDataChanged={() => void loadWorkspaceData(activeOrg.id)}
          />
        )}

        {route === 'documents' && (
          <DocumentCenterView
            documents={documents}
            cases={cases}
            initialSelectedDocId={selectedDocId}
            onDocumentsChanged={() => void loadWorkspaceData(activeOrg.id)}
          />
        )}

        {route === 'ai_expert' && (
          <AiExpertWorkspaceView
            cases={cases}
            documents={documents}
            knowledgeArticles={knowledgeArticles}
            initialCaseId={aiInitialCaseId}
            onOpenNewCase={() => handleOpenNewCase()}
            onOpenDocument={handleOpenDocument}
            onApprovalRequested={() => void loadWorkspaceData(activeOrg.id)}
          />
        )}

        {route === 'knowledge' && (
          <KnowledgeCenterView
            articles={knowledgeArticles}
            evaluations={evaluations}
            activeRole={activeRole}
            onKnowledgeChanged={() => void loadWorkspaceData(activeOrg.id)}
          />
        )}

        {route === 'approvals' && (
          <ApprovalQueueView
            approvals={approvals}
            activeRole={activeRole}
            onSelectCase={handleSelectCase}
            onApprovalsChanged={() => void loadWorkspaceData(activeOrg.id)}
          />
        )}

        {route === 'analytics' && (
          <AnalyticsView
            analytics={analytics}
            evaluations={evaluations}
            loading={loadingWorkspace}
          />
        )}

        {route === 'email_operations' && (
          <EmailOperationsView
            orgId={activeOrg.id}
            activeRole={activeRole}
            cases={cases}
            onSelectCase={handleSelectCase}
            onNavigateIntegrations={() => handleNavigate('integrations')}
            onDataChanged={() => void loadWorkspaceData(activeOrg.id)}
          />
        )}

        {route === 'calendar' && (
          <SmartCalendarView
            orgId={activeOrg.id}
            activeRole={activeRole}
            cases={cases}
            tasks={tasks}
            onSelectCase={handleSelectCase}
            onNavigateIntegrations={() => handleNavigate('integrations')}
            onDataChanged={() => void loadWorkspaceData(activeOrg.id)}
          />
        )}

        {route === 'integrations' && (
          <IntegrationMarketplace
            mode="workspace"
            orgId={activeOrg.id}
            canManage={activeRole === 'admin'}
            onOpenInfrastructureSettings={() => handleNavigate('settings', 'integrations')}
            onOpenWorkspace={(target) => handleNavigate(target)}
            onChanged={() => void loadWorkspaceData(activeOrg.id)}
          />
        )}

        {route === 'settings' && (
          <SettingsView
            initialTab={settingsTab}
            organization={activeOrg}
            activeRole={activeRole}
            analytics={analytics}
            onOpenIntegrations={() => handleNavigate('integrations')}
            onOrganizationUpdated={(updatedOrg, allOrgs) => {
              setOrganizations(allOrgs);
              setActiveOrgId(updatedOrg.id);
              void loadWorkspaceData(updatedOrg.id);
            }}
          />
        )}
      </AppShell>

      <NewCaseModal
        open={newCaseOpen}
        defaultIndustry={newCaseDefaultIndustry}
        members={members}
        onClose={() => setNewCaseOpen(false)}
        onCreated={(created) => {
          setCases((prev) => [created, ...prev]);
          setSelectedCaseId(created.id);
          setRoute('case_detail');
          void loadWorkspaceData(activeOrg.id);
        }}
      />
    </>
  );
}
