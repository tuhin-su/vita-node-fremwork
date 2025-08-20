require('./core/env');

const http = require("http");
const WebSocket = require("ws");
const Registry = require("./core/Registry");
const fs = require("fs");
const path = require("path");
const { spawn } = require('child_process');
const httpProxy = require('http-proxy');

// Configuration: Set to 'angular' or 'react'
const FRONTEND_TYPE = 'angular';  // Change to 'react' for React dev server
const DEV_PORT = FRONTEND_TYPE === 'angular' ? 4200 : 3000;  // Angular: 4200, React: 3000
const FRONTEND_DIR = FRONTEND_TYPE === 'angular' ? './path/to/angular/project' : './path/to/react/project';  // Adjust to your frontend project root

// Auto-load all handlers
fs.readdirSync("./handlers")
  .forEach((f) => f.endsWith("Handler.js") && require(`./handlers/${f}`));

// Start the frontend dev server as a child process
let devProcess;
if (FRONTEND_TYPE === 'angular') {
  devProcess = spawn('ng', ['serve', '--host', '0.0.0.0', '--port', DEV_PORT.toString()], { cwd: FRONTEND_DIR, stdio: 'inherit' });
} else if (FRONTEND_TYPE === 'react') {
  devProcess = spawn('npm', ['start'], { cwd: FRONTEND_DIR, stdio: 'inherit' });
} else {
  throw new Error('Invalid FRONTEND_TYPE: Set to "angular" or "react"');
}
devProcess.on('error', (err) => console.error('Dev server error:', err));

// Create proxy instance
const proxy = httpProxy.createProxyServer({ target: `http://localhost:${DEV_PORT}` });

// Create HTTP server
const server = http.createServer((req, res) => {
  // Skip proxy for WebSocket upgrades at /ws
  if (req.url.startsWith('/ws') && req.headers.upgrade && req.headers.upgrade.toLowerCase() === 'websocket') {
    return;  // Let WebSocket handle it
  }

  // Proxy all other requests to the frontend dev server
  proxy.web(req, res);
});

// Handle proxy errors
proxy.on('error', (err, req, res) => {
  res.writeHead(500, { 'Content-Type': 'text/plain' });
  res.end('Proxy error: ' + err.message);
});

// WebSocket setup (unchanged)
const wss = new WebSocket.Server({ server, path: '/ws' });

wss.on("connection", (ws) => {
  ws.on("message", async (raw) => {
    try {
      const { command, body = {} } = JSON.parse(raw);
      const [namespace, method] = command.split(".");

      const handler = Registry.get(namespace);
      if (!handler) throw new Error(`No handler for '${namespace}'`);

      await handler._dispatch(method, { ws, wss, command, body });
    } catch (err) {
      ws.send(JSON.stringify({ status: "error", msg: err.message }));
    }
  });
});

// Start the server
const PORT = process.env.PORT || 8080;
server.listen(PORT, () => {
  console.log(`🚀 Server running on port ${PORT} - Proxying frontend at / to dev server on ${DEV_PORT}, WebSocket at /ws`);
});

// Clean up on exit
process.on('SIGINT', () => {
  devProcess.kill();
  process.exit();
});
