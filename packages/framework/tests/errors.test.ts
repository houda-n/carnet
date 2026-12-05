import { describe, expect, it } from 'vitest';
import { HttpError, toErrorResponse } from '../src/http/errors.ts';

describe('HttpError', () => {
  it('produit le format d’erreur unique, sans details si absents', () => {
    const error = new HttpError(404, 'NOT_FOUND', 'Introuvable');
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe('HttpError');
    expect(error.toBody()).toEqual({ error: { code: 'NOT_FOUND', message: 'Introuvable' } });
  });

  it('transporte des en-têtes jusqu’à la réponse, par exemple Allow pour un 405', () => {
    const error = new HttpError(405, 'METHOD_NOT_ALLOWED', 'Non autorisé', undefined, { allow: 'GET' });
    expect(toErrorResponse(error, false).headers).toEqual({ allow: 'GET' });
  });

  it('inclut les details quand ils sont fournis', () => {
    const error = new HttpError(422, 'VALIDATION_FAILED', 'Invalide', { email: 'requis' });
    expect(error.toBody()).toEqual({
      error: { code: 'VALIDATION_FAILED', message: 'Invalide', details: { email: 'requis' } },
    });
  });
});

describe('toErrorResponse', () => {
  it('reprend le statut et le corps d’une HttpError', () => {
    const response = toErrorResponse(new HttpError(403, 'FORBIDDEN', 'Interdit'), false);
    expect(response).toEqual({
      status: 403,
      headers: {},
      body: { error: { code: 'FORBIDDEN', message: 'Interdit' } },
    });
  });

  it('masque le message d’une erreur interne en production', () => {
    const response = toErrorResponse(new Error('password authentication failed for user "x"'), false);
    expect(response).toEqual({
      status: 500,
      headers: {},
      body: { error: { code: 'INTERNAL_ERROR', message: 'Erreur interne du serveur' } },
    });
  });

  it('expose le message d’une erreur interne hors production', () => {
    const response = toErrorResponse(new Error('boom'), true);
    expect(response.body.error.message).toBe('boom');
  });

  it('reste générique pour une valeur levée qui n’est pas une Error', () => {
    const response = toErrorResponse('une chaîne', true);
    expect(response.body.error.message).toBe('Erreur interne du serveur');
  });
});
