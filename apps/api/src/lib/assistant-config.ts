import { looksLikeGoogleKey } from './ai-config.js';

/**
 * Krama, the shopping assistant: runs on Google Gemini. Uses GEMINI_API_KEY (or a Google key placed in
 * ANTHROPIC_API_KEY by mistake). Off when there is no Google key or ASSISTANT=off.
 *
 *   ASSISTANT_MODEL       Gemini model for chat (default gemini-3.5-flash-lite: answers in about a second and stays within
 *                         free-tier limits; busy or over-quota models fall back to the next one automatically)
 *   SUPPORT_CONTACT_URL   "Talk to a person" link, e.g. https://t.me/your_shop (optional)
 *   SUPPORT_EMAIL         Support email address (optional)
 */
export type AssistantConfig = {
  enabled: boolean;
  key: string;
  model: string;
  support: { url: string; email: string };
};

export function resolveAssistantConfig(env: Record<string, string | undefined>): AssistantConfig {
  const anthropicKey = (env.ANTHROPIC_API_KEY ?? '').trim();
  const key = (env.GEMINI_API_KEY ?? '').trim() || (looksLikeGoogleKey(anthropicKey) ? anthropicKey : '');
  const url = (env.SUPPORT_CONTACT_URL ?? '').trim();
  const email = (env.SUPPORT_EMAIL ?? '').trim();
  return {
    enabled: !!key && (env.ASSISTANT ?? '').trim().toLowerCase() !== 'off',
    key,
    model: (env.ASSISTANT_MODEL || 'gemini-3.5-flash-lite').trim(),
    support: {
      // Only http(s) links are offered to customers.
      url: /^https?:\/\/\S+$/i.test(url) ? url : '',
      email: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : '',
    },
  };
}
