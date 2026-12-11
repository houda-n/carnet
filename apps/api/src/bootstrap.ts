import { cors, jsonBody, Kernel, logger, rateLimit } from '@carnet/framework';
import { config } from './config.ts';
// Déclare les routes dans le registre ; le kernel les compile au démarrage.
import './routes.ts';

// Le kernel est créé et exporté une seule fois.
export const kernel = new Kernel(config);

const limiter = rateLimit(kernel.config.rateLimit);
kernel.onStop(() => limiter.close());

// CORS avant le reste : le 429 garde ses en-têtes CORS ; corps lu en dernier.
kernel.use(logger(kernel.config.logger), cors(kernel.config.cors), limiter.middleware, jsonBody(kernel.config.body));
