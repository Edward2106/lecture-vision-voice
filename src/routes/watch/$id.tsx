import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { ErrorNotice, MockBanner, StatusNotice } from "@/components/Notices";
import { usePack } from "@/components/usePacks";
import { assetExists, formatTime, packUrl } from "@/lib/packs";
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

type Check = "checking" | "present" | "missing";

function WatchBody({ id, manifest, skipped }: { id: string; manifest: PackManifest; skipped: number }) {
  const { lecture, files, descriptions, slides } = manifest;
  const [video, setVideo] = useState<Check>("checking");
  const [captions, setCaptions] = useState<Check>("checking");
  const [missingAudio, setMissingAudio] = useState<string[] | null>(null);

  useEffect(() => {
    let live = true;
    void assetExists(packUrl(id, files.video)).then((ok) => live && setVideo(ok ? "present" : "missing"));
    void assetExists(packUrl(id, files.captions)).then((ok) => live && setCaptions(ok ? "present" : "missing"));
    void Promise.all(
      descriptions.filter((d) => d.audio !== null).map(async (d) => ((await assetExists(packUrl(id, d.audio ?? ""))) ? null : d.id)),
    ).then((r) => live && setMissingAudio(r.filter((x): x is string => x !== null)));
    return () => {
      live = false;
    };
  }, [id, files.video, files.captions, descriptions]);

  const noAudio = descriptions.filter((d) => d.audio === null);

  return (
    <>
      <h1 className="text-4xl font-bold">{lecture.title}</h1>
      {lecture.mock && <div className="mt-4"><MockBanner /></div>}
      <p className="mt-4 max-w-prose text-lg">The player is not built yet. This page shows what the lecture pack contains.</p>

      <section aria-labelledby="media-heading" className="mt-8 space-y-3">
        <h2 id="media-heading" className="text-2xl font-bold">Media files</h2>
        {video === "checking" ? <StatusNotice>Checking video file…</StatusNotice> : video === "missing" ? (
          <ErrorNotice title="Video file missing">
            <p>No video was found at {packUrl(id, files.video)}. Add the file to play this lecture.</p>
          </ErrorNotice>
        ) : <p>Video file found.</p>}
        {captions === "checking" ? <StatusNotice>Checking captions file…</StatusNotice> : captions === "missing" ? (
          <ErrorNotice title="Captions file missing">
            <p>No captions were found at {packUrl(id, files.captions)}.</p>
          </ErrorNotice>
        ) : <p>Captions file found.</p>}
        {missingAudio === null ? <StatusNotice>Checking description audio…</StatusNotice> : missingAudio.length > 0 && (
          <ErrorNotice title="Description audio missing">
            <p>Audio files listed in the pack were not found for: {missingAudio.join(", ")}.</p>
          </ErrorNotice>
        )}
        {noAudio.length > 0 && <p>No audio is provided for: {noAudio.map((d) => d.id).join(", ")}. Their text is still available.</p>}
        {skipped > 0 && <p>{skipped} malformed entries in the pack were skipped.</p>}
      </section>

      <section aria-labelledby="pack-heading" className="mt-8">
        <h2 id="pack-heading" className="text-2xl font-bold">Lecture details</h2>
        <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
          <dt className="font-bold">Length</dt><dd>{formatTime(lecture.duration_s)}</dd>
          <dt className="font-bold">Language</dt><dd>{lecture.lang}</dd>
          <dt className="font-bold">License</dt><dd>{lecture.license}</dd>
          <dt className="font-bold">Descriptions</dt><dd>{descriptions.length}</dd>
          <dt className="font-bold">Slides</dt><dd>{slides.length}</dd>
        </dl>
      </section>

      <section aria-labelledby="desc-heading" className="mt-8">
        <h2 id="desc-heading" className="text-2xl font-bold">Descriptions</h2>
        <ol className="mt-3 space-y-3">
          {descriptions.map((d) => (
            <li key={d.id} className="rounded-md border-2 border-border p-4">
              <p><span className="font-bold">At {formatTime(d.t)}:</span> {d.text}</p>
              {d.confidence_label === "uncertain" && <p className="mt-1 italic">Marked uncertain by the pipeline.</p>}
            </li>
          ))}
        </ol>
      </section>
    </>
  );
}
