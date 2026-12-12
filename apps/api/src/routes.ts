import {
  Route,
  serveFile,
  HttpError,
  resolveInside,
} from '@carnet/framework';

import {
  resolve,
  relative,
  isAbsolute,
  sep,
} from 'node:path';

import { config } from './config.ts';
import { appMetrics } from './metrics.ts';

// Route de verification de l'etat du serveur
Route.get('/health', () => ({
  status: 'ok',
})).name('health');

// Route des metriques
Route.get('/metrics', () =>
  appMetrics.snapshot()
).name('metrics');

// Service des fichiers televerses
Route.get(
  '/files/{path*}',
  ({ params }) => {
    const target = resolveInside(
      config.upload.directory,
      params.path
    );

    if (target === null) {
      throw new HttpError(
        404,
        'NOT_FOUND',
        'Fichier introuvable'
      );
    }

    // Repertoires proteges : couvertures et photos d'etapes (carnets prives)
    const isProtected = ['journey-covers', 'step-photos'].some(
      (directory) => {
        const path = relative(
          resolve(config.upload.directory, directory),
          target
        );

        return (
          path === '' ||
          (
            path !== '..' &&
            !path.startsWith(`..${sep}`) &&
            !isAbsolute(path)
          )
        );
      }
    );

    // Interdire l'acces direct aux couvertures
    if (isProtected) {
      throw new HttpError(
        404,
        'NOT_FOUND',
        'Fichier introuvable'
      );
    }

    // Autoriser les autres fichiers
    return serveFile(
      config.upload.directory,
      params.path
    );
  }
).name('files');