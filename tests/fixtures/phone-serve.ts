import { createServer, request as httpRequest, type IncomingMessage } from "node:http";

export const GENERATED_LOGIN = "generated@example.com";

/** Stands in for Tailscale Serve: forwards HTTP and WebSocket traffic and adds the signed-in tailnet login. */
export async function generatedServe(port: number) {
  const forward = (incoming: IncomingMessage) => httpRequest({ host: "127.0.0.1", port, method: incoming.method, path: incoming.url,
    headers: { ...incoming.headers, "tailscale-user-login": GENERATED_LOGIN } });
  const server = createServer((incoming, outgoing) => {
    const upstream = forward(incoming);
    upstream.on("response", (response) => { outgoing.writeHead(response.statusCode!, response.headers); response.pipe(outgoing); });
    upstream.on("error", () => outgoing.destroy());
    incoming.pipe(upstream);
  });
  server.on("upgrade", (incoming, socket, head) => {
    const upstream = forward(incoming);
    upstream.on("upgrade", (response, target, first) => {
      socket.write(`HTTP/1.1 101 Switching Protocols\r\n${Object.entries(response.headers).map(([name, value]) => `${name}: ${String(value)}`).join("\r\n")}\r\n\r\n`);
      if (first.length) socket.write(first);
      if (head.length) target.write(head);
      socket.pipe(target).pipe(socket);
      socket.on("error", () => target.destroy()); target.on("error", () => socket.destroy());
    });
    upstream.on("response", () => socket.destroy()); upstream.on("error", () => socket.destroy());
    upstream.end();
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const address = server.address(); if (!address || typeof address === "string") throw new Error("Generated Serve bind failed.");
  return { url: `http://127.0.0.1:${address.port}`, close: async () => { server.closeAllConnections(); await new Promise<void>((done) => server.close(() => done())); } };
}
