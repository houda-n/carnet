import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as fsPromises from 'node:fs/promises';
import { sendFile } from '../src/files/serve.ts';
import { HttpError } from '../src/http/errors.ts';
import { portOf } from './helpers.ts';

// je remplace stat par un espion qui garde le vrai comportement, pour pouvoir simuler une panne
vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  return { ...actual, stat: vi.fn(actual.stat) };
});

describe('service de fichiers en streaming', () => {
  let root: string;
  let server: Server;
  let lastError: unknown;

  // chaque test a son propre répertoire de stockage, supprimé à la fin : aucun test ne dépend d'un autre
  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'carnet-serve-'));
    lastError = undefined;
    server = createServer((request, response) => {
      sendFile(response, root, decodeURIComponent((request.url ?? '/').slice(1))).catch((error: unknown) => {
        lastError = error;
        // si l'envoi a déjà commencé, je ne peux plus changer le statut : je coupe la connexion
        if (response.headersSent) {
          response.destroy();
          return;
        }
        response.writeHead(error instanceof HttpError ? error.status : 500).end();
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  });

  afterEach(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await rm(root, { recursive: true, force: true });
  });

  const get = (path: string) => fetch(`http://127.0.0.1:${portOf(server)}/${path}`);

  it('sert un fichier avec son type et sa taille', async () => {
    await writeFile(join(root, 'photo.png'), 'contenu-image');
    const response = await get('photo.png');
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('image/png');
    expect(response.headers.get('content-length')).toBe('13');
    expect(await response.text()).toBe('contenu-image');
  });

  it('sert un fichier inconnu comme octets bruts', async () => {
    await writeFile(join(root, 'donnees.bin'), 'abc');
    const response = await get('donnees.bin');
    expect(response.headers.get('content-type')).toBe('application/octet-stream');
  });

  it('sert un gros fichier en entier', async () => {
    const content = 'x'.repeat(1_000_000);
    await writeFile(join(root, 'gros.txt'), content);
    const response = await get('gros.txt');
    expect((await response.text()).length).toBe(1_000_000);
  });

  it('renvoie 404 pour un fichier absent', async () => {
    expect((await get('absent.png')).status).toBe(404);
  });

  it('renvoie 404 quand un segment du chemin n’est pas un dossier', async () => {
    await writeFile(join(root, 'photo.png'), 'x');
    expect((await get('photo.png/autre')).status).toBe(404);
  });

  it('renvoie 404 pour un dossier', async () => {
    await mkdir(join(root, 'sous-dossier'));
    expect((await get('sous-dossier')).status).toBe(404);
  });

  it('renvoie 404 pour un chemin forgé, sans révéler le répertoire', async () => {
    expect((await get('..%2F..%2Fetc%2Fpasswd')).status).toBe(404);
  });

  it('laisse remonter une erreur qui n’est pas « fichier absent »', async () => {
    const denied = Object.assign(new Error('permission refusée'), { code: 'EACCES' });
    vi.mocked(fsPromises.stat).mockRejectedValueOnce(denied);
    expect((await get('photo.png')).status).toBe(500);
    expect(lastError).toBe(denied);
  });
});