import { jsonBody, Kernel } from '@carnet/framework';
import { config } from './config.ts';
// Déclare les routes dans le registre ; le kernel les compile au démarrage.
import './routes.ts';

// Le kernel est créé et exporté une seule fois.
export const kernel = new Kernel(config);

kernel.use(jsonBody(kernel.config.body));
