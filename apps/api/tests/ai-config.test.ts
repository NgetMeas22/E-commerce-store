import { describe, expect, it } from 'vitest';
import { resolveAiConfig } from '../src/lib/ai-config.js';

const CLAUDE = 'sk-ant-api03-example';
const GEMINI = 'AQ.Ab8RNexampleexampleexample';
const OLD_GEMINI = 'AIzaSyExampleExample';

describe('AI provider choice', () => {
  it('is off without keys', () => {
    expect(resolveAiConfig({})).toMatchObject({ enabled: false, provider: null });
    expect(resolveAiConfig({ ANTHROPIC_API_KEY: '', GEMINI_API_KEY: '  ' }).enabled).toBe(false);
  });

  it('uses Claude for an Anthropic key and Gemini for a Google key', () => {
    expect(resolveAiConfig({ ANTHROPIC_API_KEY: CLAUDE })).toMatchObject({ enabled: true, provider: 'anthropic', key: CLAUDE, model: 'claude-opus-5-5', keyVar: 'ANTHROPIC_API_KEY' });
    expect(resolveAiConfig({ GEMINI_API_KEY: GEMINI })).toMatchObject({ enabled: true, provider: 'gemini', key: GEMINI, model: 'gemini-3.8-flash', keyVar: 'GEMINI_API_KEY' });
    expect(resolveAiConfig({ GEMINI_API_KEY: OLD_GEMINI, GEMINI_MODEL: 'gemini-3.5-flash-lite' })).toMatchObject({ provider: 'gemini', model: 'gemini-3.5-flash-lite' });
  });

  it('recognises a Gemini key pasted into ANTHROPIC_API_KEY', () => {
    const cfg = resolveAiConfig({ ANTHROPIC_API_KEY: GEMINI });
    expect(cfg).toMatchObject({ enabled: true, provider: 'gemini', key: GEMINI, misplacedKey: true, keyVar: 'ANTHROPIC_API_KEY' });
    // ...and never sends it to Anthropic.
    expect(resolveAiConfig({ ANTHROPIC_API_KEY: GEMINI, AI_PROVIDER: 'anthropic' }).enabled).toBe(false);
  });

  it('prefers Claude when both keys are set, unless AI_PROVIDER says otherwise', () => {
    expect(resolveAiConfig({ ANTHROPIC_API_KEY: CLAUDE, GEMINI_API_KEY: GEMINI }).provider).toBe('anthropic');
    expect(resolveAiConfig({ ANTHROPIC_API_KEY: CLAUDE, GEMINI_API_KEY: GEMINI, AI_PROVIDER: 'gemini' })).toMatchObject({ provider: 'gemini', key: GEMINI });
    expect(resolveAiConfig({ GEMINI_API_KEY: GEMINI, AI_PROVIDER: 'something-else' }).provider).toBe('gemini');
  });
});
