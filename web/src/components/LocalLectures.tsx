import { useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./ui/dialog";
import { useI18n, type TranslationKey } from "@/i18n";
import { IMPORT_LIMITS, type ImportedData } from "@/lib/import-zip";
import {
  deleteLocalPack,
  listLocalPacks,
  saveLocalPack,
  type LocalSummary,
} from "@/lib/local-packs";
import { formatTime } from "@/lib/packs";

const btn =
  "inline-flex min-h-11 items-center rounded-md border-2 border-border px-4 py-2 font-bold disabled:opacity-60";
export function LectureDetails({
  manifest,
  local = false,
}: {
  manifest: ImportedData["manifest"];
  local?: boolean;
}) {
  const { t } = useI18n();
  const { lecture, descriptions } = manifest;
  return (
    <dl className="mt-4 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 break-words">
      {[
        [t("library.length"), formatTime(lecture.duration_s)],
        [t("library.language"), lecture.lang],
        [t("library.descriptions"), descriptions.length],
        [t("library.license"), lecture.license],
        [t("import.availability"), t(local ? "import.local" : "import.builtin")],
      ].map(([label, value]) => (
        <div className="contents" key={label}>
          <dt className="font-bold">{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}
export function LocalLectures() {
  const [browserReady, setBrowserReady] = useState(false);
  const { t } = useI18n();
  const query = useQuery({
    queryKey: ["local-packs"],
    queryFn: listLocalPacks,
    retry: false,
    networkMode: "always",
  });
  const cache = useQueryClient();
  const [busy, setBusy] = useState(false),
    [progress, setProgress] = useState(0),
    [message, setMessage] = useState<TranslationKey | null>(null),
    [error, setError] = useState<TranslationKey | null>(null),
    [remove, setRemove] = useState<LocalSummary | null>(null);
  const input = useRef<HTMLInputElement>(null),
    worker = useRef<Worker | null>(null),
    alive = useRef(true),
    opener = useRef<HTMLElement | null>(null);
  const restoreImportFocus = useRef(false);
  useEffect(() => {
    if (!busy && restoreImportFocus.current) {
      restoreImportFocus.current = false;
      input.current?.focus();
    }
  }, [busy, error, message]);
  useEffect(() => {
    alive.current = true;
    setBrowserReady(true);
    return () => {
      alive.current = false;
      worker.current?.terminate();
    };
  }, []);
  const importFile = async (file: File) => {
    setBusy(true);
    setProgress(0);
    setError(null);
    setMessage(null);
    try {
      if (!file.name.toLowerCase().endsWith(".zip")) throw new Error("invalid");
      if (file.size > IMPORT_LIMITS.archive) throw new Error("large");
      const data = await new Promise<ImportedData>(async (resolve, reject) => {
        try {
          const w = new Worker(new URL("../lib/import-worker.ts", import.meta.url), {
            type: "module",
          });
          worker.current = w;
          w.onerror = () => {
            w.terminate();
            reject(new Error("invalid"));
          };
          w.onmessage = (e) => {
            if (e.data.error) {
              w.terminate();
              reject(new Error(e.data.error));
            } else if (e.data.data) {
              w.terminate();
              resolve(e.data.data);
            } else if (alive.current) setProgress(e.data.progress);
          };
          const buffer = await file.arrayBuffer();
          w.postMessage(buffer, [buffer]);
        } catch (e) {
          reject(e);
        }
      });
      await saveLocalPack(data);
      await cache.invalidateQueries({ queryKey: ["local-packs"] });
      if (alive.current) {
        setProgress(100);
        setMessage("import.success");
      }
    } catch (e) {
      if (alive.current) {
        const code = e instanceof Error ? e.message : "";
        setError(
          e instanceof DOMException && e.name === "ConstraintError"
            ? "import.duplicate"
            : e instanceof DOMException && e.name === "QuotaExceededError"
              ? "import.quota"
              : ((
                  {
                    large: "import.large",
                    unsafe: "import.unsafe",
                    manifest: "import.manifest",
                    missing: "import.missing",
                    captions: "import.captions",
                    unsupported: "import.unsupported",
                    invalid: "import.invalid",
                  } as Record<string, TranslationKey>
                )[code] ?? "import.storageError"),
        );
      }
    } finally {
      if (alive.current) {
        restoreImportFocus.current = true;
        setBusy(false);
        if (input.current) input.current.value = "";
      }
    }
  };
  const confirmRemove = async () => {
    if (!remove) return;
    setError(null);
    try {
      await deleteLocalPack(remove.id);
      cache.removeQueries({ queryKey: ["pack", remove.id] });
      await cache.invalidateQueries({ queryKey: ["local-packs"] });
      setRemove(null);
      setMessage("import.removed");
    } catch {
      setError("import.storageError");
    }
  };
  return (
    <section className="mt-10" aria-labelledby="my-lectures-heading">
      <h2 id="my-lectures-heading" className="text-2xl font-bold">
        {t("import.myLectures")}
      </h2>
      <p className="mt-3 max-w-prose">{t("import.privacy")}</p>
      <button
        type="button"
        disabled={busy || !browserReady}
        className={btn + " mt-4 bg-primary text-primary-foreground"}
        onClick={() => input.current?.click()}
      >
        {t("import.button")}
      </button>
      <label htmlFor="lecture-zip" className="mt-4 block font-bold">
        {t("import.file")}
      </label>
      <input
        ref={input}
        id="lecture-zip"
        type="file"
        accept=".zip,application/zip"
        disabled={busy || !browserReady}
        aria-describedby="import-hint"
        className="mt-2 block min-h-11 w-full max-w-full rounded border-2 border-border p-2 file:mr-3 file:min-h-11 file:rounded file:bg-primary file:px-4 file:font-bold file:text-primary-foreground"
        onChange={(e) => {
          const file = e.currentTarget.files?.[0];
          if (file) void importFile(file);
        }}
      />
      <p id="import-hint" className="mt-2">
        {t("import.limits")}
      </p>
      <div role="status" aria-live="polite">
        {busy ? (
          <>
            <p>{t("import.progress", { progress })}</p>
            <progress max={100} value={progress} aria-label={t("import.button")} />
          </>
        ) : message ? (
          t(message)
        ) : null}
      </div>
      {error && (
        <p role="alert" className="mt-3 font-bold">
          {t(error)}
        </p>
      )}
      {query.isPending ? (
        <p role="status">{t("import.loading")}</p>
      ) : query.isError ? (
        <p role="alert">{t("import.storageError")}</p>
      ) : query.data?.length ? (
        <ul className="mt-4 grid gap-6 sm:grid-cols-2">
          {query.data.map((pack) => (
            <li key={pack.id}>
              <article className="h-full rounded-lg border-2 border-border p-5">
                <h3 className="break-words text-xl font-bold">{pack.manifest.lecture.title}</h3>
                {pack.manifest.lecture.mock && (
                  <p className="mock-banner mt-3" lang="en">
                    {t("app.mockBanner")}
                  </p>
                )}
                <LectureDetails manifest={pack.manifest} local />
                <p className="mt-2">
                  {t("import.stored", { mb: (pack.bytes / 1024 ** 2).toFixed(1) })}
                </p>
                <div className="mt-4 flex flex-wrap gap-3">
                  <Link to="/watch/$id" params={{ id: pack.id }} className={btn}>
                    {t("library.openLecture")}
                  </Link>
                  <button
                    type="button"
                    className={btn}
                    aria-label={t("import.removeAria", { title: pack.manifest.lecture.title })}
                    onClick={(e) => {
                      opener.current = e.currentTarget;
                      setRemove(pack);
                    }}
                  >
                    {t("import.remove")}
                  </button>
                </div>
              </article>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-4">{t("import.empty")}</p>
      )}
      <Dialog
        open={!!remove}
        onOpenChange={(open) => {
          if (!open) setRemove(null);
        }}
      >
        <DialogContent
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            if (opener.current?.isConnected) opener.current.focus();
            else input.current?.focus();
          }}
        >
          <DialogHeader>
            <DialogTitle>{t("import.remove")}</DialogTitle>
            <DialogDescription>
              {t("import.confirm", { title: remove?.manifest.lecture.title ?? "" })}
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-wrap gap-3">
            <button type="button" className={btn} onClick={() => setRemove(null)}>
              {t("import.cancel")}
            </button>
            <button type="button" className={btn} onClick={() => void confirmRemove()}>
              {t("import.remove")}
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </section>
  );
}
export function PackGuide() {
  const { t } = useI18n();
  return (
    <section className="mt-10 max-w-prose" aria-labelledby="pack-guide">
      <h2 id="pack-guide" className="text-2xl font-bold">
        {t("import.guide")}
      </h2>
      <p className="mt-3">{t("import.notRaw")}</p>
      <ol className="mt-3 list-decimal space-y-2 pl-6">
        {(
          [
            "import.step1",
            "import.step2",
            "import.step3",
            "import.step4",
            "import.step5",
            "import.step6",
          ] as const
        ).map((key) => (
          <li key={key}>{t(key)}</li>
        ))}
      </ol>
      <div className="mt-4 flex flex-wrap gap-4">
        <a
          className="underline"
          href="https://colab.research.google.com/github/Edward2106/lecture-vision-voice/blob/main/notebooks/build_pack_colab.ipynb"
        >
          {t("import.notebook")}
        </a>
        <a
          className="underline"
          href="https://github.com/Edward2106/lecture-vision-voice/blob/main/docs/pipeline.md"
        >
          {t("import.pipelineGuide")}
        </a>
      </div>
    </section>
  );
}
