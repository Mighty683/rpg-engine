import { expect } from "vite-plus/test";
import type { ApiFixture } from "./fixtures.ts";

export type StreamReader = ReadableStreamDefaultReader<Uint8Array>;

export async function openGameEventStream(
  fixture: ApiFixture,
  actor: string,
  readers: StreamReader[],
) {
  const response = await fixture.request(`/games/${fixture.ids.game}/events`, actor);
  expect(response.status).toBe(200);
  const reader = response.body!.getReader();
  readers.push(reader);
  const decoder = new TextDecoder();
  let buffer = "";
  return async function event() {
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      while (!buffer.includes("\n\n")) {
        const { done, value } = await Promise.race([
          reader.read(),
          new Promise<never>((_, reject) => {
            timeout = setTimeout(() => reject(new Error("Expected a game event")), 1800);
          }),
        ]);
        clearTimeout(timeout);
        if (done) throw new Error("Game event stream ended");
        buffer += decoder.decode(value, { stream: true });
      }
      const end = buffer.indexOf("\n\n");
      const next = buffer.slice(0, end);
      buffer = buffer.slice(end + 2);
      return next;
    } finally {
      clearTimeout(timeout);
    }
  };
}
