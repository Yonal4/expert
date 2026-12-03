import { connectorRegistry } from './connectorFramework';
import { GoogleGmailAdapter } from './googleGmailAdapter';
import { GoogleWorkspaceAdapter } from './googleWorkspaceAdapter';
import { resolveOAuthUrls } from './oauthConfig';
import { ShopifyAdapter } from './shopifyAdapter';

export const googleGmailAdapter = new GoogleGmailAdapter();
export const googleDriveAdapter = new GoogleWorkspaceAdapter('google-drive');
export const googleCalendarAdapter = new GoogleWorkspaceAdapter('google-calendar');
export const shopifyAdapter = new ShopifyAdapter();

export function registerIntegrationAdapters(): void {
  for (const adapter of [
    googleGmailAdapter,
    googleDriveAdapter,
    googleCalendarAdapter,
    shopifyAdapter,
  ]) {
    if (!connectorRegistry.get(adapter.provider.id)) {
      connectorRegistry.register(adapter);
    }
  }
}

export function integrationOAuthRedirectUri(providerId: string): string {
  const raw = resolveOAuthUrls(process.env).redirectBaseUri;
  if (!raw) {
    throw new Error('Platform service is not configured (INTEGRATIONS_OAUTH_REDIRECT_URI).');
  }
  const configured = new URL(raw.replace(/\/$/, ''));
  const callback = '/api/v1/integrations/oauth/callback';
  const index = configured.pathname.lastIndexOf(callback);
  if (index < 0) return configured.toString();
  const prefix = configured.pathname.slice(0, index + callback.length);
  const suffix = configured.pathname.slice(prefix.length);
  const suffixProvider =
    suffix.length > 1 &&
    suffix[0] === '/' &&
    !suffix.slice(1).includes('/') &&
    /^[a-z0-9-]+$/.test(suffix.slice(1));
  if (!suffix || suffixProvider) configured.pathname = `${prefix}/${providerId}`;
  return configured.toString();
}
