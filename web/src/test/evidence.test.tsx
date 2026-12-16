import { render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { loadEvidence, parseEvidence } from "@/lib/evidence";
import { Evidence } from "@/components/Evidence";

afterEach(() => vi.unstubAllGlobals());
it.each([
  [404, ""],
  [200, "<!doctype html><html>"],
])("recognizes missing data", async (status, body) => {
  vi.stubGlobal("fetch", async () => new Response(String(body), { status: Number(status) }));
  expect(await loadEvidence()).toEqual({ state: "missing" });
});
it.each(["{", '{"schema_version":2}', '{"schema_version":1,"n_clips":-1}'])(
  "rejects invalid evidence",
  async (body) => {
    vi.stubGlobal("fetch", async () => new Response(body));
    expect(await loadEvidence()).toEqual({ state: "invalid" });
  },
);
it("preserves valid siblings and actual zeroes", () => {
  expect(
    parseEvidence({
      schema_version: 1,
      n_clips: 1.5,
      n_gold_items: -1,
      grounding_rate: 1.3,
      gap_fit_rate: 0,
      detection: { pipeline: { precision: Infinity, recall: 0.4 } },
    }),
  ).toMatchObject({
    clips: null,
    gold: null,
    grounding: null,
    gap: 0,
    pipeline: [null, 0.4, null],
  });
});
it("renders chart values in captioned tables with scoped headers", async () => {
  vi.stubGlobal("fetch", async () =>
    Response.json({ schema_version: 1, n_clips: 3, detection: { pipeline: { recall: 0.42 } } }),
  );
  render(<Evidence />);
  expect(await screen.findByRole("cell", { name: "42%" })).toBeVisible();
  expect(
    screen
      .getAllByRole("table")
      .every((el) => el.querySelector("caption") && el.querySelector("th[scope=row]")),
  ).toBe(true);
  expect(screen.getAllByRole("cell", { name: "Unavailable" }).length).toBeGreaterThan(0);
});
it.each([
  ["en", "No evaluation data yet"],
  ["vi", "Chưa có dữ liệu đánh giá"],
])("shows exact empty state in %s", async (language, message) => {
  localStorage.setItem("lecturesight-settings-v1", JSON.stringify({ language }));
  vi.stubGlobal("fetch", async () => new Response(null, { status: 404 }));
  render(<Evidence />);
  expect(await screen.findByText(message!)).toBeVisible();
  localStorage.clear();
});

it("labels independent results as provisional and keeps negative findings visible", async () => {
  vi.stubGlobal("fetch", async () => new Response("", { status: 404 }));
  render(<Evidence />);
  expect(screen.getByText(/AI-assisted UNVERIFIED references/)).toBeInTheDocument();
  expect(screen.getByText(/Jaccard decreased while Graph increased/)).toBeInTheDocument();
  expect(screen.getByText(/2.54% to 4.33%/)).toBeInTheDocument();
});
