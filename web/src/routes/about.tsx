import { createFileRoute } from "@tanstack/react-router";
import { useEffect } from "react";
import { useI18n } from "@/i18n";

export const Route = createFileRoute("/about")({
  head: () => ({
    meta: [
      { title: "LectureSight" },
      { name: "description", content: "Accessible lecture player with audio descriptions and enhanced captions." },
      { property: "og:title", content: "LectureSight" },
      { property: "og:description", content: "Accessible lecture player with audio descriptions and enhanced captions." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: About,
});

const h2 = "mt-10 text-2xl font-bold";

function About() {
  const { t } = useI18n();

  useEffect(() => {
    document.title = t("about.metaTitle");
  }, [t]);

  return (
    <div className="max-w-prose space-y-4 wrap-anywhere text-lg">
      <h1 className="text-4xl font-bold">{t("about.heading")}</h1>

      <h2 className={h2}>{t("about.howHeading")}</h2>
      <p>{t("about.howBody1")}</p>
      <p>{t("about.howBody2")}</p>

      <h2 className={h2}>{t("about.limitationsHeading")}</h2>
      <ul className="list-disc space-y-2 pl-6">
        <li>{t("about.limitation1")}</li>
        <li>{t("about.limitation2")}</li>
        <li>{t("about.limitation3")}</li>
        <li>{t("about.limitation4")}</li>
      </ul>

      <h2 className={h2}>{t("about.aiHeading")}</h2>
      <p>{t("about.aiBody")}</p>

      <h2 className={h2}>{t("about.creditsHeading")}</h2>
      <ul className="list-disc space-y-2 pl-6">
        <li>{t("about.credit1")}</li>
        <li>{t("about.credit2")}</li>
        <li>{t("about.credit3")}</li>
        <li>{t("about.credit4")}</li>
      </ul>
    </div>
  );
}
