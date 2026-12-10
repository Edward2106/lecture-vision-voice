import { describe, expect, it } from "vitest";
import {
  MAX_TICK_GAP_S,
  eligibleDescriptions, enqueue, initialCursor, pickLocalVoice, planDescription, resetCursor, seekCursor, spokenText, takeNext, tick, effectiveVolume,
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
  it("skips descriptions on a forward seek (including small seeks via seekCursor)", () => {
    // Authoritative seek events skip crossed descriptions even for small seeks (< MAX_TICK_GAP_S).
    const smallSeek = seekCursor(5.5);
    expect(ids(tick(smallSeek, 5.75, all).due)).toEqual([]);
    // Larger authoritative forward seek.
    const c = seekCursor(15);
    expect(ids(tick(c, 15.25, all).due)).toEqual([]);
  });
  it("skips descriptions on an unannounced large forward jump (> MAX_TICK_GAP_S)", () => {
    const r = tick({ t: 1, inclusive: false }, 1 + MAX_TICK_GAP_S + 0.5, all);
    expect(r.due).toEqual([]);
    expect(r.cursor).toEqual(resetCursor(1 + MAX_TICK_GAP_S + 0.5));
  });
  it("does not drop descriptions during 2x background-throttled continuous playback (~2.2s media steps)", () => {
    let c = resetCursor(3.5);
    const r1 = tick(c, 5.7, all); // 2.2s delta (> 2s old threshold, <= MAX_TICK_GAP_S)
    expect(ids(r1.due)).toEqual(["b", "c"]);
    c = r1.cursor;
    const r2 = tick(c, 7.9, all);
    expect(r2.due).toEqual([]);
    c = r2.cursor;
    const r3 = tick(c, 10.1, all);
    expect(ids(r3.due)).toEqual(["e"]);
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
    let c = resetCursor(5);
    const atChange = tick(c, 5, all);
    expect(atChange.due).toEqual([]);
    c = atChange.cursor;
    // Step through realistic continuous playback increments (~1.25s..1.5s) across t=10.
    for (const t of [6.25, 7.5, 8.75, 9.75]) {
      const step = tick(c, t, all);
      expect(step.due).toEqual([]);
      c = step.cursor;
    }
    const crossed = tick(c, 10.1, all);
    expect(ids(crossed.due)).toEqual(["e"]);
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
  it("ducks to 30% and restores, clamping non-finite or out-of-range inputs", () => {
    expect(effectiveVolume(0.8, true)).toBeCloseTo(0.24);
    expect(effectiveVolume(0.8, false)).toBe(0.8);
    expect(effectiveVolume(1.5, true)).toBeCloseTo(0.3);
    expect(effectiveVolume(-0.2, false)).toBe(0);
    expect(effectiveVolume(Number.NaN, true)).toBeCloseTo(0.3);
  });
  it("picks only local on-device voices matching the lecture language", () => {
    const voices = [
      { lang: "en-US", localService: false, default: true, name: "Cloud EN" },
      { lang: "fr-FR", localService: true, default: true, name: "Local FR" },
      { lang: "en-GB", localService: true, default: false, name: "Local EN-GB" },
      { lang: "en-US", localService: true, default: true, name: "Local EN-US" },
    ];
    expect(pickLocalVoice(voices, "en")?.name).toBe("Local EN-US");
    expect(pickLocalVoice(voices.filter((v) => !v.localService), "en")).toBeNull();
    expect(pickLocalVoice(voices, "de")).toBeNull();
  });
  it("prefixes uncertain descriptions with 'Possibly:' in spokenText", () => {
    expect(spokenText(d("h", 1, { confidence_label: "high" }))).toBe("text h");
    expect(spokenText(d("u", 1, { confidence_label: "uncertain" }))).toBe("Possibly: text u");
  });
});
