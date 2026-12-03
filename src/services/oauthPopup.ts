import { apiClient } from './apiClient';

export async function startIntegrationOAuthPopup(params: {
  providerId: string;
  scopes: string[];
  reason: string;
  storeDomain?: string;
  onComplete: (outcome: { success: boolean; error?: string }) => void;
}): Promise<void> {
  const popup = window.open(
    'about:blank',
    'expertos-provider-install',
    'popup,width=540,height=760'
  );
  if (!popup) {
    throw new Error('Allow pop-ups for EXPERTOS to open the Google authorization window.');
  }

  let finished = false;
  let pollTimer: number | null = null;

  const cleanup = () => {
    window.removeEventListener('message', onMessage);
    if (pollTimer !== null) {
      window.clearInterval(pollTimer);
      pollTimer = null;
    }
  };

  const onMessage = (event: MessageEvent) => {
    if (event.origin !== window.location.origin || event.source !== popup) return;
    const message = event.data as {
      type?: string;
      providerId?: string;
      success?: boolean;
      error?: string;
    } | null;
    if (!message || message.type !== 'expertos.integration.oauth.complete') return;
    finished = true;
    cleanup();
    params.onComplete({
      success: Boolean(message.success),
      error: typeof message.error === 'string' ? message.error : undefined,
    });
  };

  window.addEventListener('message', onMessage);
  pollTimer = window.setInterval(() => {
    if (popup.closed && !finished) {
      cleanup();
      params.onComplete({ success: false });
    }
  }, 500);

  try {
    const result = await apiClient.requestIntegrationConnection(params.providerId, {
      scopes: params.scopes,
      reason: params.reason,
      ...(params.storeDomain ? { storeDomain: params.storeDomain } : {}),
    });
    if (result.authorizationUrl) {
      popup.location.href = String(result.authorizationUrl);
    } else {
      popup.close();
      cleanup();
      params.onComplete({
        success: false,
        error: 'Provider authorization did not return an OAuth URL.',
      });
    }
  } catch (err) {
    popup.close();
    cleanup();
    throw err;
  }
}
