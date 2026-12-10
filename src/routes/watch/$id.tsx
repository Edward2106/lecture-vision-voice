import { createFileRoute } from "@tanstack/react-router";
import { ErrorNotice, MockBanner, StatusNotice } from "@/components/Notices";
import { usePack } from "@/components/usePacks";
import { Player } from "@/components/Player";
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
  if (pack.isPending) return <><h1 className="text-4xl font-bold">Lecture</h1><StatusNotice>Loading lecture…</StatusNotice></>;
  if (!pack.data?.ok) {
    return (
      <>
        <h1 className="text-4xl font-bold">Lecture not available</h1>
        <div className="mt-6">
          <ErrorNotice title="This lecture pack could not be read">
            <p>{pack.data?.error ?? "Unknown error."}</p>
          </ErrorNotice>
        </div>
      </>
    );
  }
  const { manifest, skipped } = pack.data.data;
  return <WatchBody id={id} manifest={manifest} skipped={skipped} />;
}

function WatchBody({ id, manifest, skipped }: { id: string; manifest: PackManifest; skipped: number }) {
  return (
    <>
      <h1 className="text-4xl font-bold">{manifest.lecture.title}</h1>
      {manifest.lecture.mock && <div className="mt-4"><MockBanner /></div>}
      {skipped > 0 && <p className="mt-4">{skipped} malformed entries in the pack were skipped.</p>}
      <Player key={id} id={id} manifest={manifest} />
    </>
  );
}
