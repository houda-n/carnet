import { createReadStream, type Stats } from 'node:fs';
import { stat } from 'node:fs/promises';
import type { ServerResponse } from 'node:http';
import { extname } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { HttpError } from '../http/errors.ts';
import { resolveInside } from './safe-path.ts';

// type de contenu selon l'extension ; tout le reste est envoyé comme octets bruts
const CONTENT_TYPES: Readonly<Record<string, string>> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.pdf': 'application/pdf',
  '.txt': 'text/plain; charset=utf-8',
};

const notFound = (): HttpError => new HttpError(404, 'NOT_FOUND', 'Fichier introuvable');

// je sers un fichier du répertoire de stockage en streaming, sans jamais le charger en mémoire
export const sendFile = async (response: ServerResponse, root: string, userPath: string): Promise<void> => {
  // chemin forgé : je réponds 404 et non 403, pour ne rien révéler sur le répertoire
  const filePath = resolveInside(root, userPath);
  if (filePath === null) {
    throw notFound();
  }

  let info: Stats;
  try {
    info = await stat(filePath);
  } catch (error) {
    // je ne transforme en 404 que les erreurs "n'existe pas" ; les autres sont de vrais problèmes
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ENOENT' || code === 'ENOTDIR') {
      throw notFound();
    }
    throw error;
  }
  // un dossier n'est pas un fichier à servir
  if (!info.isFile()) {
    throw notFound();
  }

  const type = CONTENT_TYPES[extname(filePath).toLowerCase()] ?? 'application/octet-stream';
  response.writeHead(200, { 'content-type': type, 'content-length': String(info.size) });

  // pipeline propage les erreurs et ferme le fichier dans tous les cas (séance 5)
  await pipeline(createReadStream(filePath), response);
};