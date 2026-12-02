import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Bell,
  BookOpen,
  Briefcase,
  Building,
  Calculator,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  FileText,
  FolderKanban,
  HelpCircle,
  Layers,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquareText,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Search,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Ship,
  Stethoscope,
  X,
} from 'lucide-react';
import type {
  CaseRecord,
  DocumentRecord,
  HumanApprovalItem,
  IndustryId,
  Organization,
  OrgRole,
  TaskRecord,
  User,
} from '../../../shared/types';
import { INDUSTRY_THEME } from '../ui/DataCharts';
import { BrandLogo } from '../ui/Primitives';

export type NavRoute =
  | 'overview'
  | 'workspaces'
  | 'trade'
  | 'claims'
  | 'medical'
  | 'finance'
  | 'tasks_cases'
  | 'case_detail'
  | 'documents'
  | 'ai_expert'
  | 'knowledge'
  | 'approvals'
  | 'analytics'
  | 'settings';

export type SettingsTab = 'team' | 'organization' | 'billing' | 'integrations';

export function AppShell({
  user,
  activeOrg,
  activeRole,
  organizations,
  currentRoute,
  pendingApprovalsCount,
  pageTitle,
  breadcrumbs,
  primaryAction,
  cases = [],
  documents = [],
  tasks = [],
  approvals = [],
  onNavigate,
  onSelectCase,
  onOpenDocument,
  onSwitchOrg,
  onOpenNewOrg,
  onSignOut,
  children,
}: {
  user: User;
  activeOrg: Organization;
  activeRole: OrgRole;
  organizations: Array<{ organization: Organization; role: OrgRole }>;
  currentRoute: NavRoute;
  pendingApprovalsCount: number;
  pageTitle: string;
  breadcrumbs: string[];
  primaryAction?: { label: string; onClick: () => void };
  cases?: CaseRecord[];
  documents?: DocumentRecord[];
  tasks?: TaskRecord[];
  approvals?: HumanApprovalItem[];
  onNavigate: (route: NavRoute, settingsTab?: SettingsTab) => void;
  onSelectCase?: (caseId: string) => void;
  onOpenDocument?: (docId: string) => void;
  onSwitchOrg: (orgId: string) => void;
  onOpenNewOrg: () => void;
  onSignOut: () => void;
  children: React.ReactNode;
}) {
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [orgMenuOpen, setOrgMenuOpen] = useState(false);
  const [workspaceMenuOpen, setWorkspaceMenuOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const headerRef = useRef<HTMLDivElement | null>(null);

  const initials = useMemo(() => {
    const parts = user.fullName.trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) return 'EX';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  }, [user.fullName]);

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen(true);
        setNotificationsOpen(false);
        setHelpOpen(false);
        setWorkspaceMenuOpen(false);
        setProfileMenuOpen(false);
        setTimeout(() => searchInputRef.current?.focus(), 20);
      } else if (e.key === 'Escape') {
        setSearchOpen(false);
        setNotificationsOpen(false);
        setHelpOpen(false);
        setWorkspaceMenuOpen(false);
        setProfileMenuOpen(false);
        setOrgMenuOpen(false);
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (headerRef.current && !headerRef.current.contains(e.target as Node)) {
        setWorkspaceMenuOpen(false);
        setNotificationsOpen(false);
        setHelpOpen(false);
        setProfileMenuOpen(false);
        setSearchOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const industryNav: Array<{
    id: IndustryId;
    route: NavRoute;
    label: string;
    shortLabel: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'trade', route: 'trade', label: 'Trade Workspace', shortLabel: 'Trade', icon: Ship },
    {
      id: 'claims',
      route: 'claims',
      label: 'Insurance Workspace',
      shortLabel: 'Claims',
      icon: ShieldAlert,
    },
    {
      id: 'medical',
      route: 'medical',
      label: 'Medical Workspace',
      shortLabel: 'Medical',
      icon: Stethoscope,
    },
    {
      id: 'finance',
      route: 'finance',
      label: 'Finance Workspace',
      shortLabel: 'Finance',
      icon: Calculator,
    },
  ];

  const operationalNav: Array<{
    route: NavRoute;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badgeCount?: number;
  }> = [
    { route: 'tasks_cases', label: 'Tasks & Cases', icon: FolderKanban },
    { route: 'documents', label: 'Document Center', icon: FileText },
    { route: 'ai_expert', label: 'AI Expert Workspace', icon: MessageSquareText },
    { route: 'knowledge', label: 'Knowledge Center', icon: BookOpen },
    {
      route: 'approvals',
      label: 'Human Review Queue',
      icon: CheckSquare,
      badgeCount: pendingApprovalsCount,
    },
    { route: 'analytics', label: 'Reports & Analytics', icon: BarChart3 },
  ];

  const currentWorkspaceLabel = useMemo(() => {
    const match = industryNav.find((w) => w.route === currentRoute);
    if (match) return match.label;
    if (currentRoute === 'workspaces') return 'All Workspaces';
    if (currentRoute === 'overview') return 'Overview';
    return pageTitle;
  }, [currentRoute, pageTitle]);

  const notifications = useMemo(() => {
    const pendingItems = approvals
      .filter((a) => a.status === 'pending')
      .slice(0, 4)
      .map((a) => ({
        id: `apr-${a.id}`,
        title: `${a.caseReferenceCode} · ${a.actionType}`,
        meta: `Pending human sign-off · ${a.confidence} confidence`,
        kind: 'approval' as const,
        onClick: () => onNavigate('approvals'),
      }));

    const flaggedCases = cases
      .filter((c) => c.status === 'exception_flagged')
      .slice(0, 3)
      .map((c) => ({
        id: `case-${c.id}`,
        title: `${c.referenceCode} · ${c.title}`,
        meta: `Exception flagged · ${c.industry}`,
        kind: 'exception' as const,
        onClick: () => (onSelectCase ? onSelectCase(c.id) : onNavigate('tasks_cases')),
      }));

    const blockedTasks = tasks
      .filter((t) => t.status === 'blocked')
      .slice(0, 2)
      .map((t) => ({
        id: `task-${t.id}`,
        title: t.title,
        meta: `Blocked task${t.dueDate ? ` · Due ${t.dueDate}` : ''}`,
        kind: 'task' as const,
        onClick: () => onNavigate('tasks_cases'),
      }));

    return [...pendingItems, ...flaggedCases, ...blockedTasks];
  }, [approvals, cases, tasks, onNavigate, onSelectCase]);

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const matchedCases = cases
      .filter(
        (c) =>
          !q ||
          c.title.toLowerCase().includes(q) ||
          c.referenceCode.toLowerCase().includes(q) ||
          c.industry.toLowerCase().includes(q)
      )
      .slice(0, 4);

    const matchedDocs = documents
      .filter(
        (d) =>
          !q ||
          d.fileName.toLowerCase().includes(q) ||
          d.classification.toLowerCase().includes(q) ||
          d.industry.toLowerCase().includes(q)
      )
      .slice(0, 4);

    const matchedNav = [
      { route: 'overview' as NavRoute, label: 'Overview Dashboard', hint: 'Executive view' },
      { route: 'trade' as NavRoute, label: 'EXPERTOS Trade', hint: 'Import/export workspace' },
      { route: 'claims' as NavRoute, label: 'EXPERTOS Claims', hint: 'Insurance claims workspace' },
      { route: 'medical' as NavRoute, label: 'EXPERTOS Medical', hint: 'Medical billing workspace' },
      { route: 'finance' as NavRoute, label: 'EXPERTOS Finance', hint: 'Tax & finance workspace' },
      { route: 'ai_expert' as NavRoute, label: 'AI Expert Workspace', hint: 'Grounded analysis' },
      { route: 'approvals' as NavRoute, label: 'Human Review Queue', hint: 'Pending approvals' },
      { route: 'knowledge' as NavRoute, label: 'Knowledge Center', hint: 'SOPs & Test Suite' },
      { route: 'analytics' as NavRoute, label: 'Reports & Analytics', hint: 'Validation metrics' },
    ]
      .filter((n) => !q || n.label.toLowerCase().includes(q) || n.hint.toLowerCase().includes(q))
      .slice(0, 4);

    return { matchedCases, matchedDocs, matchedNav };
  }, [searchQuery, cases, documents]);

  const navLinkClass = (active: boolean, collapsed: boolean) =>
    `group flex w-full items-center ${
      collapsed ? 'justify-center px-2' : 'justify-between px-3'
    } gap-2.5 rounded-lg py-2 text-left text-[13px] transition-all duration-150 ${
      active
        ? 'bg-teal-50/85 text-[#0F766E] font-semibold ring-1 ring-inset ring-teal-200/75'
        : 'text-[#475569] font-medium hover:bg-[#F8FAFC] hover:text-[#111827]'
    }`;

  const renderSidebar = (isMobile = false) => {
    const collapsed = isMobile ? false : sidebarCollapsed;

    return (
      <div className="flex h-full flex-col border-r border-slate-200/80 bg-white text-[#111827]">
        {/* Header / Brand */}
        <div
          className={`flex h-14 items-center ${
            collapsed ? 'justify-center px-2' : 'justify-between px-4'
          } border-b border-slate-200/70`}
        >
          <button
            type="button"
            onClick={() => {
              onNavigate('overview');
              setMobileMenuOpen(false);
            }}
            className="flex items-center rounded-lg focus-visible:outline-none"
            title="EXPERTOS Overview"
          >
            <BrandLogo compact={collapsed} />
          </button>

          {isMobile ? (
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              className="rounded-lg p-1.5 text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#111827]"
              aria-label="Close navigation menu"
            >
              <X className="h-4 w-4" />
            </button>
          ) : (
            !collapsed && (
              <button
                type="button"
                onClick={() => setSidebarCollapsed(true)}
                className="rounded-lg p-1.5 text-[#64748B] transition-colors hover:bg-[#F1F5F9] hover:text-[#111827]"
                title="Collapse sidebar"
                aria-label="Collapse sidebar"
              >
                <PanelLeftClose className="h-4 w-4" />
              </button>
            )
          )}
        </div>

        {!isMobile && collapsed && (
          <div className="flex justify-center border-b border-slate-200/70 py-2">
            <button
              type="button"
              onClick={() => setSidebarCollapsed(false)}
              className="rounded-lg p-1.5 text-[#64748B] transition-colors hover:bg-[#F1F5F9] hover:text-[#111827]"
              title="Expand sidebar"
              aria-label="Expand sidebar"
            >
              <PanelLeftOpen className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* Organization Switcher */}
        <div className={`relative border-b border-slate-200/70 ${collapsed ? 'p-2' : 'px-3 py-3'}`}>
          <button
            type="button"
            onClick={() => setOrgMenuOpen((v) => !v)}
            title={`${activeOrg.name} (${activeRole})`}
            className={`flex w-full items-center ${
              collapsed ? 'justify-center p-2' : 'justify-between gap-2 px-2.5 py-2'
            } rounded-xl border border-slate-200/80 bg-[#F8FAFC] text-left transition-colors hover:border-slate-300 hover:bg-white`}
          >
            {collapsed ? (
              <span className="font-display text-xs font-bold text-[#0F766E]">
                {activeOrg.name.slice(0, 2).toUpperCase()}
              </span>
            ) : (
              <>
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold text-[#111827]">{activeOrg.name}</p>
                  <p className="truncate text-[11px] text-[#64748B] capitalize">
                    {activeRole} · {activeOrg.plan}
                  </p>
                </div>
                <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#64748B]" />
              </>
            )}
          </button>

          {orgMenuOpen && (
            <div
              className={`glass-popover absolute top-full z-40 mt-1.5 rounded-xl py-1.5 ${
                collapsed ? 'left-2 w-60' : 'left-3 right-3'
              }`}
            >
              <p className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-[#64748B]">
                Organizations
              </p>
              {organizations.map((item) => {
                const selected = item.organization.id === activeOrg.id;
                return (
                  <button
                    key={item.organization.id}
                    type="button"
                    onClick={() => {
                      onSwitchOrg(item.organization.id);
                      setOrgMenuOpen(false);
                    }}
                    className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs transition-colors hover:bg-[#F8FAFC] ${
                      selected ? 'font-semibold text-[#0F766E]' : 'text-[#111827]'
                    }`}
                  >
                    <span className="truncate">{item.organization.name}</span>
                    <span className="flex items-center gap-1.5 shrink-0 capitalize text-[#64748B]">
                      {item.role}
                      {selected && <Check className="h-3.5 w-3.5 text-[#0F766E]" />}
                    </span>
                  </button>
                );
              })}
              <div className="mt-1 border-t border-slate-200/80 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setOrgMenuOpen(false);
                    onOpenNewOrg();
                  }}
                  className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs font-medium text-[#0F766E] hover:bg-teal-50/60"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Create or Join Organization</span>
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Navigation Links */}
        <nav className="flex-1 space-y-5 overflow-y-auto px-2.5 py-4">
          <div className="space-y-0.5">
            <button
              type="button"
              onClick={() => {
                onNavigate('overview');
                setMobileMenuOpen(false);
              }}
              title="Overview Dashboard"
              className={navLinkClass(currentRoute === 'overview', collapsed)}
            >
              <span className="flex items-center gap-2.5 truncate">
                <LayoutDashboard
                  className={`h-4 w-4 shrink-0 ${
                    currentRoute === 'overview' ? 'text-[#0F766E]' : 'text-[#64748B]'
                  }`}
                />
                {!collapsed && <span className="truncate">Overview</span>}
              </span>
            </button>
            <button
              type="button"
              onClick={() => {
                onNavigate('workspaces');
                setMobileMenuOpen(false);
              }}
              title="Industry Workspaces"
              className={navLinkClass(currentRoute === 'workspaces', collapsed)}
            >
              <span className="flex items-center gap-2.5 truncate">
                <Layers
                  className={`h-4 w-4 shrink-0 ${
                    currentRoute === 'workspaces' ? 'text-[#0F766E]' : 'text-[#64748B]'
                  }`}
                />
                {!collapsed && <span className="truncate">Workspaces</span>}
              </span>
            </button>
          </div>

          <div>
            {!collapsed && (
              <p className="px-3 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#94A3B8]">
                Industries
              </p>
            )}
            <div className="space-y-0.5">
              {industryNav.map((item) => {
                const Icon = item.icon;
                const active = currentRoute === item.route;
                const enabled = activeOrg.enabledIndustries.includes(item.id);
                const theme = INDUSTRY_THEME[item.id];
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      onNavigate(item.route);
                      setMobileMenuOpen(false);
                    }}
                    title={item.label}
                    className={navLinkClass(active, collapsed)}
                  >
                    <span className="flex items-center gap-2.5 truncate">
                      <Icon
                        className={`h-4 w-4 shrink-0 ${
                          active ? theme.iconText : 'text-[#64748B]'
                        }`}
                      />
                      {!collapsed && <span className="truncate">{item.label}</span>}
                    </span>
                    {!collapsed && !enabled && (
                      <span className="text-[10px] font-medium text-[#94A3B8] shrink-0">Off</span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            {!collapsed && (
              <p className="px-3 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#94A3B8]">
                Operations
              </p>
            )}
            <div className="space-y-0.5">
              {operationalNav.map((item) => {
                const Icon = item.icon;
                const isActive =
                  currentRoute === item.route ||
                  (item.route === 'tasks_cases' && currentRoute === 'case_detail');
                return (
                  <button
                    key={item.route}
                    type="button"
                    onClick={() => {
                      onNavigate(item.route);
                      setMobileMenuOpen(false);
                    }}
                    title={item.label}
                    className={navLinkClass(isActive, collapsed)}
                  >
                    <span className="flex items-center gap-2.5 truncate">
                      <Icon
                        className={`h-4 w-4 shrink-0 ${
                          isActive ? 'text-[#0F766E]' : 'text-[#64748B]'
                        }`}
                      />
                      {!collapsed && <span className="truncate">{item.label}</span>}
                    </span>
                    {!collapsed && typeof item.badgeCount === 'number' && item.badgeCount > 0 && (
                      <span className="rounded-md bg-amber-50 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-amber-800 ring-1 ring-inset ring-amber-200/80 tabular-nums">
                        {item.badgeCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            {!collapsed && (
              <p className="px-3 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#94A3B8]">
                Administration
              </p>
            )}
            <div className="space-y-0.5">
              <button
                type="button"
                onClick={() => {
                  onNavigate('settings', 'team');
                  setMobileMenuOpen(false);
                }}
                title="Settings & Team"
                className={navLinkClass(currentRoute === 'settings', collapsed)}
              >
                <span className="flex items-center gap-2.5 truncate">
                  <Settings
                    className={`h-4 w-4 shrink-0 ${
                      currentRoute === 'settings' ? 'text-[#0F766E]' : 'text-[#64748B]'
                    }`}
                  />
                  {!collapsed && <span className="truncate">Settings & Team</span>}
                </span>
              </button>
              {!collapsed && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      onNavigate('settings', 'billing');
                      setMobileMenuOpen(false);
                    }}
                    className={navLinkClass(false, false)}
                  >
                    <span className="flex items-center gap-2.5 truncate">
                      <Briefcase className="h-4 w-4 shrink-0 text-[#64748B]" />
                      <span className="truncate">Billing & Plan</span>
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onNavigate('settings', 'integrations');
                      setMobileMenuOpen(false);
                    }}
                    className={navLinkClass(false, false)}
                  >
                    <span className="flex items-center gap-2.5 truncate">
                      <Building className="h-4 w-4 shrink-0 text-[#64748B]" />
                      <span className="truncate">Infrastructure</span>
                    </span>
                  </button>
                </>
              )}
            </div>
          </div>
        </nav>

        {/* Account Footer */}
        <div className="border-t border-slate-200/70 p-3">
          <div
            className={`flex items-center ${
              collapsed ? 'justify-center' : 'justify-between gap-2.5'
            }`}
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-slate-200 bg-[#F8FAFC] font-display text-xs font-semibold text-[#111827]">
                {initials}
              </div>
              {!collapsed && (
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold text-[#111827]">{user.fullName}</p>
                  <p className="truncate text-[11px] text-[#64748B]">{user.email}</p>
                </div>
              )}
            </div>
            {!collapsed && (
              <button
                type="button"
                onClick={onSignOut}
                className="rounded-lg p-1.5 text-[#64748B] transition-colors hover:bg-[#F1F5F9] hover:text-[#111827]"
                title="Sign out"
                aria-label="Sign out"
              >
                <LogOut className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="flex min-h-screen bg-[#F8FAFC] text-[#111827]">
      {/* Desktop Collapsible White Sidebar */}
      <aside
        className={`hidden shrink-0 transition-[width] duration-200 ease-out lg:block ${
          sidebarCollapsed ? 'w-[72px]' : 'w-[256px]'
        }`}
      >
        <div className="sticky top-0 h-screen">{renderSidebar(false)}</div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="w-[268px] shrink-0 shadow-xl">{renderSidebar(true)}</div>
          <div
            className="flex-1 bg-slate-900/20 backdrop-blur-[2px]"
            onClick={() => setMobileMenuOpen(false)}
          />
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Translucent White Glass Top Navbar */}
        <header
          ref={headerRef}
          className="glass-surface sticky top-0 z-30 flex h-14 items-center justify-between gap-4 border-b border-slate-200/80 px-4 sm:px-6 lg:px-8"
        >
          {/* Left: Mobile Trigger + Breadcrumbs */}
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="rounded-lg p-1.5 text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#111827] lg:hidden"
              aria-label="Open navigation menu"
            >
              <Menu className="h-5 w-5" />
            </button>

            <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5 text-xs">
              {breadcrumbs.map((crumb, idx) => {
                const isLast = idx === breadcrumbs.length - 1;
                return (
                  <React.Fragment key={`${crumb}-${idx}`}>
                    {idx > 0 && (
                      <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[#CBD5E1]" aria-hidden="true" />
                    )}
                    {idx === 0 ? (
                      <button
                        type="button"
                        onClick={() => onNavigate('overview')}
                        className="hidden sm:inline truncate text-[#64748B] transition-colors hover:text-[#111827]"
                      >
                        {crumb}
                      </button>
                    ) : (
                      <span
                        className={`truncate ${
                          isLast ? 'font-semibold text-[#111827]' : 'text-[#64748B]'
                        }`}
                      >
                        {crumb}
                      </span>
                    )}
                  </React.Fragment>
                );
              })}
            </nav>
          </div>

          {/* Right: Search, Workspace Selector, Notifications, Help, Profile, Primary Action */}
          <div className="flex items-center gap-2 shrink-0">
            {/* Global Search Trigger & Popover */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  const next = !searchOpen;
                  setSearchOpen(next);
                  setNotificationsOpen(false);
                  setHelpOpen(false);
                  setWorkspaceMenuOpen(false);
                  setProfileMenuOpen(false);
                  if (next) setTimeout(() => searchInputRef.current?.focus(), 20);
                }}
                className="flex h-8 items-center gap-2 rounded-lg border border-slate-200/90 bg-white/90 px-2.5 text-xs text-[#64748B] transition-colors hover:border-slate-300 hover:text-[#111827] sm:w-48 md:w-56 justify-between"
                aria-label="Global search"
              >
                <span className="flex items-center gap-2 truncate">
                  <Search className="h-3.5 w-3.5 shrink-0 text-[#64748B]" />
                  <span className="hidden sm:inline truncate">Search cases, docs...</span>
                </span>
                <kbd className="hidden md:inline-flex items-center rounded border border-slate-200 bg-[#F8FAFC] px-1.5 py-0.5 font-mono text-[10px] text-[#64748B]">
                  ⌘K
                </kbd>
              </button>

              {searchOpen && (
                <div className="glass-popover fixed left-4 right-4 top-16 z-40 rounded-2xl p-3 sm:absolute sm:left-auto sm:right-0 sm:top-full sm:mt-2 sm:w-[420px]">
                  <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2">
                    <Search className="h-4 w-4 shrink-0 text-[#64748B]" />
                    <input
                      ref={searchInputRef}
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search cases, documents, workspaces..."
                      className="w-full bg-transparent text-xs text-[#111827] placeholder-[#94A3B8] focus:outline-none"
                    />
                    {searchQuery && (
                      <button
                        type="button"
                        onClick={() => setSearchQuery('')}
                        className="text-[#94A3B8] hover:text-[#111827]"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>

                  <div className="mt-3 max-h-[340px] space-y-3 overflow-y-auto pr-1">
                    {searchResults.matchedCases.length > 0 && (
                      <div>
                        <p className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-[#94A3B8]">
                          Cases
                        </p>
                        {searchResults.matchedCases.map((c) => (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => {
                              setSearchOpen(false);
                              setSearchQuery('');
                              onSelectCase ? onSelectCase(c.id) : onNavigate('tasks_cases');
                            }}
                            className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition-colors hover:bg-[#F8FAFC]"
                          >
                            <div className="min-w-0">
                              <p className="truncate font-medium text-[#111827]">{c.title}</p>
                              <p className="font-mono text-[11px] text-[#64748B]">
                                {c.referenceCode} · {c.industry}
                              </p>
                            </div>
                            <span className="text-[11px] text-[#0F766E] shrink-0">Open</span>
                          </button>
                        ))}
                      </div>
                    )}

                    {searchResults.matchedDocs.length > 0 && (
                      <div>
                        <p className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-[#94A3B8]">
                          Documents
                        </p>
                        {searchResults.matchedDocs.map((d) => (
                          <button
                            key={d.id}
                            type="button"
                            onClick={() => {
                              setSearchOpen(false);
                              setSearchQuery('');
                              onOpenDocument ? onOpenDocument(d.id) : onNavigate('documents');
                            }}
                            className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition-colors hover:bg-[#F8FAFC]"
                          >
                            <div className="min-w-0">
                              <p className="truncate font-medium text-[#111827]">{d.fileName}</p>
                              <p className="text-[11px] text-[#64748B]">
                                {d.classification} · {d.industry}
                              </p>
                            </div>
                            <span className="text-[11px] text-[#0F766E] shrink-0">View</span>
                          </button>
                        ))}
                      </div>
                    )}

                    {searchResults.matchedNav.length > 0 && (
                      <div>
                        <p className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-[#94A3B8]">
                          Workspaces & Views
                        </p>
                        {searchResults.matchedNav.map((n) => (
                          <button
                            key={n.route}
                            type="button"
                            onClick={() => {
                              setSearchOpen(false);
                              setSearchQuery('');
                              onNavigate(n.route);
                            }}
                            className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors hover:bg-[#F8FAFC]"
                          >
                            <span className="font-medium text-[#111827]">{n.label}</span>
                            <span className="text-[11px] text-[#64748B]">{n.hint}</span>
                          </button>
                        ))}
                      </div>
                    )}

                    {searchResults.matchedCases.length === 0 &&
                      searchResults.matchedDocs.length === 0 &&
                      searchResults.matchedNav.length === 0 && (
                        <p className="py-6 text-center text-xs text-[#64748B]">
                          No matching cases, documents, or workspaces found.
                        </p>
                      )}
                  </div>
                </div>
              )}
            </div>

            {/* Workspace Selector */}
            <div className="relative hidden md:block">
              <button
                type="button"
                onClick={() => {
                  setWorkspaceMenuOpen((v) => !v);
                  setSearchOpen(false);
                  setNotificationsOpen(false);
                  setHelpOpen(false);
                  setProfileMenuOpen(false);
                }}
                className="flex h-8 items-center gap-1.5 rounded-lg border border-slate-200/90 bg-white/90 px-2.5 text-xs font-medium text-[#111827] transition-colors hover:border-slate-300 hover:bg-white whitespace-nowrap"
              >
                <Layers className="h-3.5 w-3.5 text-[#0F766E]" />
                <span className="max-w-[140px] truncate">{currentWorkspaceLabel}</span>
                <ChevronDown className="h-3.5 w-3.5 text-[#64748B]" />
              </button>

              {workspaceMenuOpen && (
                <div className="glass-popover absolute right-0 top-full z-40 mt-2 w-60 rounded-xl py-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      onNavigate('overview');
                      setWorkspaceMenuOpen(false);
                    }}
                    className={`flex w-full items-center justify-between px-3 py-2 text-left text-xs hover:bg-[#F8FAFC] ${
                      currentRoute === 'overview'
                        ? 'font-semibold text-[#0F766E]'
                        : 'text-[#111827]'
                    }`}
                  >
                    <span>Overview Dashboard</span>
                    {currentRoute === 'overview' && <Check className="h-3.5 w-3.5 text-[#0F766E]" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onNavigate('workspaces');
                      setWorkspaceMenuOpen(false);
                    }}
                    className={`flex w-full items-center justify-between px-3 py-2 text-left text-xs hover:bg-[#F8FAFC] ${
                      currentRoute === 'workspaces'
                        ? 'font-semibold text-[#0F766E]'
                        : 'text-[#111827]'
                    }`}
                  >
                    <span>All Industry Workspaces</span>
                    {currentRoute === 'workspaces' && (
                      <Check className="h-3.5 w-3.5 text-[#0F766E]" />
                    )}
                  </button>
                  <div className="my-1 border-t border-slate-200/80" />
                  <p className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-[#94A3B8]">
                    Verticals
                  </p>
                  {industryNav.map((w) => {
                    const Icon = w.icon;
                    const theme = INDUSTRY_THEME[w.id];
                    const active = currentRoute === w.route;
                    return (
                      <button
                        key={w.id}
                        type="button"
                        onClick={() => {
                          onNavigate(w.route);
                          setWorkspaceMenuOpen(false);
                        }}
                        className={`flex w-full items-center justify-between px-3 py-2 text-left text-xs hover:bg-[#F8FAFC] ${
                          active ? 'font-semibold text-[#0F766E]' : 'text-[#111827]'
                        }`}
                      >
                        <span className="flex items-center gap-2">
                          <Icon className={`h-3.5 w-3.5 ${theme.iconText}`} />
                          <span>{w.label}</span>
                        </span>
                        {active && <Check className="h-3.5 w-3.5 text-[#0F766E]" />}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Notifications */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setNotificationsOpen((v) => !v);
                  setSearchOpen(false);
                  setWorkspaceMenuOpen(false);
                  setHelpOpen(false);
                  setProfileMenuOpen(false);
                }}
                className="relative flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200/90 bg-white/90 text-[#64748B] transition-colors hover:border-slate-300 hover:text-[#111827]"
                aria-label="Notifications"
                title="Notifications"
              >
                <Bell className="h-4 w-4" />
                {notifications.length > 0 && (
                  <span className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#0F766E] px-1 font-mono text-[10px] font-semibold text-white">
                    {notifications.length}
                  </span>
                )}
              </button>

              {notificationsOpen && (
                <div className="glass-popover fixed left-4 right-4 top-16 z-40 rounded-2xl p-3 sm:absolute sm:left-auto sm:right-0 sm:top-full sm:mt-2 sm:w-80">
                  <div className="flex items-center justify-between border-b border-slate-200/80 pb-2">
                    <p className="font-display text-xs font-semibold text-[#111827]">
                      Attention Queue
                    </p>
                    <span className="font-mono text-[11px] text-[#64748B] tabular-nums">
                      {notifications.length} items
                    </span>
                  </div>
                  <div className="mt-2 max-h-72 space-y-1 overflow-y-auto">
                    {notifications.length === 0 ? (
                      <p className="py-6 text-center text-xs text-[#64748B]">
                        All human approvals and discrepancy checks are clear.
                      </p>
                    ) : (
                      notifications.map((n) => (
                        <button
                          key={n.id}
                          type="button"
                          onClick={() => {
                            setNotificationsOpen(false);
                            n.onClick();
                          }}
                          className="flex w-full items-start gap-2.5 rounded-xl p-2 text-left transition-colors hover:bg-[#F8FAFC]"
                        >
                          {n.kind === 'exception' ? (
                            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-600" />
                          ) : (
                            <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#0F766E]" />
                          )}
                          <div className="min-w-0">
                            <p className="truncate text-xs font-medium text-[#111827]">{n.title}</p>
                            <p className="text-[11px] text-[#64748B] capitalize">{n.meta}</p>
                          </div>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Help */}
            <div className="relative hidden sm:block">
              <button
                type="button"
                onClick={() => {
                  setHelpOpen((v) => !v);
                  setSearchOpen(false);
                  setWorkspaceMenuOpen(false);
                  setNotificationsOpen(false);
                  setProfileMenuOpen(false);
                }}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200/90 bg-white/90 text-[#64748B] transition-colors hover:border-slate-300 hover:text-[#111827]"
                aria-label="Help & governance guide"
                title="Help & Governance"
              >
                <HelpCircle className="h-4 w-4" />
              </button>

              {helpOpen && (
                <div className="glass-popover absolute right-0 top-full z-40 mt-2 w-72 rounded-2xl p-4">
                  <p className="font-display text-xs font-semibold text-[#111827]">
                    EXPERTOS Governance Guide
                  </p>
                  <p className="mt-1.5 text-xs leading-relaxed text-[#64748B]">
                    AI outputs distinguish extracted facts from recommendations. Qualified human
                    sign-off is required before external filings, customs release, or coverage
                    determinations.
                  </p>
                  <div className="mt-3 space-y-1.5 border-t border-slate-200/80 pt-2.5 text-xs">
                    <div className="flex items-center justify-between text-[#64748B]">
                      <span>Quick search</span>
                      <kbd className="rounded border border-slate-200 bg-[#F8FAFC] px-1.5 py-0.5 font-mono text-[10px]">
                        ⌘K / Ctrl+K
                      </kbd>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setHelpOpen(false);
                        onNavigate('knowledge');
                      }}
                      className="mt-1 flex w-full items-center justify-between rounded-lg bg-[#F8FAFC] px-2.5 py-1.5 text-left font-medium text-[#0F766E] hover:bg-teal-50"
                    >
                      <span>Open Knowledge Center & Tests</span>
                      <ChevronRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* User Profile Popover */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setProfileMenuOpen((v) => !v);
                  setSearchOpen(false);
                  setWorkspaceMenuOpen(false);
                  setNotificationsOpen(false);
                  setHelpOpen(false);
                }}
                className="flex h-8 items-center gap-2 rounded-lg border border-slate-200/90 bg-white/90 px-2 text-xs transition-colors hover:border-slate-300"
                aria-label="Account menu"
              >
                <span className="flex h-5 w-5 items-center justify-center rounded-full bg-teal-50 font-display text-[10px] font-bold text-[#0F766E]">
                  {initials}
                </span>
                <span className="hidden xl:inline max-w-[100px] truncate font-medium text-[#111827]">
                  {user.fullName.split(' ')[0]}
                </span>
              </button>

              {profileMenuOpen && (
                <div className="glass-popover absolute right-0 top-full z-40 mt-2 w-60 rounded-2xl p-2">
                  <div className="border-b border-slate-200/80 px-2.5 py-2">
                    <p className="truncate text-xs font-semibold text-[#111827]">{user.fullName}</p>
                    <p className="truncate text-[11px] text-[#64748B]">{user.email}</p>
                    <p className="mt-1 text-[11px] capitalize text-[#0F766E]">
                      {activeOrg.name} · {activeRole}
                    </p>
                  </div>
                  <div className="mt-1 space-y-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        setProfileMenuOpen(false);
                        onNavigate('settings', 'team');
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-[#111827] hover:bg-[#F8FAFC]"
                    >
                      <Settings className="h-3.5 w-3.5 text-[#64748B]" />
                      <span>Organization & Team</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setProfileMenuOpen(false);
                        onNavigate('settings', 'billing');
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-[#111827] hover:bg-[#F8FAFC]"
                    >
                      <Briefcase className="h-3.5 w-3.5 text-[#64748B]" />
                      <span>Billing & Subscription</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setProfileMenuOpen(false);
                        onOpenNewOrg();
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-[#111827] hover:bg-[#F8FAFC]"
                    >
                      <Plus className="h-3.5 w-3.5 text-[#64748B]" />
                      <span>Create / Join Organization</span>
                    </button>
                    <div className="my-1 border-t border-slate-200/80" />
                    <button
                      type="button"
                      onClick={() => {
                        setProfileMenuOpen(false);
                        onSignOut();
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-rose-700 hover:bg-rose-50/70"
                    >
                      <LogOut className="h-3.5 w-3.5" />
                      <span>Sign Out</span>
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Primary CTA */}
            {primaryAction && (
              <button
                type="button"
                onClick={primaryAction.onClick}
                className="flex h-8 items-center gap-1.5 rounded-lg bg-[#0F766E] px-3 text-xs font-medium text-white shadow-2xs transition-colors hover:bg-[#115E59] whitespace-nowrap shrink-0"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{primaryAction.label}</span>
              </button>
            )}
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1380px] flex-1 px-4 py-6 sm:px-6 lg:px-8">
          {children}
        </main>
      </div>
    </div>
  );
}
