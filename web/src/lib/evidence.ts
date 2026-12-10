const record = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
const rate = (v: unknown) =>
  typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 1 ? v : null;
const count = (v: unknown) =>
  typeof v === "number" && Number.isSafeInteger(v) && v >= 0 ? v : null;
const string = (v: unknown) => (typeof v === "string" && v.trim() ? v : null);

function detectionRow(raw: unknown) {
  const { precision, recall, f1 } = record(raw);
  return [rate(precision), rate(recall), rate(f1)] as const;
}

export function parseEvidence(raw: unknown) {
  const {
    schema_version,
    n_clips,
    n_gold_items,
    detection,
    grounding_rate,
    gap_fit_rate,
    qa_proxy,
    notes,
    generated_at,
  } = record(raw);
  if (schema_version !== 1) return null;
  const { pipeline, baseline } = record(detection);
  const { with_descriptions, without_descriptions, n_questions, judge } = record(qa_proxy);
  const result = {
    clips: count(n_clips),
    gold: count(n_gold_items),
    pipeline: detectionRow(pipeline),
    baseline: detectionRow(baseline),
    baselineName: string(record(baseline)["name"]),
    grounding: rate(grounding_rate),
    gap: rate(gap_fit_rate),
    withDescriptions: rate(with_descriptions),
    withoutDescriptions: rate(without_descriptions),
    questions: count(n_questions),
    judge: string(judge),
    notes: string(notes),
    generated: string(generated_at),
  };
  return [
    result.clips,
    result.gold,
    ...result.pipeline,
    ...result.baseline,
    result.grounding,
    result.gap,
    result.withDescriptions,
    result.withoutDescriptions,
  ].some((v) => v !== null)
    ? result
    : null;
}

export type Evidence = NonNullable<ReturnType<typeof parseEvidence>>;
export type EvidenceResult = { state: "missing" | "invalid" } | { state: "ready"; data: Evidence };

export async function loadEvidence(): Promise<EvidenceResult> {
  try {
    const response = await fetch("/packs/evidence.json", { redirect: "error" });
    if (response.status === 404) return { state: "missing" };
    if (!response.ok) return { state: "invalid" };
    const body = await response.text();
    if (
      /^\s*<(?:!doctype\s+html|html\b)/i.test(body) ||
      response.headers.get("content-type")?.includes("text/html")
    )
      return { state: "missing" };
    const data = parseEvidence(JSON.parse(body));
    return data ? { state: "ready", data } : { state: "invalid" };
  } catch {
    return { state: "invalid" };
  }
}
