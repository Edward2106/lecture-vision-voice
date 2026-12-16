"""Offline caption accuracy evaluation (`eval/caption_eval.py`).

Evaluates Deaf/hard-of-hearing caption quality with and without slide-derived ASR term biasing
against human reference transcripts (e.g. self-recorded lecture scripts) stored in `eval/gold/`.

Metrics (deterministic string & edit-distance computation — ZERO LLM judge):
1. Word Error Rate (`WER = (S + D + I) / N_ref`), reporting exact counts:
   `substitutions` (S), `deletions` (D), `insertions` (I), `hits` (H), `n_ref_words`, `n_hyp_words`.
2. Domain Term Recall (`term_recall`), where evaluation target terms come STRICTLY from the
   human reference (`gold.reference_terms` if listed by the human annotator, otherwise extracted
   from `gold.reference_transcript` via `extract_domain_terms_from_texts` — NEVER from slide OCR).
   Reports both unique-term recall (`matched_unique / total_unique` + Wilson 95% CI) and
   occurrence-weighted recall (`matched_occurrences / total_ref_occurrences`).
3. Plain outcome verdict (`"improved"`, `"no_improvement"`, or `"mixed"`): never claims an
   improvement unless BOTH WER fails to worsen (or improves) and term recall improves, or WER
   strictly decreases without losing term recall.
"""

from __future__ import annotations

from collections import Counter
import csv
from dataclasses import asdict, dataclass
from datetime import datetime, timezone
import json
from pathlib import Path
import re
from typing import Any, Sequence

from eval.annotate_helper import parse_vtt_cues_simple
from eval.gold_validator import GoldClip, load_gold_with_reference_transcripts
from eval.metrics import WilsonInterval, wilson_interval
from pipeline.asr import ASRProvider, invoke_asr_provider
from pipeline.config import PipelineConfig, save_run_metadata
from pipeline.schemas import SlideOCR
from pipeline.terms import TermBiasConfig, extract_domain_terms_from_texts, extract_slide_terms

_WORD_NORM_RE = re.compile(
    r"[A-Za-z0-9\u00C0-\u024F\u1E00-\u1EFF]+(?:[-_][A-Za-z0-9\u00C0-\u024F\u1E00-\u1EFF]+)*"
)


def normalize_words_for_wer(text: str) -> list[str]:
    """Lowercases text and extracts word tokens (preserving internal hyphens/underscores/digits)."""
    return [m.group(0).lower() for m in _WORD_NORM_RE.finditer(text)]


@dataclass(frozen=True)
class WERMetrics:
    substitutions: int
    deletions: int
    insertions: int
    hits: int
    n_ref_words: int
    n_hyp_words: int
    wer: float | None

    @property
    def total_errors(self) -> int:
        return self.substitutions + self.deletions + self.insertions

    def to_dict(self) -> dict[str, Any]:
        out = asdict(self)
        out["total_errors"] = self.total_errors
        return out


@dataclass(frozen=True)
class TermRecallMetrics:
    n_unique_ref_terms: int
    n_matched_unique_terms: int
    unique_recall: float | None
    unique_wilson_95: WilsonInterval
    total_ref_occurrences: int
    matched_occurrences: int
    occurrence_recall: float | None
    matched_terms: list[str]
    missed_terms: list[str]

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


