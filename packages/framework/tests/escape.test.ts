import { describe, expect, it } from 'vitest';
import { escapeHtml } from '../src/http/escape.ts';

describe('échappement du texte', () => {
  it('neutralise une balise script', () => {
    expect(escapeHtml('<script>alert("pirate")</script>')).toBe(
      '&lt;script&gt;alert(&quot;pirate&quot;)&lt;/script&gt;',
    );
  });

  it('échappe l’esperluette en premier pour ne pas l’échapper deux fois', () => {
    expect(escapeHtml('Tom & Jerry &lt;')).toBe('Tom &amp; Jerry &amp;lt;');
  });

  it('échappe les apostrophes', () => {
    expect(escapeHtml("l'été")).toBe('l&#39;été');
  });

  it('ne change pas un texte normal', () => {
    expect(escapeHtml('Superbe voyage à Kyoto !')).toBe('Superbe voyage à Kyoto !');
  });

  it('accepte un texte vide', () => {
    expect(escapeHtml('')).toBe('');
  });
});