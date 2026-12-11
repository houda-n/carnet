import { describe, expect, it } from 'vitest';
import { hashPassword, verifyPassword } from '../src/auth/password.ts';

describe('hachage des mots de passe', () => {
  // je prends le coût minimum accepté par la config pour que les tests restent rapides
  const cost = 4;

  it('ne stocke jamais le mot de passe en clair', async () => {
    const hash = await hashPassword('secret123', cost);
    expect(hash).not.toBe('secret123');
  });

  it('utilise un sel par utilisateur : même mot de passe, hash différents', async () => {
    const hash1 = await hashPassword('secret123', cost);
    const hash2 = await hashPassword('secret123', cost);
    expect(hash1).not.toBe(hash2);
  });

  it('accepte le bon mot de passe', async () => {
    const hash = await hashPassword('secret123', cost);
    expect(await verifyPassword('secret123', hash)).toBe(true);
  });

  it('refuse un mot de passe erroné', async () => {
    const hash = await hashPassword('secret123', cost);
    expect(await verifyPassword('mauvais', hash)).toBe(false);
  });
});