def compute_wer(reference_text: str, hypothesis_text: str) -> WERMetrics:
    """Computes exact word-level Levenshtein alignment (`S`, `D`, `I`, `H`) and `WER`."""
    ref = normalize_words_for_wer(reference_text)
    hyp = normalize_words_for_wer(hypothesis_text)
    n = len(ref)
    m = len(hyp)

    if n == 0:
        return WERMetrics(
            substitutions=0,
            deletions=0,
            insertions=m,
            hits=0,
            n_ref_words=0,
            n_hyp_words=m,
            wer=None,
        )

    # dp[i][j] = min edit distance between ref[:i] and hyp[:j]
    # op[i][j]: 0=hit, 1=sub, 2=del, 3=ins
    dp = [[0] * (m + 1) for _ in range(n + 1)]
    op = [[0] * (m + 1) for _ in range(n + 1)]

    for i in range(1, n + 1):
        dp[i][0] = i
        op[i][0] = 2
    for j in range(1, m + 1):
        dp[0][j] = j
        op[0][j] = 3

    for i in range(1, n + 1):
        rw = ref[i - 1]
        for j in range(1, m + 1):
            hw = hyp[j - 1]
            if rw == hw:
                dp[i][j] = dp[i - 1][j - 1]
                op[i][j] = 0
            else:
                sub_cost = dp[i - 1][j - 1] + 1
                del_cost = dp[i - 1][j] + 1
                ins_cost = dp[i][j - 1] + 1
                best = min(sub_cost, del_cost, ins_cost)
                dp[i][j] = best
                if best == sub_cost:
                    op[i][j] = 1
                elif best == del_cost:
                    op[i][j] = 2
                else:
                    op[i][j] = 3

    subs = dels = ins = hits = 0
    i, j = n, m
    while i > 0 or j > 0:
        code = op[i][j]
        if i > 0 and j > 0 and code == 0:
            hits += 1
            i -= 1
            j -= 1
        elif i > 0 and j > 0 and code == 1:
            subs += 1
            i -= 1
            j -= 1
        elif i > 0 and code == 2:
            dels += 1
            i -= 1
        else:
            ins += 1
            j -= 1

    wer = round((subs + dels + ins) / float(n), 4)
    return WERMetrics(
        substitutions=subs,
        deletions=dels,
        insertions=ins,
        hits=hits,
        n_ref_words=n,
        n_hyp_words=m,
        wer=wer,
    )


def _count_term_occurrences(text: str, term: str) -> int:
    clean_t = term.strip()
    if not clean_t:
        return 0
    pattern = re.compile(rf"(?<![A-Za-z0-9_]){re.escape(clean_t)}(?![A-Za-z0-9_])", re.IGNORECASE)
    return len(pattern.findall(text))


def resolve_reference_terms(
    reference_transcript: str,
    explicit_reference_terms: Sequence[str] | None = None,
    term_config: TermBiasConfig | None = None,
) -> list[str]:
    """Resolves evaluation target terms STRICTLY from human reference annotations/text (never OCR)."""
    if explicit_reference_terms:
        seen: set[str] = set()
        out: list[str] = []
        for t in explicit_reference_terms:
            clean = t.strip()
            if clean and clean.lower() not in seen:
                seen.add(clean.lower())
                out.append(clean)
        return out
    return extract_domain_terms_from_texts([reference_transcript], config=term_config)


def compute_term_recall(
    reference_transcript: str,
    hypothesis_transcript: str,
    *,
    reference_terms: Sequence[str] | None = None,
    term_config: TermBiasConfig | None = None,
    confidence_level: float = 0.95,
) -> TermRecallMetrics:
    """Computes unique and occurrence-weighted domain term recall using reference-derived terms only."""
    terms = resolve_reference_terms(reference_transcript, reference_terms, term_config=term_config)

    matched_terms: list[str] = []
    missed_terms: list[str] = []
    total_ref_occ = 0
    matched_occ = 0

    for term in terms:
        ref_c = max(1, _count_term_occurrences(reference_transcript, term))
        hyp_c = _count_term_occurrences(hypothesis_transcript, term)
        total_ref_occ += ref_c
        matched_occ += min(ref_c, hyp_c)
        if hyp_c > 0:
            matched_terms.append(term)
        else:
            missed_terms.append(term)

    n_unique = len(terms)
    n_matched = len(matched_terms)
    u_ci = wilson_interval(n_matched, n_unique, confidence_level=confidence_level)
    occ_recall = round(matched_occ / float(total_ref_occ), 4) if total_ref_occ > 0 else None

    return TermRecallMetrics(
        n_unique_ref_terms=n_unique,
        n_matched_unique_terms=n_matched,
        unique_recall=u_ci.rate,
        unique_wilson_95=u_ci,
        total_ref_occurrences=total_ref_occ,
        matched_occurrences=matched_occ,
        occurrence_recall=occ_recall,
        matched_terms=matched_terms,
        missed_terms=missed_terms,
    )


