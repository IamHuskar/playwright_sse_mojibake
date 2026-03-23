import { main as runClient } from "./client.ts";
import { startServer } from "./server.ts";

async function run() {
  const server = startServer();

  try {
    await new Promise(resolve => setTimeout(resolve, 500));
    await runClient();
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close(error => {
        if (error) {
          reject(error);
          return;
        }
        resolve();
      });
    });
  }
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
