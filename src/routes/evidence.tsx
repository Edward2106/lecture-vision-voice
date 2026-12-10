import { createFileRoute } from "@tanstack/react-router";
import { useEffect } from "react";
import { useI18n } from "@/i18n";

export const Route = createFileRoute("/evidence")({
  head: () => ({
    meta: [
      { title: "Evaluation evidence — LectureSight" },
      { name: "description", content: "Offline evaluation results and methodology for LectureSight descriptions." },
      { property: "og:title", content: "Evaluation evidence — LectureSight" },
      { property: "og:description", content: "Offline evaluation results and methodology for LectureSight descriptions." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Evidence,
});

function Evidence() {
  const { t } = useI18n();

  useEffect(() => {
    document.title = t("evidence.metaTitle");
  }, [t]);

  return (
    <>
      <h1 className="text-4xl font-bold">{t("evidence.heading")}</h1>
      <p className="mt-4 max-w-prose text-lg">{t("evidence.missingTitle")}</p>
      <p className="mt-2 max-w-prose">{t("evidence.missingBody")}</p>
    </>
  );
}
