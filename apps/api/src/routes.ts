import { Route, serveFile } from '@carnet/framework';
import { config } from './config.ts';

// Route d'état : utilisée par le contrôle de santé Docker (GET /v1/health).
Route.get('/health', () => ({ status: 'ok' })).name('health');

// je sers les fichiers téléversés (avatars photos des étapes) depuis le répertoire de stockage
Route.get('/files/{path*}', ({ params }) => serveFile(config.upload.directory, params.path)).name('files');