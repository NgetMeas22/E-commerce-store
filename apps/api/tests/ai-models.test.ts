import { afterEach, describe, expect, it } from 'vitest';
import { geminiModelOrder, markGeminiModel, resetGeminiModelState } from '../src/modules/ai/draft.js';
import { nameSimilarity, SIMILAR_THRESHOLD, slugCandidates, slugify } from '../src/modules/admin/catalog-tools.js';

const MIN = 60_000;

describe('Gemini model fallback order', () => {
  afterEach(() => resetGeminiModelState());

  it('skips a busy model for a few minutes, then tries it again', () => {
    const now = Date.now();
    expect(geminiModelOrder(now)).toContain('gemini-3.8-flash');
    markGeminiModel('gemini-3.8-flash', 'busy', now);
    expect(geminiModelOrder(now + MIN)).not.toContain('gemini-3.8-flash');
    expect(geminiModelOrder(now + 5 * MIN + 1)).toContain('gemini-3.8-flash');
  });

  it('tries the model that last answered first, for a while', () => {
    const now = Date.now();
    markGeminiModel('gemini-3.7-flash', 'good', now);
    expect(geminiModelOrder(now + MIN)[0]).toBe('gemini-3.7-flash');
    expect(geminiModelOrder(now + 16 * MIN)[0]).not.toBe('gemini-3.7-flash');
    // A sticky model that then fails loses its place.
    markGeminiModel('gemini-3.7-flash', 'good', now);
    markGeminiModel('gemini-3.7-flash', 'busy', now);
    expect(geminiModelOrder(now + MIN)).not.toContain('gemini-3.7-flash');
  });

  it('rests missing models longer, and never returns an empty list', () => {
    const now = Date.now();
    markGeminiModel('gemini-3.1-flash-lite', 'gone', now);
    expect(geminiModelOrder(now + 30 * MIN)).not.toContain('gemini-3.1-flash-lite');
    expect(geminiModelOrder(now + 61 * MIN)).toContain('gemini-3.1-flash-lite');
    for (const m of geminiModelOrder(now)) markGeminiModel(m, 'busy', now);
    expect(geminiModelOrder(now + MIN).length).toBeGreaterThan(0);
  });
});

describe('duplicate product names', () => {
  const similar = (a: string, b: string, ac: string[] = [], bc: string[] = []) => nameSimilarity(a, b, ac, bc) >= SIMILAR_THRESHOLD;

  it('matches the same product, ignoring colour words', () => {
    expect(similar('Oxford Shirt', 'oxford shirt')).toBe(true);
    expect(similar('Navy Oxford Shirt', 'Oxford Shirt', ['Navy'], ['Sky Blue', 'White'])).toBe(true);
    expect(similar('Black Hoodie', 'Grey Hoodie', ['Black'], ['Heather Grey'])).toBe(true);
    expect(similar('Slim Oxford Shirt', 'Oxford Shirt')).toBe(true);
  });

  it('does not match different products that share one word', () => {
    expect(similar('Linen Shirt', 'Oxford Shirt')).toBe(false);
    expect(similar('Black Jacket', 'Field Jacket', ['Black'], ['Olive'])).toBe(false);
    expect(similar('Leather Tote', 'Canvas Tote')).toBe(false);
    expect(similar('Relaxed Linen Shirt', 'Relaxed Linen Short')).toBe(false);
  });

  it('builds clean slug candidates', () => {
    expect(slugify('Café Crème Tee!')).toBe('cafe-creme-tee');
    expect(slugCandidates('Oxford Shirt', 'Navy')).toEqual(['Oxford Shirt', 'Oxford Shirt Navy']);
    expect(slugCandidates('Navy Overshirt', 'Navy')).toEqual(['Navy Overshirt']);
  });
});
