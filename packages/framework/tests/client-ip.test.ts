import type { IncomingMessage } from 'node:http';
import { describe, expect, it } from 'vitest';
import { clientIp } from '../src/http/client-ip.ts';

/** `remoteAddress` à `null` : connexion déjà fermée, sans adresse. */
const request = (forwarded: string | string[] | undefined, remoteAddress: string | null = '10.0.0.2') =>
  ({ headers: { 'x-forwarded-for': forwarded }, socket: { remoteAddress: remoteAddress ?? undefined } }) as unknown as IncomingMessage;

describe('clientIp', () => {
  it('prend l’IP de la connexion sans proxy de confiance, même si l’en-tête est présent', () => {
    expect(clientIp(request('1.2.3.4'), false)).toBe('10.0.0.2');
  });

  it('prend l’IP ajoutée par le proxy de confiance', () => {
    expect(clientIp(request('1.2.3.4'), true)).toBe('1.2.3.4');
  });

  it('ignore les entrées inventées par le client et garde la dernière', () => {
    expect(clientIp(request('6.6.6.6, 1.2.3.4'), true)).toBe('1.2.3.4');
  });

  it.each([
    ['sans en-tête', undefined],
    ['en-tête vide', ''],
    ['dernière entrée vide', '1.2.3.4, '],
    ['en-tête en tableau', ['1.2.3.4']],
  ])('revient à l’IP de la connexion : %s', (_label, forwarded) => {
    expect(clientIp(request(forwarded), true)).toBe('10.0.0.2');
  });

  it('renvoie undefined si la connexion n’a plus d’adresse', () => {
    expect(clientIp(request(undefined, null), true)).toBeUndefined();
  });
});
