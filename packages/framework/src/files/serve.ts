import { createReadStream, type Stats } from 'node:fs';
import { stat } from 'node:fs/promises';
import { extname } from 'node:path';
import { HttpError } from '../http/errors.ts';
import { stream, type HttpResponse } from '../http/response.ts';
import { resolveInside } from './safe-path.ts';

// type de contenu selon l'extension et tout le reste est envoyé comme octets bruts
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

// je prépare une réponse qui envoie le fichier en streaming sans jamais le charger en mémoire
// c'est le kernel qui fait ensuite le pipeline vers le client
export const serveFile = async (root: string, userPath: string): Promise<HttpResponse> => {
  // chemin forgé je réponds 404 et pas 403 pour ne rien révéler sur le répertoire
  const filePath = resolveInside(root, userPath);
  if (filePath === null) {
    throw notFound();
  }

  let info: Stats;
  try {
    info = await stat(filePath);
  } catch (error) {
    // je transforme en 404 seulement les erreurs qui veulent dire que le fichier n'existe pas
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
  return stream(createReadStream(filePath), type).setHeader('content-length', String(info.size));
};