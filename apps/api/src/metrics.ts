import { metrics } from '@carnet/framework';

// Partagé par bootstrap (middleware) et routes (GET /v1/metrics).
export const appMetrics = metrics();
