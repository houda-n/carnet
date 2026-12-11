import { cors, jsonBody, Kernel, logger } from '@carnet/framework';
import { config } from './config.ts';
// Déclare les routes dans le registre ; le kernel les compile au démarrage.
import './routes.ts';

// Le kernel est créé et exporté une seule fois.
export const kernel = new Kernel(config);

// CORS avant le corps : une origine refusée n'est pas lue.
kernel.use(logger(kernel.config.logger), cors(kernel.config.cors), jsonBody(kernel.config.body));
