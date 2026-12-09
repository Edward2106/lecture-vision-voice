import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/about")({
  head: () => ({
    meta: [
      { title: "About — LectureSight" },
      { name: "description", content: "How LectureSight works, its limitations, AI use and credits." },
      { property: "og:title", content: "About — LectureSight" },
      { property: "og:description", content: "How LectureSight works, its limitations, AI use and credits." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: About,
});

const h2 = "mt-10 text-2xl font-bold";

function About() {
  return (
    <div className="max-w-prose space-y-4 text-lg">
      <h1 className="text-4xl font-bold">About LectureSight</h1>

      <h2 className={h2}>How it works</h2>
      <p>
        Lecturers often point at things on screen, saying “as you can see here”, without reading them aloud. A separate
        process, run ahead of time, prepares short descriptions of those slides, equations and charts. LectureSight
        plays the lecture video and those prepared descriptions, either in natural gaps or by briefly pausing.
      </p>
      <p>This app does not create descriptions and makes no AI requests while you use it.</p>

      <h2 className={h2}>Limitations</h2>
      <ul className="list-disc space-y-2 pl-6">
        <li>Descriptions made with AI can be wrong, incomplete or misleading. Some are marked as uncertain.</li>
        <li>LectureSight does not replace professional audio describers or your institution’s disability services.</li>
        <li>It aims to follow WCAG 2.2 AA, but it has not been certified as compliant.</li>
        <li>Some lectures may be missing video, captions or description audio; the app says so when that happens.</li>
      </ul>

      <h2 className={h2}>AI use disclosure</h2>
      <p>
        Descriptions may be produced offline using text recognition on slides and AI image description, and are
        sometimes edited by people. Each description records which of these produced it. The demo lecture contains
        mock data, not real output, and any scores in it are illustrative only.
      </p>

      <h2 className={h2}>Credits</h2>
      <ul className="list-disc space-y-2 pl-6">
        <li>Atkinson Hyperlegible typeface by the Braille Institute.</li>
        <li>Lexend typeface by Bonnie Shaver-Troup and Thomas Jockin.</li>
        <li>Interface parts built on Radix UI and shadcn/ui.</li>
        <li>Lecture content credits are listed with each lecture’s license.</li>
      </ul>
    </div>
  );
}
