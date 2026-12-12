import { Route } from '@carnet/framework';
import { appMetrics } from './metrics.ts';

// Route d'état : utilisée par le contrôle de santé Docker (GET /v1/health).
Route.get('/health', () => ({ status: 'ok' })).name('health');

// Route de métriques : effet de la compression et du rate limit (GET /v1/metrics).
Route.get('/metrics', () => appMetrics.snapshot()).name('metrics');
