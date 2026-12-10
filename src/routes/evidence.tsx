import { createFileRoute } from "@tanstack/react-router";
import { Evidence } from "@/components/Evidence";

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
