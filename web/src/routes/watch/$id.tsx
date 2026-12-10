import { createFileRoute } from "@tanstack/react-router";
import { useEffect } from "react";
import { ErrorNotice, MockBanner, StatusNotice } from "@/components/Notices";
import { usePack } from "@/components/usePacks";
import { OfflinePack } from "@/components/Offline";
import { Player } from "@/components/Player";
import { useI18n } from "@/i18n";
import type { PackManifest } from "@/types/pack";

export const Route = createFileRoute("/watch/$id")({
  head: () => ({
    meta: [
      { title: "Watch lecture — LectureSight" },
      { name: "description", content: "Lecture player with audio descriptions." },
      { property: "og:title", content: "Watch lecture — LectureSight" },
      { property: "og:description", content: "Lecture player with audio descriptions." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Watch,
});

function Watch() {
  const { id } = Route.useParams();
  const pack = usePack(id);
  const { t } = useI18n();

  useEffect(() => {
    document.title = t("watch.metaTitle");
  }, [t]);

  if (pack.isPending) {
    return (
      <>
        <h1 className="text-4xl font-bold">{t("watch.loadingHeading")}</h1>
        <StatusNotice>{t("watch.loadingNotice")}</StatusNotice>
      </>
    );
  }
  if (!pack.data?.ok) {
    return (
      <>
        <h1 className="text-4xl font-bold">{t("watch.unavailableHeading")}</h1>
        <div className="mt-6">
          <ErrorNotice title={t("watch.packErrorTitle")}>
            <p>{pack.data?.error ?? t("library.unknownError")}</p>
          </ErrorNotice>
        </div>
      </>
    );
  }
  const { manifest, skipped } = pack.data.data;
  return <WatchBody id={id} manifest={manifest} skipped={skipped} />;
}

function WatchBody({ id, manifest, skipped }: { id: string; manifest: PackManifest; skipped: number }) {
  const { t } = useI18n();
  return (
    <>
      <h1 className="text-4xl font-bold">{manifest.lecture.title}</h1>
      {manifest.lecture.mock && (
        <div className="mt-4">
          <MockBanner />
        </div>
      )}
      {skipped > 0 && <p className="mt-4">{t("watch.skippedEntries", { count: skipped })}</p>}
      <Player key={id} id={id} manifest={manifest} />
      <OfflinePack key={id+"-offline"} id={id} manifest={manifest} />
    </>
  );
}
