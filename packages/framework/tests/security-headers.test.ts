import { afterEach, describe, expect, it } from 'vitest';
import { text } from '../src/http/response.ts';
import { Kernel } from '../src/kernel/Kernel.ts';
import { Route } from '../src/routing/Route.ts';
import { portOf, validConfig } from './helpers.ts';

const started: Kernel[] = [];

const serve = async (): Promise<number> => {
  Route.get('/ok', () => ({ ok: true }));
  Route.get('/boom', () => {
    throw new Error('panne');
  });
  Route.get('/own', () => text('x').setHeader('x-frame-options', 'SAMEORIGIN'));
  const securityHeaders = { 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY' };
  const kernel = new Kernel({ ...validConfig(), securityHeaders });
  started.push(kernel);
  return portOf(await kernel.start());
};

afterEach(async () => {
  await Promise.all(started.splice(0).map((kernel) => kernel.stop()));
});

describe('en-têtes de sécurité', () => {
  it.each([
    ['une réponse normale', '/v1/ok', 200],
    ['une route introuvable', '/v1/absent', 404],
    ['une erreur interne', '/v1/boom', 500],
  ])('sont présents sur %s', async (_label, path, status) => {
    const port = await serve();
    const response = await fetch(`http://127.0.0.1:${port}${path}`);
    expect(response.status).toBe(status);
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(response.headers.get('x-frame-options')).toBe('DENY');
  });

  it('peuvent être surchargés par la réponse', async () => {
    const port = await serve();
    const response = await fetch(`http://127.0.0.1:${port}/v1/own`);
    expect(response.headers.get('x-frame-options')).toBe('SAMEORIGIN');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
  });
});
