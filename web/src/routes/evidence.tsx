import { createFileRoute } from "@tanstack/react-router";
import { Evidence } from "@/components/Evidence";

export const Route = createFileRoute("/evidence")({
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
  component: Evidence,
});
