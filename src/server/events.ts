import type http from "node:http";
import type { ServerEvent } from "./api.ts";

/** Server-sent events to every open UI tab. */
export class EventHub {
  private clients = new Set<http.ServerResponse>();
  private last: ServerEvent | null = null;

  attach(res: http.ServerResponse): void {
    res.writeHead(200, {
      "content-type": "text/event-stream",
      "cache-control": "no-store",
      connection: "keep-alive",
    });
    res.write(": connected\n\n");
    if (this.last) { res.write(`data: ${JSON.stringify(this.last)}\n\n`); }
    this.clients.add(res);
    res.on("close", () => this.clients.delete(res));
  }

  send(event: ServerEvent): void {
    this.last = event;
    const line = `data: ${JSON.stringify(event)}\n\n`;
    for (const res of this.clients) { res.write(line); }
  }

  close(): void {
    for (const res of this.clients) { res.end(); }
    this.clients.clear();
  }
}
