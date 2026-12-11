import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { text as readText } from 'node:stream/consumers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as fsPromises from 'node:fs/promises';
import { serveFile } from '../src/files/serve.ts';
import { Kernel } from '../src/kernel/Kernel.ts';
import { Route } from '../src/routing/Route.ts';
import { portOf, validConfig } from './helpers.ts';

// je remplace stat par un espion qui garde le vrai comportement pour pouvoir simuler une panne
vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  return { ...actual, stat: vi.fn(actual.stat) };
});

// je lis tout le corps d'une réponse en flux pour vérifier son contenu
const bodyOf = async (body: unknown): Promise<string> => {
  if (!(body instanceof Readable)) {
    throw new Error('Le corps devrait être un flux');
  }
  return readText(body);
};

describe('service de fichiers en streaming', () => {
  let root: string;

  // chaque test a son propre répertoire de stockage supprimé à la fin
  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'carnet-serve-'));
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('renvoie le fichier en flux avec son type et sa taille', async () => {
    await writeFile(join(root, 'photo.png'), 'contenu-image');
    const response = await serveFile(root, 'photo.png');
    expect(response.status).toBe(200);
    expect(response.headers['content-type']).toBe('image/png');
    expect(response.headers['content-length']).toBe('13');
    expect(await bodyOf(response.body)).toBe('contenu-image');
  });

  it('envoie un fichier inconnu comme octets bruts', async () => {
    await writeFile(join(root, 'donnees.bin'), 'abc');
    const response = await serveFile(root, 'donnees.bin');
    expect(response.headers['content-type']).toBe('application/octet-stream');
    await bodyOf(response.body);
  });

  it.each([
    ['un fichier absent', 'absent.png'],
    ['un segment qui n’est pas un dossier', 'photo.png/autre'],
    ['un dossier', 'sous-dossier'],
    ['un chemin forgé', '../../etc/passwd'],
  ])('renvoie 404 pour %s', async (_label, userPath) => {
    await writeFile(join(root, 'photo.png'), 'x');
    await mkdir(join(root, 'sous-dossier'));
    await expect(serveFile(root, userPath)).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });
  });

  it('laisse remonter une erreur qui n’est pas fichier absent', async () => {
    const denied = Object.assign(new Error('permission refusée'), { code: 'EACCES' });
    vi.mocked(fsPromises.stat).mockRejectedValueOnce(denied);
    await expect(serveFile(root, 'photo.png')).rejects.toBe(denied);
  });

  it('sert un gros fichier en entier à travers le kernel', async () => {
    await writeFile(join(root, 'gros.txt'), 'x'.repeat(1_000_000));
    Route.get('/files/{path*}', ({ params }) => serveFile(root, params.path));
    const kernel = new Kernel(validConfig());
    try {
      const base = `http://127.0.0.1:${portOf(await kernel.start())}/v1`;
      const response = await fetch(`${base}/files/gros.txt`);
      expect(response.status).toBe(200);
      expect((await response.text()).length).toBe(1_000_000);
      expect((await fetch(`${base}/files/absent.txt`)).status).toBe(404);
    } finally {
      await kernel.stop();
    }
  });
});