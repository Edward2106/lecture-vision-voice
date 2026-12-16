import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { ErrorNotice, MockBanner, StatusNotice } from "@/components/Notices";
import { usePack } from "@/components/usePacks";
import { OfflinePack } from "@/components/Offline";
import { Player } from "@/components/Player";
import { useI18n } from "@/i18n";
import { isLocalPack, readLocalPack, localAssetResolver } from "@/lib/local-packs";
import type { PackManifest } from "@/types/pack";

export const Route = createFileRoute("/watch/$id")({
  head: () => ({
    meta: [
      { title: "LectureSight" },
      {
        name: "description",
        content: "Accessible lecture player with audio descriptions and enhanced captions.",
      },
      { property: "og:title", content: "LectureSight" },
      {
        property: "og:description",
        content: "Accessible lecture player with audio descriptions and enhanced captions.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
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
  return <WatchBody key={id} id={id} manifest={manifest} skipped={skipped} />;
}

function WatchBody({
  id,
  manifest,
  skipped,
}: {
  id: string;
  manifest: PackManifest;
  skipped: number;
}) {
  const { t } = useI18n();
  const local = isLocalPack(id);
  const [resolver, setResolver] = useState<ReturnType<typeof localAssetResolver> | null>(null);
  const [storageError, setStorageError] = useState(false);
  useEffect(() => {
    let live = true;
    let current: ReturnType<typeof localAssetResolver> | undefined;
    if (local)
      void readLocalPack(id)
        .then((pack) => {
          if (!live) return;
          if (!pack) {
            setStorageError(true);
            return;
          }
          current = localAssetResolver(pack.assets);
          setResolver(current);
        })
        .catch(() => {
          if (live) setStorageError(true);
        });
    return () => {
      live = false;
      current?.dispose();
    };
  }, [id, local]);
  if (local && !resolver)
    return (
      <p role={storageError ? "alert" : "status"}>
        {t(storageError ? "import.storageError" : "import.loading")}
      </p>
    );
  return (
    <>
      <h1 className="text-4xl font-bold">{manifest.lecture.title}</h1>
      {manifest.lecture.mock && (
        <div className="mt-4">
          <MockBanner />
        </div>
      )}
      {skipped > 0 && <p className="mt-4">{t("watch.skippedEntries", { count: skipped })}</p>}
      {id === "demo-mock" && (
        <aside className="mt-4 rounded border-2 border-border p-4">
          <h2 className="text-xl font-bold">{t("import.fixtureTitle")}</h2>
          <p>{t("import.fixtureBody")}</p>
          <div className="mt-3 flex flex-wrap gap-4">
            <Link className="underline" to="/">
              {t("nav.library")}
            </Link>
            <Link className="underline" to="/watch/$id" params={{ id: "manual-flowchart-demo" }}>
              {t("import.playableDemo")}
            </Link>
          </div>
        </aside>
      )}
      <Player
        key={id}
        id={id}
        manifest={manifest}
        {...(resolver ? { resolveAsset: resolver.resolve } : {})}
      />
      {local ? (
        <p className="mt-6">{t("import.privacy")}</p>
      ) : (
        <OfflinePack key={id + "-offline"} id={id} manifest={manifest} />
      )}
    </>
  );
}
