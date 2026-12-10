import { createFileRoute, Link } from "@tanstack/react-router";
import { ErrorNotice, StatusNotice } from "@/components/Notices";
import { usePack, usePackIndex } from "@/components/usePacks";
import { formatTime } from "@/lib/packs";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Lecture library — LectureSight" },
      { name: "description", content: "Choose a lecture to play with audio descriptions of on-screen visuals." },
      { property: "og:title", content: "Lecture library — LectureSight" },
      { property: "og:description", content: "Choose a lecture to play with audio descriptions of on-screen visuals." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Library,
});

function Library() {
  const index = usePackIndex();
  return (
    <>
      <h1 className="text-4xl font-bold">Lecture library</h1>
      <p className="mt-3 max-w-prose text-lg">
        Each lecture comes with short audio descriptions of slides, equations and charts the speaker refers to but
        does not read aloud.
      </p>
      <section aria-labelledby="lectures-heading" className="mt-10">
        <h2 id="lectures-heading" className="text-2xl font-bold">
          Lectures
        </h2>
        <div className="mt-4">
          {index.isPending ? (
            <StatusNotice>Loading lectures…</StatusNotice>
          ) : !index.data?.ok ? (
            <ErrorNotice title="The lecture list could not be loaded">
              <p>{index.data?.error ?? "Unknown error."} Check that /packs/index.json exists and is valid.</p>
            </ErrorNotice>
          ) : index.data.data.packs.length === 0 ? (
            <p>No lectures yet. Add a pack folder and list it in /packs/index.json.</p>
          ) : (
            <ul className="grid gap-6 sm:grid-cols-2">
              {index.data.data.packs.map((p) => (
                <li key={p.id}>
                  <LectureCard id={p.id} />
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
    </>
  );
}

function LectureCard({ id }: { id: string }) {
  const pack = usePack(id);
  const card = "h-full rounded-lg border-2 border-border bg-card p-5 text-card-foreground";
  if (pack.isPending) return <div className={card}><StatusNotice>Loading lecture “{id}”…</StatusNotice></div>;
  if (!pack.data?.ok) {
    return (
      <div className={card}>
        <h3 className="text-xl font-bold">{id}</h3>
        <div className="mt-3">
          <ErrorNotice title="This lecture pack could not be read">
            <p>{pack.data?.error ?? "Unknown error."}</p>
          </ErrorNotice>
        </div>
      </div>
    );
  }
  const { lecture, descriptions } = pack.data.data.manifest;
  return (
    <article className={card} aria-labelledby={`title-${id}`}>
      <h3 id={`title-${id}`} className="text-xl font-bold">{lecture.title}</h3>
      {lecture.mock && (
        <p className="mock-banner mt-3 inline-block rounded-md border-2 border-warning-foreground bg-warning px-3 py-1 font-bold text-warning-foreground">
          MOCK DATA: not real pipeline output
        </p>
      )}
      <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
        <dt className="font-bold">Length</dt>
        <dd>{formatTime(lecture.duration_s)}</dd>
        <dt className="font-bold">Language</dt>
        <dd>{lecture.lang}</dd>
        <dt className="font-bold">Descriptions</dt>
        <dd>{descriptions.length}</dd>
        <dt className="font-bold">License</dt>
        <dd>{lecture.license}</dd>
      </dl>
      <Link
        to="/watch/$id"
        params={{ id }}
        className="mt-5 inline-flex min-h-11 items-center rounded-md bg-primary px-5 font-bold text-primary-foreground hover:bg-primary/90"
        aria-label={`Open lecture: ${lecture.title}`}
      >
        Open lecture
      </Link>
    </article>
  );
}
