import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { HttpError } from '../src/http/errors.ts';
import { portOf } from './helpers.ts';
import { saveUpload,  saveFormUpload } from '../src/files/upload.ts';

// de vrais débuts de fichiers pour que la détection du type fonctionne
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
const GIF = Buffer.from('GIF89a-contenu');
const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.from([0, 0, 0, 0]), Buffer.from('WEBPVP8 ')]);

describe('téléversement de fichiers', () => {
  let directory: string;
  let server: Server;

  // chaque test a son propre répertoire de stockage, supprimé à la fin
  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'carnet-upload-'));
    const options = { directory, maxBytes: 1000, allowedTypes: ['image/png', 'image/jpeg', 'image/webp'] };
    server = createServer((request, response) => {
      saveUpload(request, options).then(
        (file) => {
          response.writeHead(201, { 'content-type': 'application/json' }).end(JSON.stringify(file));
        },
        (error: unknown) => {
          const status = error instanceof HttpError ? error.status : 500;
          response.writeHead(status, { connection: 'close' }).end();
        },
      );
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  });

  afterEach(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await rm(directory, { recursive: true, force: true });
  });

  const url = () => `http://127.0.0.1:${portOf(server)}/upload`;

  // j'envoie un vrai formulaire comme le ferait un navigateur
  const sendFile = (content: Buffer, clientName: string, declaredType = 'image/png') => {
    const form = new FormData();
    form.append('titre', 'mon voyage');
    form.append('fichier', new Blob([new Uint8Array(content)], { type: declaredType }), clientName);
    return fetch(url(), { method: 'POST', body: form });
  };

  // j'envoie un corps écrit à la main pour tester les formulaires mal formés
  const sendRaw = (body: string, contentType: string) =>
    fetch(url(), { method: 'POST', body, headers: { 'content-type': contentType } });

  it('enregistre le fichier avec un nom généré', async () => {
    const response = await sendFile(PNG, 'photo.png');
    expect(response.status).toBe(201);
    const file = await response.json();
    expect(file.fileName).toMatch(/^[0-9a-f-]{36}\.png$/);
    expect(file).toMatchObject({ type: 'image/png', size: PNG.length });
    expect(await readFile(join(directory, file.fileName))).toEqual(PNG);
  });

  it.each([
    ['un jpeg', JPEG, '.jpg'],
    ['un webp', WEBP, '.webp'],
  ])('reconnaît %s', async (_label, content, extension) => {
    const file = await (await sendFile(content, 'image')).json();
    expect(file.fileName.endsWith(extension)).toBe(true);
  });

  it('n’utilise jamais le nom du client, même forgé', async () => {
    const response = await sendFile(PNG, '../../evil.png');
    const file = await response.json();
    expect(file.fileName).not.toContain('evil');
    expect(await readdir(directory)).toEqual([file.fileName]);
  });

  it('refuse un type non autorisé', async () => {
    expect((await sendFile(GIF, 'anim.gif', 'image/gif')).status).toBe(415);
  });

  it('refuse un fichier qui ment sur son type', async () => {
    expect((await sendFile(Buffer.from('ceci est du texte'), 'faux.png', 'image/png')).status).toBe(415);
    expect(await readdir(directory)).toEqual([]);
  });

  it('refuse un fichier trop gros sans rien écrire', async () => {
    const big = Buffer.concat([PNG, Buffer.alloc(2000)]);
    expect((await sendFile(big, 'gros.png')).status).toBe(413);
    expect(await readdir(directory)).toEqual([]);
  });

  it('refuse un corps qui n’est pas en multipart', async () => {
    expect((await sendRaw('{}', 'application/json')).status).toBe(400);
  });

  it('refuse une requête sans content-type', async () => {
    const response = await fetch(url(), { method: 'POST', body: new Uint8Array([1, 2, 3]) });
    expect(response.status).toBe(400);
  });

  it('refuse un formulaire sans fichier', async () => {
    const form = new FormData();
    form.append('titre', 'mon voyage');
    expect((await fetch(url(), { method: 'POST', body: form })).status).toBe(400);
  });

  it('accepte un séparateur entre guillemets', async () => {
    const body = '--abc\r\nContent-Disposition: form-data; name="f"; filename="a.png"\r\n\r\n\x89PNG\r\n--abc--\r\n';
    const response = await fetch(url(), {
      method: 'POST',
      body: Buffer.from(body, 'latin1'),
      headers: { 'content-type': 'multipart/form-data; boundary="abc"' },
    });
    expect(response.status).toBe(201);
  });

  it.each([
    ['sans séparateur dans le corps', 'pas de formulaire'],
    ['sans fin des en-têtes', '--abc\r\nContent-Disposition: form-data; name="f"'],
    ['sans séparateur de fin', '--abc\r\nContent-Disposition: form-data; filename="a.png"\r\n\r\ncontenu'],
  ])('refuse un formulaire %s', async (_label, body) => {
    expect((await sendRaw(body, 'multipart/form-data; boundary=abc')).status).toBe(400);
  });
});
describe('Formulaire multipart complet', () => {
  let directory: string;
  let server: Server;

  beforeEach(async () => {
    directory = await mkdtemp(
      join(tmpdir(), 'carnet-form-')
    );

    server = createServer((request, response) => {
      saveFormUpload(
        request,
        {
          directory,
          maxBytes: 1000,
          allowedTypes: ['image/png'],
        },
        'coverImage',
        form => {
          const title = form.get('title');

          if (
            typeof title !== 'string' ||
            title.length === 0
          ) {
            throw new HttpError(
              422,
              'VALIDATION_ERROR',
              'Titre obligatoire'
            );
          }

          return { title };
        }
      ).then(
        result => {
          response.writeHead(201, {
            'content-type': 'application/json',
          }).end(JSON.stringify(result));
        },
        (error: unknown) => {
          response.writeHead(
            error instanceof HttpError
              ? error.status
              : 500,
            { connection: 'close' }
          ).end();
        }
      );
    });

    await new Promise<void>(
      resolve => server.listen(
        0,
        '127.0.0.1',
        resolve
      )
    );
  });

  afterEach(async () => {
    server.closeAllConnections();

    await new Promise<void>(
      resolve => server.close(
        () => resolve()
      )
    );

    await rm(directory, {
      recursive: true,
      force: true,
    });
  });

  const url = () =>
    `http://127.0.0.1:${portOf(server)}/upload`;

  const image = () =>
    new Blob(
      [new Uint8Array(PNG)],
      { type: 'image/png' }
    );

  const validForm = () => {
    const form = new FormData();

    form.append('title', 'Rome');

    form.append(
      'coverImage',
      image(),
      'rome.png'
    );

    return form;
  };

  it('enregistre les données et le fichier', async () => {
    const response = await fetch(url(), {
      method: 'POST',
      body: validForm(),
    });

    expect(response.status).toBe(201);

    expect(await response.json()).toMatchObject({
      data: { title: 'Rome' },
      file: {
        type: 'image/png',
        size: PNG.length,
      },
    });

    const files = await readdir(directory);

    expect(files).toHaveLength(1);

    expect(files[0]).toMatch(
      /^[0-9a-f-]{36}\.png$/
    );
  });

  it('refuse une requête sans content-type', async () => {
    const response = await fetch(url(), {
      method: 'POST',
      body: new Uint8Array([1, 2, 3]),
    });

    expect(response.status).toBe(400);
  });

  it('refuse un corps JSON', async () => {
    const response = await fetch(url(), {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
      },
      body: '{}',
    });

    expect(response.status).toBe(400);
  });

  it('refuse un multipart mal formé', async () => {
    const response = await fetch(url(), {
      method: 'POST',
      headers: {
        'content-type':
          'multipart/form-data; boundary=abc',
      },
      body: 'formulaire invalide',
    });

    expect(response.status).toBe(400);
  });

  it('refuse une image absente', async () => {
    const form = new FormData();

    form.append('title', 'Rome');

    const response = await fetch(url(), {
      method: 'POST',
      body: form,
    });

    expect(response.status).toBe(400);
  });

  it('refuse une image envoyée comme texte', async () => {
    const form = new FormData();

    form.append('title', 'Rome');
    form.append('coverImage', 'rome.png');

    const response = await fetch(url(), {
      method: 'POST',
      body: form,
    });

    expect(response.status).toBe(400);
  });

  it('refuse plusieurs images de couverture', async () => {
    const form = validForm();

    form.append(
      'coverImage',
      image(),
      'autre.png'
    );

    const response = await fetch(url(), {
      method: 'POST',
      body: form,
    });

    expect(response.status).toBe(400);
  });

  it('valide les données avant le stockage', async () => {
    const form = validForm();

    form.delete('title');

    const response = await fetch(url(), {
      method: 'POST',
      body: form,
    });

    expect(response.status).toBe(422);

    expect(
      await readdir(directory)
    ).toEqual([]);
  });

  it('refuse une fausse image', async () => {
    const form = new FormData();

    form.append('title', 'Rome');

    form.append(
      'coverImage',
      new Blob(
        ['faux fichier'],
        { type: 'image/png' }
      ),
      'fake.png'
    );

    const response = await fetch(url(), {
      method: 'POST',
      body: form,
    });

    expect(response.status).toBe(415);

    expect(
      await readdir(directory)
    ).toEqual([]);
  });

  it('refuse un fichier trop volumineux', async () => {
    const form = new FormData();

    form.append('title', 'Rome');

    form.append(
      'coverImage',
      new Blob([new Uint8Array(2000)]),
      'big.png'
    );

    const response = await fetch(url(), {
      method: 'POST',
      body: form,
    });

    expect(response.status).toBe(413);
  });
});