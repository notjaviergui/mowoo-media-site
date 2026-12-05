import "dotenv/config";
import { createServer } from "node:http";
import { WebSocketServer } from "ws";
import { createApp } from "./app.js";
import { loadConfig, twilioReady } from "./agent/config.js";

const config = loadConfig();
const { app, handleMediaStream } = createApp(config);
const server = createServer(app);
const streams = new WebSocketServer({ noServer: true, maxPayload: 256 * 1024 });

// Twilio opens the call's audio stream here (see /twilio/voice).
server.on("upgrade", (req, socket, head) => {
  if (new URL(req.url, "http://localhost").pathname !== "/twilio/media") return socket.destroy();
  streams.handleUpgrade(req, socket, head, (ws) => handleMediaStream(ws));
});

server.listen(config.port, () => {
  console.log(`Server listening on http://localhost:${config.port}`);
  console.log(
    `Mia: voice ${config.voiceModel} (${config.voice}), texts ${config.textModel}; ` +
      `OpenAI ${config.openaiKey ? "ready" : "missing"}, Twilio ${twilioReady(config) ? "ready" : "missing"}, ` +
      `public URL ${config.publicBaseUrl || "missing"}${config.smsDryRun ? ", SMS dry-run" : ""}`,
  );
});
