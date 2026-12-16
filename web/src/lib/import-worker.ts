import { decodePackZip, validateCaptions, ImportError } from "./import-zip";
self.onmessage = async (event: MessageEvent<ArrayBuffer>) => {
  try {
    const data = await validateCaptions(
      decodePackZip(event.data, (progress) => self.postMessage({ progress })),
    );
    self.postMessage({ data });
  } catch (e) {
    self.postMessage({ error: e instanceof ImportError ? e.code : "invalid" });
  }
};
