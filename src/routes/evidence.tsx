import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/evidence")({
  head: () => ({
    meta: [
      { title: "Evaluation evidence — LectureSight" },
      { name: "description", content: "Evaluation results for LectureSight descriptions." },
      { property: "og:title", content: "Evaluation evidence — LectureSight" },
      { property: "og:description", content: "Evaluation results for LectureSight descriptions." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Evidence,
});

function Evidence() {
  return (
    <>
      <h1 className="text-4xl font-bold">Evaluation evidence</h1>
      <p className="mt-4 max-w-prose text-lg">
        No evaluation results have been published yet. This page will show real, measured results once an evaluation
        has been carried out. Scores inside mock lecture packs are illustrative fixtures, not results.
      </p>
    </>
  );
}
