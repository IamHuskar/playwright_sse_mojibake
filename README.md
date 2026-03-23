## Version

Playwright 1.54.0

## Repro

### Files

`package.json`

```json
{
  "name": "playwright-sse-utf8-repro",
  "private": true,
  "type": "module",
  "scripts": {
    "server": "tsx server.ts",
    "client": "tsx client.ts"
  },
  "dependencies": {
    "playwright": "1.54.0"
  },
  "devDependencies": {
    "@types/node": "^24.5.2",
    "tsx": "^4.20.5",
    "typescript": "^5.9.2"
  }
}
```

`tsconfig.json`

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "NodeNext",
    "moduleResolution": "NodeNext",
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "types": ["node"]
  },
  "include": ["*.ts"]
}
```

`server.ts`

```ts
import { createServer } from "node:http";

const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>SSE Test</title>
</head>
<body>
  <button id="btn">Start SSE</button>
  <script>
    document.getElementById("btn").addEventListener("click", () => {
      const evtSource = new EventSource("/sse");
      evtSource.onmessage = event => console.log(event.data);
      evtSource.onerror = () => evtSource.close();
    });
  </script>
</body>
</html>`;

const messages = ["你好，这是第一条消息", "测试中文："];

createServer((req, res) => {
  const url = new URL(req.url ?? "/", `http://${req.headers.host}`);

  if (url.pathname === "/") {
    res.writeHead(200, {
      "Content-Type": "text/html; charset=utf-8"
    });
    res.end(html);
    return;
  }

  if (url.pathname === "/sse") {
    res.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache",
      Connection: "keep-alive"
    });

    let index = 0;
    const timer = setInterval(() => {
      if (index >= messages.length) {
        clearInterval(timer);
        res.end();
        return;
      }

      res.write(Buffer.from(`data: ${messages[index]}\n\n`, "utf8"));
      index += 1;
    }, 300);

    req.on("close", () => {
      clearInterval(timer);
      res.end();
    });

    return;
  }

  res.writeHead(404);
  res.end();
}).listen(5000, () => {
  console.log("SSE server listening on http://localhost:5000");
});
```

`client.ts`

```ts
import { chromium } from "playwright";

function printBuffer(label: string, body: Buffer) {
  console.log(`\n[${label}]`);
  console.log(`  Raw bytes: ${body.toString("hex")}`);
  console.log(`  Decoded:   ${JSON.stringify(body.toString("utf8"))}`);
}

async function main() {
  const browser = await chromium.launch({ headless: false });
  const page = await browser.newPage();
  const cdp = await page.context().newCDPSession(page);

  await cdp.send("Network.enable");

  const sseRequestIds = new Set<string>();

  cdp.on("Network.responseReceived", params => {
    if (params.response?.url?.includes("/sse")) {
      sseRequestIds.add(params.requestId);
    }
  });

  cdp.on("Network.loadingFinished", async params => {
    if (!sseRequestIds.has(params.requestId)) {
      return;
    }

    const result = await cdp.send("Network.getResponseBody", {
      requestId: params.requestId
    });

    console.log("\n[CDP Network.getResponseBody()]");
    console.log(`  base64Encoded: ${result.base64Encoded}`);
    console.log(`  body type: ${typeof result.body}`);
    console.log(`  body: ${JSON.stringify(String(result.body))}`);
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

    const body = Buffer.from(await response.body());
    printBuffer("response.body() - BUG", body);
  });

  await page.goto("http://localhost:5000");
  await page.click("#btn");
  await page.waitForTimeout(3000);
  await browser.close();
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
```

### Steps

```bash
npm install
npx playwright install chromium
```

Start the server in one terminal:

```bash
npm run server
```

Run the client in another terminal:

```bash
npm run client
```

## Expected behavior

`response.body()` should return the same raw UTF-8 bytes as the server sent, matching `route.fetch()`:

```text
[route.fetch() - CORRECT]
  Decoded:   "data: 你好，这是第一条消息\n\ndata: 测试中文：\n\n"

[response.body() - CORRECT]
  Decoded:   "data: 你好，这是第一条消息\n\ndata: 测试中文：\n\n"
```

## Actual behavior

`response.body()` returns mojibake / double-encoded bytes, while `route.fetch()` is correct:

```text
[route.fetch() - CORRECT]
  Decoded:   "data: 你好，这是第一条消息\n\ndata: 测试中文：\n\n"

[response.body() - BUG]
  Decoded:   "data: ä½ å¥½ï¼Œè¿™æ˜¯ç¬¬ä¸€æ¡æ¶ˆæ¯\n\ndata: æµ‹è¯•ä¸­æ–‡ï¼š\n\n"
```

The CDP result also appears already corrupted:

```text
[CDP Network.getResponseBody()]
  base64Encoded: false
  body type: string
  body: "data: ä½ å¥½ï¼Œè¿™æ˜¯ç¬¬ä¸€æ¡æ¶ˆæ¯\n\ndata: æµ‹è¯•ä¸­æ–‡ï¼š\n\n"
```

## Additional context

- Chrome DevTools Network tab shows the correct SSE payload.
- `curl` also returns the correct UTF-8 bytes.
- The same behavior occurs in both Playwright Python and Playwright Node.js.
- `route.fetch()` is not a practical workaround for real SSE use cases because it waits for the response to complete before `route.fulfill()` can continue, which blocks streaming for long-lived SSE responses.
