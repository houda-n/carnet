import jwt from 'jsonwebtoken';
import { describe, expect, it } from 'vitest';
import { createToken, verifyToken } from '../src/auth/token.ts';

describe('authentification par jeton', () => {
  const secret = 'x'.repeat(32);

  it('crée un jeton qui contient l’identifiant et le rôle', () => {
    const token = createToken({ userId: 1, role: 'user' }, secret, 3600);
    expect(verifyToken(token, secret)).toEqual({ userId: 1, role: 'user' });
  });

  it('refuse un jeton signé avec un autre secret', () => {
    const token = createToken({ userId: 1, role: 'user' }, 'y'.repeat(32), 3600);
    expect(verifyToken(token, secret)).toBeNull();
  });

  it('refuse un jeton expiré', () => {
    // je fabrique un jeton dont la date d'expiration est déjà passée
    const exp = Math.floor(Date.now() / 1000) - 10;
    const token = jwt.sign({ userId: 1, role: 'user', exp }, secret);
    expect(verifyToken(token, secret)).toBeNull();
  });

  it('refuse un jeton mal formé', () => {
    expect(verifyToken('pas-un-jeton', secret)).toBeNull();
  });

  it('refuse un jeton signé avec un autre algorithme', () => {
    const token = jwt.sign({ userId: 1, role: 'user' }, secret, { algorithm: 'HS512' });
    expect(verifyToken(token, secret)).toBeNull();
  });

  it('refuse un jeton dont le contenu n’est pas un objet', () => {
    const token = jwt.sign('du texte', secret);
    expect(verifyToken(token, secret)).toBeNull();
  });

  it('refuse un jeton sans identifiant', () => {
    const token = jwt.sign({ role: 'user' }, secret);
    expect(verifyToken(token, secret)).toBeNull();
  });

  it('refuse un jeton sans rôle', () => {
    const token = jwt.sign({ userId: 1 }, secret);
    expect(verifyToken(token, secret)).toBeNull();
  });
});