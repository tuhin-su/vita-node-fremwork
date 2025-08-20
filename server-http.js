require('./core/env');

const http = require("http");
const WebSocket = require("ws");
const Registry = require("./core/Registry");
const fs = require("fs");
const path = require("path");

// Auto-load all handlers
fs.readdirSync("./handlers")
  .forEach((f) => f.endsWith("Handler.js") && require(`./handlers/${f}`));

const server = http.createServer((req, res) => {
  // Handle WebSocket upgrade requests at /ws
  if (req.url === '/ws' && req.headers.upgrade && req.headers.upgrade.toLowerCase() === 'websocket') {
    // Let the WebSocket server handle the upgrade
    return;
  }

  // Serve static files from /www for other requests
  let urlPath = req.url.split('?')[0]; // Ignore query params for file serving
  let filePath = path.join(__dirname, 'www/browser', urlPath === '/' ? 'index.html' : urlPath);

  // Check if the file exists
  fs.stat(filePath, (err, stat) => {
    if (!err && stat.isFile()) {
      // File exists: serve it with the appropriate content type
      const ext = path.extname(filePath);
      const contentType = {
        '.html': 'text/html',
        '.js': 'application/javascript',
        '.css': 'text/css',
        '.json': 'application/json',
        '.png': 'image/png',
        '.jpg': 'image/jpeg',
        // Add more types as needed for your bundle
      }[ext] || 'application/octet-stream';

      res.writeHead(200, { 'Content-Type': contentType });
      fs.createReadStream(filePath).pipe(res);
    } else {
      // File doesn't exist: check if this is likely an SPA route (no file extension)
      // If it has no extension, fallback to serving index.html for client-side routing
      if (path.extname(urlPath) === '') {
        filePath = path.join(__dirname, 'www/browser', 'index.html');
        res.writeHead(200, { 'Content-Type': 'text/html' });
        fs.createReadStream(filePath).pipe(res);
      } else {
        // Otherwise, it's a missing asset: return 404
        res.writeHead(404, { 'Content-Type': 'text/plain' });
        res.end("Not Found");
      }
    }
  });
});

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

const PORT = process.env.PORT || 8080;
server.listen(PORT, () => {
  console.log(`🚀 Server running on port ${PORT} - HTTP at /, WebSocket at /ws`);
});
