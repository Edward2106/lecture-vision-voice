import { describe, expect, it } from "vitest";
import {
  eligibleDescriptions, enqueue, initialCursor, planDescription, resetCursor, seekCursor, takeNext, tick, effectiveVolume,
} from "@/lib/scheduler";
import type { Description } from "@/types/pack";

const d = (id: string, t: number, extra: Partial<Description> = {}): Description => ({
  id, t, text: `text ${id}`, audio: null, duration_s: 2, placement: "gap", priority: 1, source: "ocr",
  grounded_score: 0.5, confidence_label: "high", ...extra,
});
const ids = (xs: Description[]) => xs.map((x) => x.id);
const all = [d("a", 0), d("b", 5), d("c", 5, { priority: 2 }), d("e", 10), d("f", 20)];

describe("scheduler", () => {
  it("fires on crossing, not exact match", () => {
    const r = tick({ t: 4.8, inclusive: false }, 5.13, all);
    expect(ids(r.due)).toEqual(["b", "c"]);
  });
  it("fires a description at t=0 from the initial cursor", () => {
    expect(ids(tick(initialCursor(), 0.2, all).due)).toEqual(["a"]);
  });
  it("does not double-play on repeated ticks", () => {
    const r1 = tick({ t: 4.9, inclusive: false }, 5.1, all);
    const r2 = tick(r1.cursor, 5.1, all);
    const r3 = tick(r2.cursor, 5.3, all);
    expect(r2.due).toEqual([]);
    expect(r3.due).toEqual([]);
  });
  it("skips descriptions on a forward seek", () => {
    const c = seekCursor(15);
    expect(ids(tick(c, 15.25, all).due)).toEqual([]);
    expect(tick({ t: 1, inclusive: false }, 18, all).due).toEqual([]);
  });
  it("replays crossed descriptions after a backward seek", () => {
    const after = tick({ t: 9.9, inclusive: false }, 10.1, all);
    expect(ids(after.due)).toEqual(["e"]);
    const back = tick(seekCursor(4), 5.1, all);
    expect(ids(back.due)).toEqual(["b", "c"]);
    const backBypass = tick(after.cursor, 3, all);
    expect(backBypass.cursor).toEqual(seekCursor(3));
  });
  it("fires a description exactly at the seek target", () => {
    expect(ids(tick(seekCursor(10), 10, all).due)).toEqual(["e"]);
  });
  it("orders equal timestamps by priority then id", () => {
    const q = enqueue([], [d("z", 5, { priority: 2 }), d("y", 5), d("x", 5)], null);
    expect(ids(q)).toEqual(["x", "y", "z"]);
  });
  it("serializes a busy queue and drops duplicates", () => {
    const q = enqueue([d("b", 5)], [d("b", 5), d("e", 10), d("a", 0)], "a");
    expect(ids(q)).toEqual(["b", "e"]);
    expect(takeNext(q, true).next).toBeNull();
    const t = takeNext(q, false);
    expect(t.next?.id).toBe("b");
    expect(ids(t.rest)).toEqual(["e"]);
  });
  it("filters by mode and priority", () => {
    expect(eligibleDescriptions(all, "off", "all")).toEqual([]);
    expect(ids(eligibleDescriptions(all, "audio", "essential"))).toEqual(["a", "b", "e", "f"]);
    expect(ids(eligibleDescriptions(all, "text", "all"))).toHaveLength(5);
  });
  it("after a mode change nothing at the current time fires, only later crossings", () => {
    const c = resetCursor(5);
    expect(tick(c, 5, all).due).toEqual([]);
    expect(ids(tick(c, 10.1, all).due)).toEqual(["e"]);
  });
  it("plans modes, uncertainty prefix and stale audio", () => {
    const u = d("u", 1, { audio: "a.mp3", confidence_label: "uncertain" });
    expect(planDescription(u, "off", { edited: false })).toBeNull();
    expect(planDescription(u, "text", { edited: false })?.announce).toBe("Possibly: text u");
    const mixed = planDescription(u, "audio", { edited: false });
    expect(mixed).toMatchObject({ pauseVideo: false, duck: true, useAudio: true, speechPrefix: "Possibly:" });
    expect(planDescription(u, "audio", { edited: true })).toMatchObject({ useAudio: false, speechText: "Possibly: text u" });
    expect(planDescription(d("p", 1, { placement: "pause" }), "audio", { edited: false })?.pauseVideo).toBe(true);
    expect(planDescription(d("g", 1), "pause", { edited: false })).toMatchObject({ pauseVideo: true, duck: false });
  });
  it("ducks to 30% and restores", () => {
    expect(effectiveVolume(0.8, true)).toBeCloseTo(0.24);
    expect(effectiveVolume(0.8, false)).toBe(0.8);
  });
});
