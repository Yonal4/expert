import React, { useState } from 'react';
import { ArrowRight, Check, Lock, ShieldCheck } from 'lucide-react';
import { INDUSTRY_LIST } from '../../shared/industries';
import type { AuthSessionPayload } from '../../shared/types';
import { INDUSTRY_THEME } from '../components/ui/DataCharts';
import { BrandLogo, ErrorBanner } from '../components/ui/Primitives';
import { apiClient } from '../services/apiClient';

export function AuthScreen({
  onAuthenticated,
}: {
  onAuthenticated: (session: AuthSessionPayload) => void;
}) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [fullName, setFullName] = useState('');
  const [title, setTitle] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const session =
        mode === 'login'
          ? await apiClient.login({ email, password })
          : await apiClient.register({ fullName, email, password, title });
      onAuthenticated(session);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="expertos-auth min-h-screen bg-white text-[#111827] lg:grid lg:grid-cols-12">
      {/* Left Architectural Context Column */}
      <div className="relative border-b border-slate-200/75 bg-[#F8FAFC] px-8 py-10 lg:col-span-5 lg:flex lg:flex-col lg:justify-between lg:border-b-0 lg:border-r lg:px-12 lg:py-14">
        <div>
          <BrandLogo />

          <div className="mt-12 max-w-md">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#059669]">
              AI Expert Workforce Platform
            </p>
            <h1 className="mt-3 font-display text-3xl font-bold tracking-tight text-[#111827] text-balance">
              Turn ordinary workers into experts.
            </h1>
            <p className="mt-4 text-sm leading-relaxed text-[#64748B]">
              One human-supervised intelligence platform for document-heavy, rule-based
              operations—combining source-linked AI guidance, deterministic validation, and
              auditable specialist approval.
            </p>
          </div>

          <div className="mt-10 border-t border-slate-200/80 pt-8">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
              Four specialized industry workspaces
            </p>
            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
              {INDUSTRY_LIST.map((ind) => {
                const theme = INDUSTRY_THEME[ind.id];
                const Icon = theme.icon;
                return (
                  <div
                    key={ind.id}
                    className="rounded-xl border border-slate-200/80 bg-white p-3.5 transition-colors hover:border-slate-300"
                  >
                    <div className="flex items-center justify-between">
                      <span
                        className={`inline-flex h-7 w-7 items-center justify-center rounded-lg border ${theme.softBg} ${theme.softBorder} ${theme.iconText}`}
                      >
                        <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                      </span>
                      <span className="font-mono text-[11px] font-medium text-[#64748B]">
                        {ind.code}
                      </span>
                    </div>
                    <p className="mt-2.5 text-xs font-semibold text-[#111827]">{ind.name}</p>
                    <p className="mt-0.5 text-[11px] text-[#64748B]">{ind.shortName}</p>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        <div className="mt-10 space-y-2.5 border-t border-slate-200/80 pt-6 text-xs text-[#64748B]">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="h-4 w-4 shrink-0 text-[#059669]" aria-hidden="true" />
            <span>Regulated decisions remain under authorized human approval.</span>
          </div>
          <div className="flex items-center gap-2.5">
            <Lock className="h-4 w-4 shrink-0 text-[#059669]" aria-hidden="true" />
            <span>Tenant-isolated workspaces · No cross-customer training by default.</span>
          </div>
        </div>
      </div>

      {/* Right Authentication Form Column */}
      <div className="flex items-center justify-center bg-white px-6 py-12 lg:col-span-7 lg:px-16">
        <div className="surface-card w-full max-w-md rounded-2xl p-8">
          <div className="flex items-center gap-1 rounded-xl bg-[#F1F5F9] p-1">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError(null);
              }}
              className={`flex-1 rounded-lg py-2 text-xs font-semibold transition-all whitespace-nowrap ${
                mode === 'login'
                  ? 'bg-white text-[#111827] shadow-2xs'
                  : 'text-[#64748B] hover:text-[#111827]'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setError(null);
              }}
              className={`flex-1 rounded-lg py-2 text-xs font-semibold transition-all whitespace-nowrap ${
                mode === 'register'
                  ? 'bg-white text-[#111827] shadow-2xs'
                  : 'text-[#64748B] hover:text-[#111827]'
              }`}
            >
              Create Account
            </button>
          </div>

          <div className="mt-6">
            <h2 className="font-display text-xl font-bold text-[#111827]">
              {mode === 'login' ? 'Access your organization workspace' : 'Create an EXPERTOS account'}
            </h2>
            <p className="mt-1 text-sm text-[#64748B]">
              {mode === 'login'
                ? 'Sign in with your work credentials to resume active cases.'
                : 'Register your profile to create or join a tenant-isolated workspace.'}
            </p>
          </div>

          {error && (
            <div className="mt-5">
              <ErrorBanner message={error} onDismiss={() => setError(null)} />
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            {mode === 'register' && (
              <>
                <div>
                  <label htmlFor="auth-fullname" className="block text-xs font-medium text-[#111827]">
                    Full Name
                  </label>
                  <input
                    id="auth-fullname"
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Jordan Alvarez"
                    className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-[#111827] placeholder-[#94A3B8] transition-colors focus:border-[#059669] focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="auth-title" className="block text-xs font-medium text-[#111827]">
                    Role / Job Title
                  </label>
                  <input
                    id="auth-title"
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Trade Operations Lead"
                    className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-[#111827] placeholder-[#94A3B8] transition-colors focus:border-[#059669] focus:outline-none"
                  />
                </div>
              </>
            )}

            <div>
              <label htmlFor="auth-email" className="block text-xs font-medium text-[#111827]">
                Work Email
              </label>
              <input
                id="auth-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@company.com"
                className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-[#111827] placeholder-[#94A3B8] transition-colors focus:border-[#059669] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="auth-password" className="block text-xs font-medium text-[#111827]">
                Password{' '}
                {mode === 'register' && (
                  <span className="text-[#64748B]">(minimum 8 characters)</span>
                )}
              </label>
              <input
                id="auth-password"
                type="password"
                required
                minLength={mode === 'register' ? 8 : 1}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-[#111827] placeholder-[#94A3B8] transition-colors focus:border-[#059669] focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl bg-[#059669] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#047857] disabled:opacity-60"
            >
              <span>
                {loading ? 'Authenticating...' : mode === 'login' ? 'Sign In' : 'Create Account'}
              </span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </form>

          <div className="mt-6 space-y-2 border-t border-slate-200/75 pt-5 text-xs text-[#64748B]">
            <div className="flex items-center gap-2">
              <Check className="h-3.5 w-3.5 shrink-0 text-[#059669]" aria-hidden="true" />
              <span>Passwords hashed server-side using scrypt</span>
            </div>
            <div className="flex items-center gap-2">
              <Check className="h-3.5 w-3.5 shrink-0 text-[#059669]" aria-hidden="true" />
              <span>New organizations start cleanly with zero synthetic customer records</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
