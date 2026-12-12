import { compression, cors, jsonBody, Kernel, logger, rateLimit } from '@carnet/framework';
import { config } from './config.ts';
import { appMetrics } from './metrics.ts';
import { registerJourneyRoutes } from './journeys/journey.routes.ts';
import { registerAccountRoutes } from './accounts/account.routes.ts';
import { registerCommentRoutes } from './comments/comment.routes.ts';
import { registerStepRoutes } from './steps/step.routes.ts';
// Déclare les routes dans le registre ; le kernel les compile au démarrage.
import './routes.ts';

// Le kernel est créé et exporté une seule fois.
export const kernel = new Kernel(config);
registerJourneyRoutes(kernel);
registerAccountRoutes(kernel);
registerCommentRoutes(kernel);
registerStepRoutes(kernel);

const trustProxy = kernel.config.proxy.trusted;
const limiter = rateLimit({ ...kernel.config.rateLimit, trustProxy });
kernel.onStop(() => limiter.close());

// Métriques en premier (toute la chaîne) ; compression autour du CORS ; CORS avant le 429 ; corps en dernier.
kernel.use(
  appMetrics.middleware,
  logger({ ...kernel.config.logger, trustProxy }),
  compression(kernel.config.compression),
  cors(kernel.config.cors),
  limiter.middleware,
  jsonBody(kernel.config.body),
);
