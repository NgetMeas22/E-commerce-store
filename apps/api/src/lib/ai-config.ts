export type AiProvider = 'anthropic' | 'gemini';

export type AiConfig = {
  enabled: boolean;
  provider: AiProvider | null;
  key: string;
  model: string;
  /** Which env variable holds the key (for error messages). */
  keyVar: 'ANTHROPIC_API_KEY' | 'GEMINI_API_KEY';
  /** A Google key was put in ANTHROPIC_API_KEY; it still works, but the API logs a hint at startup. */
  misplacedKey: boolean;
};

/** Google AI Studio keys start with "AQ." (current) or "AIza" (older). Anthropic keys start with "sk-ant-". */
export const looksLikeGoogleKey = (key: string) => /^(AQ\.|AIza)/.test(key);

/**
 * Choose the AI provider for product drafts from the environment:
 * AI_PROVIDER wins when set; otherwise a Claude key, then a Gemini key.
 */
export function resolveAiConfig(env: Record<string, string | undefined>): AiConfig {
  const anthropicKey = (env.ANTHROPIC_API_KEY ?? '').trim();
  const googleInAnthropic = looksLikeGoogleKey(anthropicKey);
  const geminiKey = (env.GEMINI_API_KEY ?? '').trim() || (googleInAnthropic ? anthropicKey : '');
  const claudeKey = googleInAnthropic ? '' : anthropicKey;

  const wanted = env.AI_PROVIDER === 'gemini' || env.AI_PROVIDER === 'anthropic' ? env.AI_PROVIDER : null;
  const provider: AiProvider | null = wanted ?? (claudeKey ? 'anthropic' : geminiKey ? 'gemini' : null);
  const key = provider === 'anthropic' ? claudeKey : provider === 'gemini' ? geminiKey : '';
  return {
    enabled: !!provider && !!key,
    provider,
    key,
    model: provider === 'gemini' ? (env.GEMINI_MODEL ?? 'gemini-3.8-flash') : (env.AI_MODEL ?? 'claude-opus-5-5'),
    keyVar: provider === 'gemini' && !googleInAnthropic ? 'GEMINI_API_KEY' : 'ANTHROPIC_API_KEY',
    misplacedKey: provider === 'gemini' && googleInAnthropic && !(env.GEMINI_API_KEY ?? '').trim(),
  };
}
