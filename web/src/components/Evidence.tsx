import { loadEvidence, type EvidenceResult } from "@/lib/evidence";
import { useEffect, useState } from "react";
import { useI18n } from "@/i18n";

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
