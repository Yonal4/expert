import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Bell,
  BookOpen,
  Briefcase,
  Building2,
  Calculator,
  Calendar,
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
  Mail,
  Menu,
  MessageSquareText,
  PanelLeftClose,
  PanelLeftOpen,
  Plug,
  Plus,
  Search,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Moon,
  Sun,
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
  | 'email_operations'
  | 'calendar'
  | 'analytics'
  | 'integrations'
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
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    if (typeof window === 'undefined') return 'light';
    return window.localStorage.getItem('expertos-theme') === 'dark' ? 'dark' : 'light';
  });

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const headerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    window.localStorage.setItem('expertos-theme', theme);
  }, [theme]);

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
        setOrgMenuOpen(false);
        setProfileMenuOpen(false);
        setTimeout(() => searchInputRef.current?.focus(), 20);
      } else if (e.key === 'Escape') {
        setSearchOpen(false);
        setNotificationsOpen(false);
        setHelpOpen(false);
        setOrgMenuOpen(false);
        setProfileMenuOpen(false);
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (headerRef.current && !headerRef.current.contains(e.target as Node)) {
        setOrgMenuOpen(false);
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
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'trade', route: 'trade', label: 'Trade', icon: Ship },
    { id: 'claims', route: 'claims', label: 'Claims', icon: ShieldAlert },
    { id: 'medical', route: 'medical', label: 'Medical', icon: Stethoscope },
    { id: 'finance', route: 'finance', label: 'Finance', icon: Calculator },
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
    { route: 'email_operations', label: 'Email Operations', icon: Mail },
    { route: 'calendar', label: 'Smart Calendar', icon: Calendar },
    { route: 'knowledge', label: 'Knowledge Center', icon: BookOpen },
    {
      route: 'approvals',
      label: 'Human Review Queue',
      icon: CheckSquare,
      badgeCount: pendingApprovalsCount,
    },
    { route: 'analytics', label: 'Reports & Analytics', icon: BarChart3 },
  ];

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
      { route: 'email_operations' as NavRoute, label: 'Email Operations', hint: 'Gmail inbox, AI drafts & send approvals' },
      { route: 'calendar' as NavRoute, label: 'Smart Calendar', hint: 'Meetings, deadlines & case links' },
      { route: 'approvals' as NavRoute, label: 'Human Review Queue', hint: 'Pending approvals' },
      { route: 'knowledge' as NavRoute, label: 'Knowledge Center', hint: 'SOPs & Test Suite' },
      { route: 'analytics' as NavRoute, label: 'Reports & Analytics', hint: 'Validation metrics' },
      { route: 'integrations' as NavRoute, label: 'Integrations Center', hint: 'Google, Shopify & external apps' },
      { route: 'settings' as NavRoute, label: 'Settings & Team', hint: 'Team, org & billing' },
    ]
      .filter((n) => !q || n.label.toLowerCase().includes(q) || n.hint.toLowerCase().includes(q))
      .slice(0, 6);

    return { matchedCases, matchedDocs, matchedNav };
  }, [searchQuery, cases, documents]);

  const navLinkClass = (active: boolean, collapsed: boolean) =>
    `group relative flex w-full items-center ${
      collapsed ? 'justify-center px-2' : 'justify-between px-2.5'
    } gap-2.5 rounded-xl py-1.5 text-left text-[13px] transition-all duration-150 ${
      active
        ? 'bg-emerald-500/[0.08] text-[#047857] font-semibold'
        : 'text-[#475569] font-medium hover:bg-[#F8FAFC] hover:text-[#111827]'
    }`;

  const renderActiveBar = (active: boolean, collapsed: boolean) =>
    active && !collapsed ? (
      <span
        aria-hidden="true"
        className="absolute left-0 top-1/2 h-4 w-[2.5px] -translate-y-1/2 rounded-r-full bg-[#059669]"
      />
    ) : null;

  const renderSidebar = (isMobile = false) => {
    const collapsed = isMobile ? false : sidebarCollapsed;

    return (
      <div className="flex h-full flex-col border-r border-slate-200/75 bg-white text-[#111827]">
        {/* Brand & Collapse */}
        <div
          className={`flex h-16 items-center ${
            collapsed ? 'justify-center px-2' : 'justify-between px-4'
          }`}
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
                className="rounded-lg p-1.5 text-[#94A3B8] transition-colors hover:bg-[#F8FAFC] hover:text-[#111827]"
                title="Collapse sidebar"
                aria-label="Collapse sidebar"
              >
                <PanelLeftClose className="h-4 w-4" />
              </button>
            )
          )}
        </div>

        {!isMobile && collapsed && (
          <div className="flex justify-center pb-2">
            <button
              type="button"
              onClick={() => setSidebarCollapsed(false)}
              className="rounded-lg p-1.5 text-[#94A3B8] transition-colors hover:bg-[#F8FAFC] hover:text-[#111827]"
              title="Expand sidebar"
              aria-label="Expand sidebar"
            >
              <PanelLeftOpen className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* Compact Navigation */}
        <nav className="flex-1 space-y-5 overflow-y-auto px-2.5 py-2">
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
              {renderActiveBar(currentRoute === 'overview', collapsed)}
              <span className="flex items-center gap-2.5 truncate">
                <LayoutDashboard
                  className={`h-4 w-4 shrink-0 ${
                    currentRoute === 'overview'
                      ? 'text-[#059669]'
                      : 'text-[#64748B] group-hover:text-[#111827]'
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
              title="All Industry Workspaces"
              className={navLinkClass(currentRoute === 'workspaces', collapsed)}
            >
              {renderActiveBar(currentRoute === 'workspaces', collapsed)}
              <span className="flex items-center gap-2.5 truncate">
                <Layers
                  className={`h-4 w-4 shrink-0 ${
                    currentRoute === 'workspaces'
                      ? 'text-[#059669]'
                      : 'text-[#64748B] group-hover:text-[#111827]'
                  }`}
                />
                {!collapsed && <span className="truncate">Workspaces</span>}
              </span>
            </button>
          </div>

          <div>
            {!collapsed && (
              <p className="px-2.5 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-[#94A3B8]">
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
                    title={`EXPERTOS ${item.label}`}
                    className={navLinkClass(active, collapsed)}
                  >
                    {renderActiveBar(active, collapsed)}
                    <span className="flex items-center gap-2.5 truncate">
                      <Icon
                        className={`h-4 w-4 shrink-0 ${
                          active ? theme.iconText : 'text-[#64748B] group-hover:text-[#111827]'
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
              <p className="px-2.5 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-[#94A3B8]">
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
                    {renderActiveBar(isActive, collapsed)}
                    <span className="flex items-center gap-2.5 truncate">
                      <Icon
                        className={`h-4 w-4 shrink-0 ${
                          isActive
                            ? 'text-[#059669]'
                            : 'text-[#64748B] group-hover:text-[#111827]'
                        }`}
                      />
                      {!collapsed && <span className="truncate">{item.label}</span>}
                    </span>
                    {!collapsed && typeof item.badgeCount === 'number' && item.badgeCount > 0 && (
                      <span className="rounded-md bg-amber-500/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-800 tabular-nums">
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
              <p className="px-2.5 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-[#94A3B8]">
                Governance
              </p>
            )}
            <div className="space-y-0.5">
              <button
                type="button"
                onClick={() => {
                  onNavigate('integrations');
                  setMobileMenuOpen(false);
                }}
                title="Integrations"
                className={navLinkClass(currentRoute === 'integrations', collapsed)}
              >
                {renderActiveBar(currentRoute === 'integrations', collapsed)}
                <span className="flex items-center gap-2.5 truncate">
                  <Plug
                    className={`h-4 w-4 shrink-0 ${
                      currentRoute === 'integrations'
                        ? 'text-[#059669]'
                        : 'text-[#64748B] group-hover:text-[#111827]'
                    }`}
                  />
                  {!collapsed && <span className="truncate">Integrations</span>}
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onNavigate('settings', 'team');
                  setMobileMenuOpen(false);
                }}
                title="Settings & Team"
                className={navLinkClass(currentRoute === 'settings', collapsed)}
              >
                {renderActiveBar(currentRoute === 'settings', collapsed)}
                <span className="flex items-center gap-2.5 truncate">
                  <Settings
                    className={`h-4 w-4 shrink-0 ${
                      currentRoute === 'settings'
                        ? 'text-[#059669]'
                        : 'text-[#64748B] group-hover:text-[#111827]'
                    }`}
                  />
                  {!collapsed && <span className="truncate">Settings & Team</span>}
                </span>
              </button>
            </div>
          </div>
        </nav>

        {/* Compact Account Footer */}
        <div className="border-t border-slate-200/75 p-3">
          <div
            className={`flex items-center ${
              collapsed ? 'justify-center' : 'justify-between gap-2'
            }`}
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-emerald-200/80 bg-emerald-50/70 font-display text-[11px] font-bold text-[#047857]">
                {initials}
              </div>
              {!collapsed && (
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold text-[#111827]">{user.fullName}</p>
                  <p className="truncate text-[11px] capitalize text-[#64748B]">{activeRole}</p>
                </div>
              )}
            </div>
            {!collapsed && (
              <button
                type="button"
                onClick={onSignOut}
                className="rounded-lg p-1.5 text-[#94A3B8] transition-colors hover:bg-[#F8FAFC] hover:text-[#111827]"
                title="Sign out"
                aria-label="Sign out"
              >
                <LogOut className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="expertos-app flex min-h-screen bg-white text-[#111827]" data-theme={theme}>
      {/* Desktop Minimal Collapsible White Sidebar */}
      <aside
        className={`hidden shrink-0 transition-[width] duration-200 ease-out lg:block ${
          sidebarCollapsed ? 'w-[68px]' : 'w-[236px]'
        }`}
      >
        <div className="sticky top-0 h-screen">{renderSidebar(false)}</div>
      </aside>

      {/* Mobile / Tablet Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="w-[260px] shrink-0 shadow-2xl">{renderSidebar(true)}</div>
          <div
            className="flex-1 bg-slate-900/15 backdrop-blur-[2px]"
            onClick={() => setMobileMenuOpen(false)}
          />
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex min-w-0 flex-1 flex-col bg-white">
        {/* Floating Translucent Glass Header */}
        <div className="sticky top-3 z-30 mx-4 mt-3 sm:mx-6 lg:mx-8">
          <header
            ref={headerRef}
            className="glass-header mx-auto flex h-13 max-w-[1380px] items-center justify-between gap-3 rounded-2xl px-3.5 sm:px-4"
          >
            {/* Left: Mobile Trigger + Breadcrumbs */}
            <div className="flex min-w-0 items-center gap-2.5">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                className="rounded-lg p-1.5 text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#111827] lg:hidden"
                aria-label="Open navigation menu"
              >
                <Menu className="h-4.5 w-4.5" />
              </button>

              <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5 text-xs">
                {breadcrumbs.map((crumb, idx) => {
                  const isLast = idx === breadcrumbs.length - 1;
                  return (
                    <React.Fragment key={`${crumb}-${idx}`}>
                      {idx > 0 && (
                        <ChevronRight
                          className="h-3.5 w-3.5 shrink-0 text-[#CBD5E1]"
                          aria-hidden="true"
                        />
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
                {breadcrumbs.length === 1 && (
                  <span className="truncate font-semibold text-[#111827] sm:hidden">
                    {pageTitle}
                  </span>
                )}
              </nav>
            </div>

            {/* Right: Search, Organization Switcher, Notifications, Help, Profile, CTA */}
            <div className="flex items-center gap-2 shrink-0">
              {/* Global Search */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    const next = !searchOpen;
                    setSearchOpen(next);
                    setNotificationsOpen(false);
                    setHelpOpen(false);
                    setOrgMenuOpen(false);
                    setProfileMenuOpen(false);
                    if (next) setTimeout(() => searchInputRef.current?.focus(), 20);
                  }}
                  className="flex h-8 items-center justify-between gap-2 rounded-xl border border-slate-200/90 bg-[#F8FAFC]/80 px-2.5 text-xs text-[#64748B] transition-colors hover:border-slate-300 hover:bg-white hover:text-[#111827] sm:w-44 md:w-52"
                  aria-label="Global search"
                >
                  <span className="flex items-center gap-1.5 truncate">
                    <Search className="h-3.5 w-3.5 shrink-0 text-[#64748B]" />
                    <span className="hidden sm:inline truncate">Search...</span>
                  </span>
                  <kbd className="hidden md:inline-flex items-center rounded-md border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-[10px] text-[#64748B]">
                    ⌘K
                  </kbd>
                </button>

                {searchOpen && (
                  <div className="glass-popover fixed left-4 right-4 top-[72px] z-40 rounded-2xl p-3 sm:absolute sm:left-auto sm:right-0 sm:top-full sm:mt-2 sm:w-[420px]">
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
                              className="flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-xs transition-colors hover:bg-[#F8FAFC]"
                            >
                              <div className="min-w-0">
                                <p className="truncate font-medium text-[#111827]">{c.title}</p>
                                <p className="font-mono text-[11px] text-[#64748B]">
                                  {c.referenceCode} · {c.industry}
                                </p>
                              </div>
                              <span className="text-[11px] font-medium text-[#059669] shrink-0">
                                Open
                              </span>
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
                              className="flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-xs transition-colors hover:bg-[#F8FAFC]"
                            >
                              <div className="min-w-0">
                                <p className="truncate font-medium text-[#111827]">{d.fileName}</p>
                                <p className="text-[11px] text-[#64748B]">
                                  {d.classification} · {d.industry}
                                </p>
                              </div>
                              <span className="text-[11px] font-medium text-[#059669] shrink-0">
                                View
                              </span>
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
                              className="flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-left text-xs transition-colors hover:bg-[#F8FAFC]"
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

              {/* Organization Switcher */}
              <div className="relative hidden md:block">
                <button
                  type="button"
                  onClick={() => {
                    setOrgMenuOpen((v) => !v);
                    setSearchOpen(false);
                    setNotificationsOpen(false);
                    setHelpOpen(false);
                    setProfileMenuOpen(false);
                  }}
                  className="flex h-8 items-center gap-1.5 rounded-xl border border-slate-200/90 bg-white px-2.5 text-xs font-medium text-[#111827] transition-colors hover:border-slate-300 hover:bg-[#F8FAFC] whitespace-nowrap"
                  aria-label="Switch organization"
                >
                  <Building2 className="h-3.5 w-3.5 text-[#059669]" />
                  <span className="max-w-[140px] truncate">{activeOrg.name}</span>
                  <ChevronDown className="h-3.5 w-3.5 text-[#64748B]" />
                </button>

                {orgMenuOpen && (
                  <div className="glass-popover absolute right-0 top-full z-40 mt-2 w-64 rounded-2xl p-1.5">
                    <p className="px-2.5 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-[#94A3B8]">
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
                          className={`flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-xs transition-colors hover:bg-[#F8FAFC] ${
                            selected ? 'font-semibold text-[#047857]' : 'text-[#111827]'
                          }`}
                        >
                          <div className="min-w-0">
                            <p className="truncate">{item.organization.name}</p>
                            <p className="text-[11px] capitalize text-[#64748B]">
                              {item.role} · {item.organization.plan}
                            </p>
                          </div>
                          {selected && <Check className="h-3.5 w-3.5 shrink-0 text-[#059669]" />}
                        </button>
                      );
                    })}
                    <div className="my-1 border-t border-slate-200/75" />
                    <button
                      type="button"
                      onClick={() => {
                        setOrgMenuOpen(false);
                        onOpenNewOrg();
                      }}
                      className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-xs font-medium text-[#047857] hover:bg-emerald-50/70"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>Create or Join Organization</span>
                    </button>
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => setTheme((current) => current === 'light' ? 'dark' : 'light')}
                className="expertos-theme-toggle flex h-8 w-8 items-center justify-center rounded-xl border border-slate-200/90 bg-white text-[#64748B] transition-colors hover:border-slate-300 hover:bg-[#F8FAFC] hover:text-[#111827]"
                aria-label={`Switch to ${theme === 'light' ? 'dark' : 'light'} theme`}
                title={`Switch to ${theme === 'light' ? 'dark' : 'light'} theme`}
              >
                {theme === 'light' ? <Moon className="h-3.5 w-3.5" /> : <Sun className="h-3.5 w-3.5" />}
              </button>

              {/* Notifications */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setNotificationsOpen((v) => !v);
                    setSearchOpen(false);
                    setOrgMenuOpen(false);
                    setHelpOpen(false);
                    setProfileMenuOpen(false);
                  }}
                  className="relative flex h-8 w-8 items-center justify-center rounded-xl border border-slate-200/90 bg-white text-[#64748B] transition-colors hover:border-slate-300 hover:bg-[#F8FAFC] hover:text-[#111827]"
                  aria-label="Notifications"
                  title="Notifications"
                >
                  <Bell className="h-3.5 w-3.5" />
                  {notifications.length > 0 && (
                    <span className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-md bg-[#059669] px-1 font-mono text-[10px] font-semibold text-white">
                      {notifications.length}
                    </span>
                  )}
                </button>

                {notificationsOpen && (
                  <div className="glass-popover fixed left-4 right-4 top-[72px] z-40 rounded-2xl p-3 sm:absolute sm:left-auto sm:right-0 sm:top-full sm:mt-2 sm:w-80">
                    <div className="flex items-center justify-between border-b border-slate-200/75 pb-2">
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
                              <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#059669]" />
                            )}
                            <div className="min-w-0">
                              <p className="truncate text-xs font-medium text-[#111827]">{n.title}</p>
                              <p className="text-[11px] capitalize text-[#64748B]">{n.meta}</p>
                            </div>
                          </button>
                        ))
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Help / Governance Guide */}
              <div className="relative hidden sm:block">
                <button
                  type="button"
                  onClick={() => {
                    setHelpOpen((v) => !v);
                    setSearchOpen(false);
                    setOrgMenuOpen(false);
                    setNotificationsOpen(false);
                    setProfileMenuOpen(false);
                  }}
                  className="flex h-8 w-8 items-center justify-center rounded-xl border border-slate-200/90 bg-white text-[#64748B] transition-colors hover:border-slate-300 hover:bg-[#F8FAFC] hover:text-[#111827]"
                  aria-label="Help & governance guide"
                  title="Help & Governance"
                >
                  <HelpCircle className="h-3.5 w-3.5" />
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
                    <div className="mt-3 space-y-1.5 border-t border-slate-200/75 pt-2.5 text-xs">
                      <div className="flex items-center justify-between text-[#64748B]">
                        <span>Quick search</span>
                        <kbd className="rounded-md border border-slate-200 bg-[#F8FAFC] px-1.5 py-0.5 font-mono text-[10px]">
                          ⌘K / Ctrl+K
                        </kbd>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setHelpOpen(false);
                          onNavigate('knowledge');
                        }}
                        className="mt-1 flex w-full items-center justify-between rounded-xl bg-[#F8FAFC] px-2.5 py-1.5 text-left font-medium text-[#047857] hover:bg-emerald-50/70"
                      >
                        <span>Open Knowledge Center & Tests</span>
                        <ChevronRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Profile Menu */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setProfileMenuOpen((v) => !v);
                    setSearchOpen(false);
                    setOrgMenuOpen(false);
                    setNotificationsOpen(false);
                    setHelpOpen(false);
                  }}
                  className="flex h-8 items-center gap-2 rounded-xl border border-slate-200/90 bg-white px-2 text-xs transition-colors hover:border-slate-300 hover:bg-[#F8FAFC]"
                  aria-label="Account menu"
                >
                  <span className="flex h-5 w-5 items-center justify-center rounded-md bg-emerald-50 font-display text-[10px] font-bold text-[#047857]">
                    {initials}
                  </span>
                  <span className="hidden xl:inline max-w-[96px] truncate font-medium text-[#111827]">
                    {user.fullName.split(' ')[0]}
                  </span>
                </button>

                {profileMenuOpen && (
                  <div className="glass-popover absolute right-0 top-full z-40 mt-2 w-60 rounded-2xl p-2">
                    <div className="border-b border-slate-200/75 px-2.5 py-2">
                      <p className="truncate text-xs font-semibold text-[#111827]">
                        {user.fullName}
                      </p>
                      <p className="truncate text-[11px] text-[#64748B]">{user.email}</p>
                      <p className="mt-1 text-[11px] capitalize text-[#047857]">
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
                        className="flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-xs text-[#111827] hover:bg-[#F8FAFC]"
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
                        className="flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-xs text-[#111827] hover:bg-[#F8FAFC]"
                      >
                        <Briefcase className="h-3.5 w-3.5 text-[#64748B]" />
                        <span>Billing & Subscription</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setProfileMenuOpen(false);
                          onNavigate('integrations');
                        }}
                        className="flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-xs text-[#111827] hover:bg-[#F8FAFC]"
                      >
                        <Plug className="h-3.5 w-3.5 text-[#64748B]" />
                        <span>Integrations Center</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setProfileMenuOpen(false);
                          onNavigate('settings', 'integrations');
                        }}
                        className="flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-xs text-[#111827] hover:bg-[#F8FAFC]"
                      >
                        <Building2 className="h-3.5 w-3.5 text-[#64748B]" />
                        <span>Infrastructure Status</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setProfileMenuOpen(false);
                          onOpenNewOrg();
                        }}
                        className="flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-xs text-[#111827] hover:bg-[#F8FAFC]"
                      >
                        <Plus className="h-3.5 w-3.5 text-[#64748B]" />
                        <span>Create / Join Organization</span>
                      </button>
                      <div className="my-1 border-t border-slate-200/75" />
                      <button
                        type="button"
                        onClick={() => {
                          setProfileMenuOpen(false);
                          onSignOut();
                        }}
                        className="flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-xs text-rose-700 hover:bg-rose-50/70"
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
                  className="flex h-8 items-center gap-1.5 rounded-xl bg-[#059669] px-3 text-xs font-semibold text-white transition-colors hover:bg-[#047857] whitespace-nowrap shrink-0"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">{primaryAction.label}</span>
                  <span className="sm:hidden">New</span>
                </button>
              )}
            </div>
          </header>
        </div>

        <main className="mx-auto w-full max-w-[1380px] flex-1 px-4 py-7 sm:px-6 lg:px-8">
          {children}
        </main>
      </div>
    </div>
  );
}