def summarize_biasing_verdict(
    unbiased_wer: float | None,
    biased_wer: float | None,
    unbiased_recall: float | None,
    biased_recall: float | None,
) -> tuple[str, str]:
    """Classifies paired comparison plainly without exaggerating or hiding non-improvements."""
    if unbiased_wer is None or biased_wer is None:
        return ("insufficient_data", "Reference word count was zero; WER unavailable.")

    wer_delta = round(biased_wer - unbiased_wer, 4)
    rec_delta = (
        round(biased_recall - unbiased_recall, 4)
        if (biased_recall is not None and unbiased_recall is not None)
        else 0.0
    )

    if wer_delta < 0 and rec_delta >= 0:
        return (
            "improved",
            f"Slide-OCR term biasing reduced WER by {abs(wer_delta):.4f} and changed term recall by {rec_delta:+.4f}.",
        )
    if wer_delta <= 0 and rec_delta > 0:
        return (
            "improved",
            f"Slide-OCR term biasing improved reference term recall by {rec_delta:+.4f} without increasing WER ({wer_delta:+.4f}).",
        )
    if wer_delta == 0 and rec_delta == 0:
        return (
            "no_improvement",
            "Slide-OCR term biasing produced zero change in WER or reference term recall.",
        )
    if wer_delta > 0 and rec_delta <= 0:
        return (
            "no_improvement",
            f"Slide-OCR term biasing did NOT improve captions (WER worsened by {wer_delta:+.4f}, term recall {rec_delta:+.4f}).",
        )
    return (
        "mixed",
        f"Slide-OCR term biasing showed a trade-off (WER {wer_delta:+.4f}, reference term recall {rec_delta:+.4f}).",
    )


@dataclass(frozen=True)
class CaptionEvalRunArtifacts:
    run_dir: Path
    summary_json_path: Path
    summary_csv_path: Path
    verdict: str
    verdict_message: str


def _read_pack_transcript_text(pack_dir: Path) -> str:
    manifest = json.loads((pack_dir / "manifest.json").read_text(encoding="utf-8"))
    vtt_path = pack_dir / manifest["files"]["captions"]
    cues = parse_vtt_cues_simple(vtt_path)
    return " ".join(body for _s, _e, body in cues)


def _read_pack_ocr_bias_terms(pack_dir: Path, bias_cfg: TermBiasConfig) -> list[str]:
    manifest = json.loads((pack_dir / "manifest.json").read_text(encoding="utf-8"))
    slide_ocrs = [
        SlideOCR(slide_index=idx, t=float(s["t"]), text=str(s.get("ocr_text", "")))
        for idx, s in enumerate(manifest.get("slides", []))
    ]
    return extract_slide_terms(slide_ocrs, bias_cfg)


