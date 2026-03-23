import { createServer } from "node:http";
import { fileURLToPath } from "node:url";

const port = 5000;

const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <title>SSE Test</title>
</head>
<body>
  <h1>SSE Test Page</h1>
  <button id="btn">Start SSE</button>
  <script>
    document.getElementById("btn").addEventListener("click", () => {
      const evtSource = new EventSource("/sse");
      evtSource.onmessage = event => console.log(event.data);
      evtSource.onerror = () => evtSource.close();
    });
  </script>
</body>
</html>
`;

const messages = ["你好，这是第一条消息", "测试中文："];

export function startServer() {
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", `http://${req.headers.host}`);

    if (url.pathname === "/") {
      res.writeHead(200, {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-cache"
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

    res.writeHead(404, {
      "Content-Type": "text/plain; charset=utf-8"
    });
    res.end("Not Found");
  });

  server.listen(port, () => {
    console.log(`SSE server listening on http://localhost:${port}`);
  });

  return server;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  startServer();
}
