import { buildServer } from "./server.js";

async function main(): Promise<void> {
  const { app, config } = await buildServer({ logger: true });

  const shutdown = async (signal: string): Promise<void> => {
    app.log.info({ signal }, "Gracefully shutting down TSPTW API server");
    await app.close();
    process.exit(0);
  };

  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));

  await app.listen({ port: config.port, host: config.host });
}

main().catch((err) => {
  console.error("Fatal error starting TSPTW API server:", err);
  process.exit(1);
});