def run_caption_evaluation(
    config: PipelineConfig | None = None,
    *,
    gold_dir: str | Path | None = None,
    unbiased_packs_dir: str | Path | None = None,
    biased_packs_dir: str | Path | None = None,
    audio_dir: str | Path | None = None,
    asr_provider: ASRProvider | None = None,
    results_root: str | Path | None = None,
    run_id: str | None = None,
) -> CaptionEvalRunArtifacts:
    """Evaluates caption WER and reference-term recall with and without slide-OCR biasing.
    Refuses loudly if `gold_dir` lacks human `reference_transcript` entries.
    """
    cfg = config or PipelineConfig()
    resolved_gold_dir = Path(gold_dir or cfg.eval.gold_dir)

    # Gate: Refuse immediately if human reference transcripts are missing!
    clips = load_gold_with_reference_transcripts(resolved_gold_dir)

    out_root = Path(results_root or cfg.eval.results_dir)
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    rid = run_id or f"caption_eval_{stamp}"
    run_dir = out_root / rid
    clips_dir = run_dir / "caption_clips"
    clips_dir.mkdir(parents=True, exist_ok=True)
    save_run_metadata(run_dir, cfg, extra={"n_caption_gold_clips": len(clips)})

    unb_root = Path(unbiased_packs_dir) if unbiased_packs_dir else None
    bia_root = Path(biased_packs_dir) if biased_packs_dir else None
    aud_root = Path(audio_dir) if audio_dir else None

    tot_unb_s = tot_unb_d = tot_unb_i = tot_unb_h = tot_ref_w = tot_unb_hyp_w = 0
    tot_bia_s = tot_bia_d = tot_bia_i = tot_bia_h = tot_bia_hyp_w = 0
    tot_unique_terms = tot_unb_matched_u = tot_bia_matched_u = 0
    tot_ref_occ = tot_unb_occ = tot_bia_occ = 0

    for clip in clips:
        assert clip.reference_transcript is not None
        if unb_root is not None and bia_root is not None:
            unb_pack = unb_root / clip.clip_id
            bia_pack = bia_root / clip.clip_id
            if not unb_pack.is_dir() or not bia_pack.is_dir():
                raise FileNotFoundError(
                    f"Expected both unbiased pack ({unb_pack}) and biased pack ({bia_pack}) for clip {clip.clip_id!r}."
                )
            unb_text = _read_pack_transcript_text(unb_pack)
            bia_text = _read_pack_transcript_text(bia_pack)
            ocr_bias_terms = _read_pack_ocr_bias_terms(bia_pack, cfg.asr.biasing)
        elif asr_provider is not None:
            # Direct paired ASR run (unbiased vs biased with slide-OCR terms)
            base_pack = Path(clip.pack_dir) if clip.pack_dir else (unb_root / clip.clip_id if unb_root else None)
            ocr_bias_terms = (
                _read_pack_ocr_bias_terms(base_pack, cfg.asr.biasing)
                if (base_pack and base_pack.is_dir())
                else []
            )
            audio_file: Path | None = None
            if aud_root is not None and (aud_root / f"{clip.clip_id}.wav").is_file():
                audio_file = aud_root / f"{clip.clip_id}.wav"
            elif base_pack is not None and (base_pack / "lecture-audio.wav").is_file():
                audio_file = base_pack / "lecture-audio.wav"
            elif clip.video_path and Path(clip.video_path).is_file():
                audio_file = Path(clip.video_path)
            if audio_file is None:
                raise FileNotFoundError(
                    f"Audio input not found for clip {clip.clip_id!r} during direct ASR caption evaluation."
                )
            res_unb = invoke_asr_provider(asr_provider, audio_file, bias_terms=None)
            res_bia = invoke_asr_provider(asr_provider, audio_file, bias_terms=ocr_bias_terms)
            unb_text = " ".join(s.text for s in res_unb.segments)
            bia_text = " ".join(s.text for s in res_bia.segments)
        else:
            raise ValueError(
                "Provide either (--unbiased-packs-dir and --biased-packs-dir) or an ASR provider with audio."
            )

        wer_unb = compute_wer(clip.reference_transcript, unb_text)
        wer_bia = compute_wer(clip.reference_transcript, bia_text)

        rec_unb = compute_term_recall(
            clip.reference_transcript,
            unb_text,
            reference_terms=clip.reference_terms,
            term_config=cfg.asr.biasing,
            confidence_level=cfg.eval.confidence_level,
        )
        rec_bia = compute_term_recall(
            clip.reference_transcript,
            bia_text,
            reference_terms=clip.reference_terms,
            term_config=cfg.asr.biasing,
            confidence_level=cfg.eval.confidence_level,
        )

        tot_unb_s += wer_unb.substitutions
        tot_unb_d += wer_unb.deletions
        tot_unb_i += wer_unb.insertions
        tot_unb_h += wer_unb.hits
        tot_ref_w += wer_unb.n_ref_words
        tot_unb_hyp_w += wer_unb.n_hyp_words

        tot_bia_s += wer_bia.substitutions
        tot_bia_d += wer_bia.deletions
        tot_bia_i += wer_bia.insertions
        tot_bia_h += wer_bia.hits
        tot_bia_hyp_w += wer_bia.n_hyp_words

        tot_unique_terms += rec_unb.n_unique_ref_terms
        tot_unb_matched_u += rec_unb.n_matched_unique_terms
        tot_bia_matched_u += rec_bia.n_matched_unique_terms
        tot_ref_occ += rec_unb.total_ref_occurrences
        tot_unb_occ += rec_unb.matched_occurrences
        tot_bia_occ += rec_bia.matched_occurrences

        clip_out = {
            "clip_id": clip.clip_id,
            "annotator": clip.annotator,
            "slide_ocr_bias_terms_supplied": ocr_bias_terms,
            "reference_terms_evaluated": resolve_reference_terms(
                clip.reference_transcript, clip.reference_terms, term_config=cfg.asr.biasing
            ),
            "without_biasing": {
                "wer": wer_unb.to_dict(),
                "term_recall": rec_unb.to_dict(),
            },
            "with_biasing": {
                "wer": wer_bia.to_dict(),
                "term_recall": rec_bia.to_dict(),
            },
        }
        (clips_dir / f"{clip.clip_id}.json").write_text(
            json.dumps(clip_out, indent=2, ensure_ascii=False) + "\n",
            encoding="utf-8",
        )

    agg_unb_wer = round((tot_unb_s + tot_unb_d + tot_unb_i) / float(tot_ref_w), 4) if tot_ref_w > 0 else None
    agg_bia_wer = round((tot_bia_s + tot_bia_d + tot_bia_i) / float(tot_ref_w), 4) if tot_ref_w > 0 else None

    unb_u_ci = wilson_interval(tot_unb_matched_u, tot_unique_terms, cfg.eval.confidence_level)
    bia_u_ci = wilson_interval(tot_bia_matched_u, tot_unique_terms, cfg.eval.confidence_level)

    unb_occ_rate = round(tot_unb_occ / float(tot_ref_occ), 4) if tot_ref_occ > 0 else None
    bia_occ_rate = round(tot_bia_occ / float(tot_ref_occ), 4) if tot_ref_occ > 0 else None

    verdict, verdict_msg = summarize_biasing_verdict(
        agg_unb_wer, agg_bia_wer, unb_u_ci.rate, bia_u_ci.rate
    )

    summary_payload = {
        "run_id": rid,
        "generated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "n_clips": len(clips),
        "scoring_method": "Exact word-level Levenshtein WER and reference-derived term recall (no LLM judge).",
        "term_source_note": "Evaluated domain terms are taken strictly from human reference transcripts/lists, never from slide OCR.",
        "verdict": verdict,
        "verdict_message": verdict_msg,
        "without_biasing": {
            "substitutions": tot_unb_s,
            "deletions": tot_unb_d,
            "insertions": tot_unb_i,
            "hits": tot_unb_h,
            "n_ref_words": tot_ref_w,
            "n_hyp_words": tot_unb_hyp_w,
            "wer": agg_unb_wer,
            "unique_term_recall": unb_u_ci.to_dict(),
            "matched_term_occurrences": tot_unb_occ,
            "total_ref_term_occurrences": tot_ref_occ,
            "occurrence_term_recall": unb_occ_rate,
        },
        "with_biasing": {
            "substitutions": tot_bia_s,
            "deletions": tot_bia_d,
            "insertions": tot_bia_i,
            "hits": tot_bia_h,
            "n_ref_words": tot_ref_w,
            "n_hyp_words": tot_bia_hyp_w,
            "wer": agg_bia_wer,
            "unique_term_recall": bia_u_ci.to_dict(),
            "matched_term_occurrences": tot_bia_occ,
            "total_ref_term_occurrences": tot_ref_occ,
            "occurrence_term_recall": bia_occ_rate,
        },
    }
    summary_json_path = run_dir / "caption_eval_summary.json"
    summary_json_path.write_text(
        json.dumps(summary_payload, indent=2, ensure_ascii=False) + "\n",
        encoding="utf-8",
    )

    summary_csv_path = run_dir / "caption_eval_summary.csv"
    with summary_csv_path.open("w", newline="", encoding="utf-8") as cf:
        writer = csv.writer(cf)
        writer.writerow(
            [
                "condition",
                "n_clips",
                "n_ref_words",
                "n_hyp_words",
                "substitutions",
                "deletions",
                "insertions",
                "wer",
                "matched_unique_terms",
                "total_unique_ref_terms",
                "unique_term_recall",
                "matched_term_occurrences",
                "total_ref_term_occurrences",
                "occurrence_term_recall",
            ]
        )
        writer.writerow(
            [
                "without_biasing",
                len(clips),
                tot_ref_w,
                tot_unb_hyp_w,
                tot_unb_s,
                tot_unb_d,
                tot_unb_i,
                agg_unb_wer,
                tot_unb_matched_u,
                tot_unique_terms,
                unb_u_ci.rate,
                tot_unb_occ,
                tot_ref_occ,
                unb_occ_rate,
            ]
        )
        writer.writerow(
            [
                "with_biasing",
                len(clips),
                tot_ref_w,
                tot_bia_hyp_w,
                tot_bia_s,
                tot_bia_d,
                tot_bia_i,
                agg_bia_wer,
                tot_bia_matched_u,
                tot_unique_terms,
                bia_u_ci.rate,
                tot_bia_occ,
                tot_ref_occ,
                bia_occ_rate,
            ]
        )

    return CaptionEvalRunArtifacts(
        run_dir=run_dir,
        summary_json_path=summary_json_path,
        summary_csv_path=summary_csv_path,
        verdict=verdict,
        verdict_message=verdict_msg,
    )
