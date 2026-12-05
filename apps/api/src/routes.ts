import { Route } from '@carnet/framework';

// Route d'état : utilisée par le contrôle de santé Docker (GET /v1/health).
Route.get('/health', () => ({ status: 'ok' })).name('health');
