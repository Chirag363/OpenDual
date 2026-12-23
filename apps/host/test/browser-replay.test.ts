import { mkdtemp, rm, utimes } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { Replays } from "../src/browser-replay.ts";

it("keeps the first 100 steps of a task and the last 20 tasks", async () => {
  const root = await mkdtemp(join(tmpdir(), "opendual-replay-"));
  try {
    const replays = new Replays(root);
    const step = { did: "Clicked", site: "a.example" };
    for (let index = 0; index < 103; index++) await replays.add("bot", "long", step, undefined, index);
    expect(await replays.list("bot", "long")).toHaveLength(100);
    await utimes(join(root, "bot", "replay", "long"), 1, 1);
    for (let index = 0; index < 20; index++) await replays.add("bot", `run-${index}`, step, Buffer.from("x"), index);
    expect(await replays.list("bot", "long")).toEqual([]);
    expect(await replays.list("bot", "run-0")).toEqual([{ at: 0, ...step, picture: "0.jpg" }]);
    expect(await replays.picture("bot", "run-0", 0)).toBe("eA==");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
