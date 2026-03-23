import { chromium } from "playwright";
import { fileURLToPath } from "node:url";

function printBuffer(label: string, body: Buffer) {
  console.log(`\n[${label}]`);
  console.log(`  Raw bytes: ${body.toString("hex")}`);
  try {
    console.log(`  Decoded:   ${JSON.stringify(body.toString("utf8"))}`);
  } catch (error) {
    console.log(`  Decoded:   <decode failed: ${String(error)}>`);
  }
}

export async function main() {
  const headless = process.env.HEADLESS === "1";
  const browser = await chromium.launch({ headless });
  const page = await browser.newPage();
  const cdp = await page.context().newCDPSession(page);

  await cdp.send("Network.enable");

  const sseRequestIds = new Set<string>();

  cdp.on("Network.responseReceived", params => {
    if (typeof params.response?.url === "string" && params.response.url.includes("/sse")) {
      sseRequestIds.add(params.requestId);
    }
  });

  cdp.on("Network.loadingFinished", async params => {
    if (!sseRequestIds.has(params.requestId)) {
      return;
    }

    try {
      const result = await cdp.send("Network.getResponseBody", { requestId: params.requestId });
      console.log("\n[CDP Network.getResponseBody()]");
      console.log(`  base64Encoded: ${result.base64Encoded}`);
      console.log(`  body type: ${typeof result.body}`);
      console.log(`  body: ${JSON.stringify(String(result.body).slice(0, 120))}`);
    } catch (error) {
      console.log(`\n[CDP Network.getResponseBody()] failed: ${String(error)}`);
    }
  });

  await page.route("**/sse", async route => {
    const response = await route.fetch();
    const body = Buffer.from(await response.body());
    printBuffer("route.fetch() - CORRECT", body);
    await route.fulfill({ response });
  });

  page.on("response", async response => {
    if (!response.url().includes("/sse")) {
      return;
    }

    try {
      const body = Buffer.from(await response.body());
      printBuffer("response.body() - BUG", body);
    } catch (error) {
      console.log(`\n[response.body() - BUG] failed: ${String(error)}`);
    }
  });

  await page.goto("http://localhost:5000");
  await page.click("#btn");
  await page.waitForTimeout(3000);
  await browser.close();
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch(error => {
    console.error(error);
    process.exitCode = 1;
  });
}
