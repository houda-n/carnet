import { kernel } from './bootstrap.ts';

async function main(): Promise<void> {
  await kernel.start();
  const { host, port } = kernel.config.server;
  console.log(`API démarrée sur http://${host}:${port}`);

  // Arrêt gracieux : `docker stop` envoie SIGTERM, Ctrl+C envoie SIGINT.
  const shutdown = (signal: string): void => {
    console.log(`${signal} reçu, arrêt en cours…`);
    kernel.stop().then(
      () => {
        process.exitCode = 0;
      },
      (error: unknown) => {
        console.error(error);
        process.exitCode = 1;
      },
    );
  };
  process.once('SIGTERM', () => shutdown('SIGTERM'));
  process.once('SIGINT', () => shutdown('SIGINT'));
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
