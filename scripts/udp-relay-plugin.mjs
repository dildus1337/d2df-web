/**
 * Vite plugin: mounts the Doom2D Forever UDP↔WebSocket relay on the dev server
 * so the browser preview can talk to native ENet servers.
 */
import { WebSocketServer } from "ws";
import { createRelay } from "../tools/udp-relay.mjs";

export function udpRelayPlugin() {
  return {
    name: "d2df-udp-relay",
    configureServer(server) {
      const relay = createRelay();
      server.middlewares.use(async (req, res, next) => {
        const path = (req.url || "").split("?")[0];
        if (!path.startsWith("/net")) {
          next();
          return;
        }
        try {
          const handled = await relay.handleHttp(req, res);
          if (!handled) next();
        } catch (err) {
          console.error("[udp-relay]", err);
          if (!res.headersSent) {
            res.statusCode = 500;
            res.end("relay error");
          }
        }
      });

      const wss = new WebSocketServer({ noServer: true });
      const httpServer = server.httpServer;
      if (httpServer) {
        httpServer.on("upgrade", (req, socket, head) => {
          const path = (req.url || "").split("?")[0];
          if (path !== "/net/udp") return;
          wss.handleUpgrade(req, socket, head, (ws) => relay.onWs(ws, req.url));
        });
      }
      console.log("[udp-relay] mounted on /net (HTTP) and /net/udp (WS)");
    },
  };
}
