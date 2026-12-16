import { loadEvidence, type EvidenceResult } from "@/lib/evidence";
import { useEffect, useState } from "react";
import { useI18n } from "@/i18n";
import exploratory from "@/lib/exploratory-results.json";

export function Evidence() {
  const { t, lang } = useI18n();
  const [result, setResult] = useState<EvidenceResult>();
  useEffect(() => {
    let active = true;
    void loadEvidence().then((value) => {
      if (active) setResult(value);
    });
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    document.title = t("evidence.metaTitle");
  }, [t]);
  const data = result?.state === "ready" ? result.data : null;
  const unavailable = t("evidence.unavailable");
  const number = new Intl.NumberFormat(lang);
  const percent = new Intl.NumberFormat(lang, { style: "percent", maximumFractionDigits: 2 });
  const scope = {
    clips: data?.clips == null ? unavailable : number.format(data.clips),
    gold: data?.gold == null ? unavailable : number.format(data.gold),
  };
  function cell(value: number | null, index: number) {
    return (
      <td key={index} className="p-1">
        {value === null ? (
          unavailable
        ) : (
          <>
            {percent.format(value)}
            <span
              aria-hidden="true"
              className="block border-b-4 border-current"
              style={{ width: percentWidth(value) }}
            />
          </>
        )}
      </td>
    );
  }
  return (
    <article className="max-w-prose space-y-4 break-words">
      <h1 className="text-4xl font-bold">{t("evidence.heading")}</h1>
      <p role="status">
        {!result
          ? t("evidence.loading")
          : result.state === "missing"
            ? t("evidence.missingTitle")
            : result.state === "invalid"
              ? t("evidence.invalidTitle")
              : null}
      </p>
      {data && (
        <>
          <p>{t("evidence.scopeNote", scope)}</p>
          {data.generated && <p>{t("evidence.generatedAt", { date: data.generated })}</p>}
          <table className="w-full table-fixed text-start">
            <caption>{t("evidence.detectionCaption", scope)}</caption>
            <thead>
              <tr>
                {(["colSystem", "colPrecision", "colRecall", "colF1"] as const).map((key) => (
                  <th scope="col" className="p-1" key={key}>
                    {t(`evidence.${key}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr>
                <th scope="row">{t("evidence.pipelineName")}</th>
                {data.pipeline.map(cell)}
              </tr>
              <tr>
                <th scope="row">{data.baselineName ?? t("evidence.baselineDefault")}</th>
                {data.baseline.map(cell)}
              </tr>
            </tbody>
          </table>
          <table className="w-full">
            <caption>{t("evidence.qualityHeading")}</caption>
            <thead>
              <tr>
                <th scope="col">{t("evidence.colMetric")}</th>
                <th scope="col">{t("evidence.colRate")}</th>
              </tr>
            </thead>
            <tbody>
              {(
                [
                  ["groundingRate", data.grounding],
                  ["gapFitRate", data.gap],
                  ["qaWith", data.withDescriptions],
                  ["qaWithout", data.withoutDescriptions],
                ] as const
              ).map(([key, value]) => (
                <tr key={key}>
                  <th scope="row">{t(`evidence.${key}`)}</th>
                  {cell(value, 0)}
                </tr>
              ))}
            </tbody>
          </table>
          {data.questions !== null && <p>{t("evidence.qaQuestions", { count: data.questions })}</p>}
          {data.judge && <p>{t("evidence.qaJudge", { judge: data.judge })}</p>}
          {data.notes && <p>{data.notes}</p>}
        </>
      )}
      <section className="space-y-3" aria-label={lang === "vi" ? "Kết quả thăm dò" : "Exploratory results"}>
        <h2 className="text-2xl font-bold">{lang === "vi" ? "Thăm dò · Tham chiếu AI-assisted chưa xác minh" : "Exploratory · AI-assisted UNVERIFIED references"}</h2>
        <p>{lang === "vi"
          ? "Hai đoạn bài giảng cùng giảng viên. Ghép thời gian một-một với dung sai 2 giây; mốc tham chiếu chưa được con người xác minh. Điểm này chỉ đo sự trùng khớp thời gian. Kết quả Jaccard giảm, Graph tăng. Chưa có nghiên cứu mức độ hiểu bài của người học."
          : "Two excerpts share a lecturer. One-to-one temporal matching uses a 2-second tolerance against references awaiting human verification. These scores measure temporal agreement. Jaccard decreased while Graph increased. Learner comprehension has not been studied."}</p>
        <table className="w-full table-fixed break-all text-start">
          <caption>{lang === "vi" ? "So sánh pipeline trên hai đoạn độc lập với CS50" : "Pipeline comparison on two excerpts independent of CS50"}</caption>
          <thead><tr>{["Run", "TP", "FP", "FN", "Precision", "Recall", "F1"].map(label => <th scope="col" key={label} className="p-1">{label}</th>)}</tr></thead>
          <tbody>{exploratory.rows.map(row => <tr key={row.lecture}>
            <th scope="row" className="p-1 break-all">{row.lecture}</th>
            {[row.tp, row.fp, row.fn].map((v, i) => <td className="p-1" key={i}>{v}</td>)}
            {[row.precision, row.recall, row.f1].map(cell)}
          </tr>)}</tbody>
        </table>
        <p>{lang === "vi" ? "QA proxy bằng Qwen cho cùng điểm ở hai phiên bản: Jaccard 4/6 với transcript và 5/6 khi thêm mô tả; Graph 3/6 và 4/6. Đối chứng đổi slide đạt 5/6 cho cả hai. Câu hỏi và đáp án đều AI-assisted."
          : "Qwen QA proxy scores were identical across versions: Jaccard 4/6 with transcript and 5/6 with descriptions; Graph 3/6 and 4/6. Slide-change control scored 5/6 on each. Questions and answer keys are AI-assisted."}</p>
        <p>{lang === "vi" ? "CS50 là tập phát triển riêng. WER theo caption nhà xuất bản tăng từ 2,54% lên 4,33% với gợi ý OCR; QA proxy giảm từ 3/6 xuống 2/6 khi thêm mô tả. Tham chiếu hình ảnh chưa được xác minh."
          : "CS50 is a separate development example. Publisher-caption WER rose from 2.54% to 4.33% with OCR hints; QA proxy fell from 3/6 to 2/6 with descriptions. Visual references remain unverified."}</p>
      </section>
      <h2 className="text-2xl font-bold">{t("evidence.methodHeading")}</h2>
      {(["method1", "method2", "method3", "method4"] as const).map((key) => (
        <p key={key}>{t(`evidence.${key}`)}</p>
      ))}
    </article>
  );
}

function percentWidth(value: number) {
  return `${value * 100}%`;
}
