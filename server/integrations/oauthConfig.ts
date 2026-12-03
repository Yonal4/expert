export function isLocalhostUrl(raw?: string): boolean {
  try {
    const url = new URL((raw ?? '').trim());
    return (
      (url.protocol === 'http:' || url.protocol === 'https:') &&
      (url.hostname === 'localhost' || url.hostname === '127.0.0.1')
    );
  } catch {
    return false;
  }
}

export function isAiStudioPreviewUrl(raw?: string): boolean {
  try {
    const url = new URL((raw ?? '').trim());
    return (
      url.protocol === 'https:' &&
      /^ais-(dev|pre)-[a-z0-9-]+\.[a-z0-9-]+\.run\.app$/i.test(url.hostname)
    );
  } catch {
    return false;
  }
}

export interface ResolvedOAuthUrls {
  appUrl: string;
  redirectBaseUri: string;
  isAiStudioPreview: boolean;
}

export function resolveOAuthUrls(
  environment: Record<string, string | undefined> = process.env
): ResolvedOAuthUrls {
  const runtimeAppUrl = environment.APP_URL?.trim();
  const isProd = (environment.NODE_ENV ?? 'development') === 'production';
  const isPreviewEnv = !isProd && isAiStudioPreviewUrl(runtimeAppUrl);

  const previewOrigin = isPreviewEnv && runtimeAppUrl ? new URL(runtimeAppUrl).origin : '';

  const configuredAppUrl = environment.EXPERTOS_APP_URL?.trim() ?? '';
  const configuredRedirect = environment.INTEGRATIONS_OAUTH_REDIRECT_URI?.trim() ?? '';

  if (isProd) {
    return {
      appUrl: configuredAppUrl,
      redirectBaseUri: configuredRedirect,
      isAiStudioPreview: false,
    };
  }

  let appUrl = configuredAppUrl;
  if (isPreviewEnv && (!configuredAppUrl || isLocalhostUrl(configuredAppUrl))) {
    appUrl = previewOrigin;
  } else if (!appUrl && runtimeAppUrl) {
    try {
      appUrl = new URL(runtimeAppUrl).origin;
    } catch {
      appUrl = '';
    }
  }

  let redirectBaseUri = configuredRedirect;
  if (isPreviewEnv && (!configuredRedirect || isLocalhostUrl(configuredRedirect))) {
    redirectBaseUri = `${previewOrigin}/api/v1/integrations/oauth/callback`;
  } else if (!redirectBaseUri && appUrl) {
    try {
      redirectBaseUri = `${new URL(appUrl).origin}/api/v1/integrations/oauth/callback`;
    } catch {
      redirectBaseUri = '';
    }
  }

  const isAiStudioPreview = Boolean(
    isPreviewEnv &&
      isAiStudioPreviewUrl(appUrl) &&
      isAiStudioPreviewUrl(redirectBaseUri) &&
      new URL(appUrl).origin === new URL(redirectBaseUri).origin
  );

  return { appUrl, redirectBaseUri, isAiStudioPreview };
}

const GOOGLE_SCOPE_EQUIVALENTS: Record<string, readonly string[]> = {
  email: ['email', 'https://www.googleapis.com/auth/userinfo.email'],
  'https://www.googleapis.com/auth/userinfo.email': [
    'email',
    'https://www.googleapis.com/auth/userinfo.email',
  ],
  profile: ['profile', 'https://www.googleapis.com/auth/userinfo.profile'],
  'https://www.googleapis.com/auth/userinfo.profile': [
    'profile',
    'https://www.googleapis.com/auth/userinfo.profile',
  ],
  'https://www.googleapis.com/auth/gmail.metadata': [
    'https://www.googleapis.com/auth/gmail.metadata',
    'https://www.googleapis.com/auth/gmail.readonly',
  ],
  'https://www.googleapis.com/auth/calendar.events.readonly': [
    'https://www.googleapis.com/auth/calendar.events.readonly',
    'https://www.googleapis.com/auth/calendar.events',
  ],
};

export function normalizeGoogleGrantedScopes(
  grantedScopes: readonly string[],
  requestedScopes: readonly string[]
): string[] {
  const normalized = new Set(grantedScopes);
  for (const requested of requestedScopes) {
    const equivalents = GOOGLE_SCOPE_EQUIVALENTS[requested];
    if (equivalents && equivalents.some((candidate) => normalized.has(candidate))) {
      normalized.add(requested);
    }
  }
  return [...normalized];
}
