import { useEffect, useState } from "react";
import { useRouterState } from "@tanstack/react-router";
import { useI18n } from "@/i18n";
import { packCache, saveCore, type SaveStatus } from "@/lib/offline";
import type { PackManifest } from "@/types/pack";

let registration: Promise<ServiceWorkerRegistration> | undefined;
function ready() {
  return (registration ??= navigator.serviceWorker
    .register("/sw.js")
    .then(async (reg) => {
      const worker = reg.installing;
      if (worker && !reg.active)
        await new Promise<void>((resolve, reject) => {
          const changed = () => {
            if (worker.state === "redundant" || worker.state === "activated") {
              worker.removeEventListener("statechange", changed);
              if (worker.state === "redundant") reject(Error("install"));
              else resolve();
            }
          };
          worker.addEventListener("statechange", changed);
          changed();
        });
      return navigator.serviceWorker.ready;
    })
    .catch((error) => {
      registration = undefined;
      throw error;
    }));
}
const supported = () => import.meta.env.PROD && "serviceWorker" in navigator && "caches" in window;
const btn = "min-h-11 rounded border-2 border-border px-3 font-bold";

export function OfflineUpdates() {
  const { t } = useI18n();
  const path = useRouterState({ select: (s) => s.location.pathname });
  const [waiting, setWaiting] = useState<ServiceWorker | null>(null);
  useEffect(() => {
    if (!supported()) return;
    let active = true,
      reg: ServiceWorkerRegistration | undefined,
      worker: ServiceWorker | null = null;
    const check = () => {
      if (active && reg?.waiting) setWaiting(reg.waiting);
    };
    const found = () => {
      worker = reg?.installing ?? null;
      worker?.addEventListener("statechange", check);
      check();
    };
    void ready()
      .then((r) => {
        if (!active) return;
        reg = r;
        r.active?.postMessage({ page: path });
        r.addEventListener("updatefound", found);
        found();
      })
      .catch(() => {});
    return () => {
      active = false;
      reg?.removeEventListener("updatefound", found);
      worker?.removeEventListener("statechange", check);
    };
  }, [path]);
  if (!waiting) return null;
  return (
    <div>
      <p role="status">{t("pwa.updateAvailable")}</p>
      <button
        className={btn}
        onClick={() => {
          navigator.serviceWorker.addEventListener("controllerchange", () => location.reload(), {
            once: true,
          });
          waiting.postMessage("activate");
        }}
      >
        {t("pwa.reloadNow")}
      </button>
      <button className={btn} onClick={() => setWaiting(null)}>
        {t("pwa.dismissUpdate")}
      </button>
    </div>
  );
}

export function OfflinePack({ id, manifest }: { id: string; manifest: PackManifest }) {
  const { t } = useI18n();
  const [revision, setRevision] = useState(0);
  const [status, setStatus] = useState<SaveStatus>({ key: "notSaved", done: 0, total: 0 });
  const [busy, setBusy] = useState(false);
  const removedKey = packCache(id) + "-removed";
  useEffect(() => {
    let active = true;
    async function save() {
      if (!supported() || !navigator.locks) {
        setStatus({ key: "unavailable", done: 0, total: 0 });
        return;
      }
      setBusy(true);
      try {
        const reg = await ready();
        const pageSaved = await new Promise<boolean>((resolve) => {
          const channel = new MessageChannel();
          const finish = (ok: boolean) => {
            clearTimeout(timer);
            channel.port1.close();
            resolve(ok);
          };
          const timer = setTimeout(() => finish(false), 15000);
          channel.port1.onmessage = (e) => finish(e.data === true);
          reg.active?.postMessage({ page: location.pathname }, [channel.port2]);
        });
        if (!pageSaved) throw Error("offline navigation unavailable");
        await navigator.locks.request(packCache(id), async () => {
          if (!active) return;
          if (localStorage.getItem(removedKey)) {
            setStatus({ key: "notSaved", done: 0, total: 0 });
            return;
          }
          await saveCore(id, manifest, (s) => {
            if (active) setStatus(s);
          });
        });
      } catch {
        if (active) setStatus({ key: "unavailable", done: 0, total: 0 });
      } finally {
        if (active) setBusy(false);
      }
    }
    void save();
    return () => {
      active = false;
    };
  }, [id, manifest, revision, removedKey]);
  if (!import.meta.env.PROD) return null;
  async function change(remove: boolean) {
    setBusy(true);
    try {
      await navigator.locks.request(packCache(id), async () => {
        if (remove) {
          await caches.delete(packCache(id));
          localStorage.setItem(removedKey, "1");
        } else localStorage.removeItem(removedKey);
      });
      setRevision((n) => n + 1);
    } catch {
      setStatus({ key: "failedNetwork", done: 0, total: 0 });
      setBusy(false);
    }
  }
  return (
    <section className="mt-6 space-y-2">
      <h2 className="text-xl font-bold">{t("pwa.offlineHeading")}</h2>
      <p role="status">
        {t(`pwa.status.${status.key}`, { done: status.done, total: status.total })}
      </p>
      <p>{t("pwa.videoOfflineNote")}</p>
      {status.key !== "unavailable" && (
        <div className="flex flex-wrap gap-2">
          <button className={btn} disabled={busy} onClick={() => void change(false)}>
            {t("pwa.saveCoreBtn")}
          </button>
          <button className={btn} disabled={busy} onClick={() => void change(true)}>
            {t("pwa.removeOfflineBtn")}
          </button>
        </div>
      )}
    </section>
  );
}
