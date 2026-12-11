import { compression, cors, jsonBody, Kernel, logger, rateLimit } from '@carnet/framework';
import { config } from './config.ts';
// Déclare les routes dans le registre ; le kernel les compile au démarrage.
import './routes.ts';

// Le kernel est créé et exporté une seule fois.
export const kernel = new Kernel(config);

const limiter = rateLimit(kernel.config.rateLimit);
kernel.onStop(() => limiter.close());

// Compression autour du CORS (elle voit la réponse finale) ; CORS avant le 429 ; corps lu en dernier.
kernel.use(
  logger(kernel.config.logger),
  compression(kernel.config.compression),
  cors(kernel.config.cors),
  limiter.middleware,
  jsonBody(kernel.config.body),
);
