// Original vector geometry. Render reproducibly without downloading stock artwork.
const { chromium } = require("playwright");
const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "../public");
const ear =
  '<path d="M22 41c0-6-9-8-9-18C13 12 21 7 30 9c10 2 12 14 5 21-4 4-5 8-6 13-1 7-9 8-11 2M22 25c-2-8 8-10 10-3 2 5-6 5-7 10"/>';
const waves = '<path stroke="#79e3d4" d="M43 21q8 7 0 14m7-21q15 14 0 28"/>';
const mark = (mask = false) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="${mask ? 0 : 14}" fill="#192642"/><g fill="none" stroke="#ffffff" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"${mask ? ' transform="translate(8 8) scale(.75)"' : ""}>${ear}${waves}</g></svg>`;
(async () => {
  fs.mkdirSync(root + "/icons", { recursive: true });
  fs.writeFileSync(root + "/favicon.svg", mark());
  const browser = await chromium.launch({ headless: true });
  const p = await browser.newPage({ deviceScaleFactor: 1 });
  async function render(svg, w, h, file) {
    await p.setViewportSize({ width: w, height: h });
    await p.setContent(
      "<style>html,body{margin:0;width:100%;height:100%;overflow:hidden}svg{width:100%;height:100%}</style>" +
        svg,
    );
    await p.screenshot({ path: root + "/" + file, omitBackground: true });
  }
  for (const n of [16, 32]) await render(mark(), n, n, `favicon-${n}x${n}.png`);
  const pngs = [16, 32].map((n) => fs.readFileSync(root + `/favicon-${n}x${n}.png`));
  const header = Buffer.alloc(6 + 16 * pngs.length);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(pngs.length, 4);
  let offset = header.length;
  pngs.forEach((png, i) => {
    const at = 6 + 16 * i;
    header[at] = header[at + 1] = [16, 32][i];
    header.writeUInt16LE(1, at + 4);
    header.writeUInt16LE(32, at + 6);
    header.writeUInt32LE(png.length, at + 8);
    header.writeUInt32LE(offset, at + 12);
    offset += png.length;
  });
  fs.writeFileSync(root + "/favicon.ico", Buffer.concat([header, ...pngs]));
  await render(mark(true), 180, 180, "apple-touch-icon.png");
  for (const n of [192, 512]) await render(mark(), n, n, `icons/lecture-${n}.png`);
  await render(mark(true), 512, 512, "icons/lecture-maskable.png");
  const preview = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 630"><rect width="1200" height="630" fill="#192642"/><circle cx="1090" cy="100" r="240" fill="#234a59"/><g transform="translate(70 180) scale(3.7)" fill="none" stroke="#ffffff" stroke-width="4" stroke-linecap="round" stroke-linejoin="round">${ear}${waves}</g><text x="355" y="285" fill="#ffffff" font-family="Arial,sans-serif" font-size="82" font-weight="700">LectureSight</text><text x="355" y="355" fill="#79e3d4" font-family="Arial,sans-serif" font-size="33">Hear the visuals. Follow the lecture.</text><text x="355" y="414" fill="#ffffff" font-family="Arial,sans-serif" font-size="25">Audio descriptions · Enhanced captions · Local packs</text></svg>`;
  await render(preview, 1200, 630, "lecturesight-preview.png");
  await browser.close();
  console.log("Rendered original favicon, Apple, PWA and social assets.");
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
