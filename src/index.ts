import { Actor } from 'apify';
import { createApp } from './app.js';
import { SERVER_NAME, SERVER_VERSION } from './server.js';

const PORT = Number(process.env.ACTOR_WEB_SERVER_PORT || process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';

async function main(): Promise<void> {
  const isAtHome = process.env.APIFY_IS_AT_HOME === '1' || process.env.APIFY_IS_AT_HOME === 'true';

  if (isAtHome) {
    await Actor.init();
  }

  const app = createApp();

  const httpServer = app.listen(PORT, HOST, () => {
    console.log(`${SERVER_NAME} v${SERVER_VERSION} listening on http://${HOST}:${PORT}`);
    console.log(`  Streamable HTTP endpoint: http://${HOST}:${PORT}/mcp`);
    console.log(`  Legacy SSE endpoint:      http://${HOST}:${PORT}/sse`);
    console.log(`  Health check endpoint:    http://${HOST}:${PORT}/health`);
    console.log(`  Apify home mode:          ${isAtHome ? 'enabled (PPE active)' : 'local (PPE skipped)'}`);
  });

  const shutdown = async (signal: string): Promise<void> => {
    console.log(`Received ${signal}, shutting down gracefully...`);
    httpServer.close(async () => {
      if (isAtHome) {
        await Actor.exit();
      }
      process.exit(0);
    });

    // Force exit if connections hang too long
    setTimeout(() => process.exit(1), 10_000).unref();
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((err) => {
  console.error('Fatal startup error:', err);
  process.exit(1);
});
