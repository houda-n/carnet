import type { IncomingMessage } from 'node:http';

/**
 * IP du client. Derrière un proxy de confiance, on prend la dernière entrée de `X-Forwarded-For` :
 * c'est le proxy qui l'ajoute, alors que le client peut inventer les précédentes.
 */
export function clientIp(request: IncomingMessage, trustProxy: boolean): string | undefined {
  const forwarded = request.headers['x-forwarded-for'];
  if (trustProxy && typeof forwarded === 'string') {
    const last = forwarded.split(',').at(-1)?.trim();
    if (last !== undefined && last !== '') {
      return last;
    }
  }
  return request.socket.remoteAddress;
}
