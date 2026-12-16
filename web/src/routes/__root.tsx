import { BrandMark } from "@/components/BrandMark";
import { OfflineUpdates } from "@/components/Offline";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { type ReactNode } from "react";

import appCss from "../styles.css?url";
import { SettingsProvider, useSettings } from "../context/SettingsContext";
import { Preferences, preferencesBootScript } from "../components/Preferences";
import { SettingsDialog } from "../components/SettingsDialog";
import { useI18n, type TranslationKey } from "../i18n";

function NotFoundBody() {
  const { t } = useI18n();
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">{t("app.notFoundCode")}</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">{t("app.notFoundTitle")}</h2>
        <p className="mt-2 text-sm text-muted-foreground">{t("app.notFoundBody")}</p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex min-h-11 items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            {t("app.goHome")}
          </Link>
        </div>
      </div>
    </div>
  );
}

function NotFoundComponent() {
  return (
    <SettingsProvider>
      <NotFoundBody />
    </SettingsProvider>
  );
}

function ErrorBody({ reset }: ErrorComponentProps) {
  const router = useRouter();
  const { t } = useI18n();

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          {t("app.errorTitle")}
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">{t("app.errorBody")}</p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            type="button"
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex min-h-11 items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            {t("app.tryAgain")}
          </button>
          <a
            href="/"
            className="inline-flex min-h-11 items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            {t("app.goHome")}
          </a>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent(props: ErrorComponentProps) {
  console.error(props.error);
  return (
    <SettingsProvider>
      <ErrorBody {...props} />
    </SettingsProvider>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { name: "theme-color", content: "#192642" },
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "LectureSight" },
      {
        name: "description",
        content: "Accessible lecture player with audio descriptions and enhanced captions.",
      },
      { property: "og:title", content: "LectureSight" },
      {
        property: "og:description",
        content: "Accessible lecture player with audio descriptions and enhanced captions.",
      },
      { property: "og:type", content: "website" },
      { name: "application-name", content: "LectureSight" },
      { name: "apple-mobile-web-app-title", content: "LectureSight" },
      {
        property: "og:image",
        content: "https://lecturesight.ngocky-2601.workers.dev/lecturesight-preview.png",
      },
      {
        property: "og:image:alt",
        content: "LectureSight ear and sound waves — audio descriptions and enhanced captions",
      },
      {
        name: "twitter:image",
        content: "https://lecturesight.ngocky-2601.workers.dev/lecturesight-preview.png",
      },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [
      {
        rel: "stylesheet",
        href: appCss,
      },
      { rel: "manifest", href: "/manifest.webmanifest" },
      { rel: "icon", href: "/favicon.svg", type: "image/svg+xml" },
      { rel: "alternate icon", href: "/favicon.ico", type: "image/x-icon" },
      { rel: "icon", href: "/favicon-32x32.png", type: "image/png", sizes: "32x32" },
      { rel: "icon", href: "/favicon-16x16.png", type: "image/png", sizes: "16x16" },
      { rel: "apple-touch-icon", href: "/apple-touch-icon.png", sizes: "180x180" },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Atkinson+Hyperlegible:ital,wght@0,400;0,700;1,400&family=Lexend:wght@400;600&display=swap",
      },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: preferencesBootScript }} />
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

const navItems: ReadonlyArray<{ to: "/" | "/evidence" | "/about"; labelKey: TranslationKey }> = [
  { to: "/", labelKey: "nav.library" },
  { to: "/evidence", labelKey: "nav.evidence" },
  { to: "/about", labelKey: "nav.about" },
];

function AppShell() {
  const { t } = useI18n();
  const { settingsOpen, setSettingsOpen, settingsOpenerRef } = useSettings();
  return (
    <>
      <a
        href="#main"
        className="sr-only z-50 rounded-md bg-primary px-4 py-3 text-primary-foreground focus:not-sr-only focus:absolute focus:left-4 focus:top-4"
      >
        {t("app.skipToMain")}
      </a>
      <div className="flex min-h-screen flex-col">
        <header className="border-b-2 border-border">
          <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-4 px-5 py-4">
            <Link
              to="/"
              className="inline-flex items-center gap-2 text-2xl font-bold text-foreground"
            >
              <BrandMark />
              {t("app.name")}
            </Link>
            <nav aria-label={t("nav.mainAria")}>
              <ul className="flex flex-wrap gap-1">
                {navItems.map((item) => (
                  <li key={item.to}>
                    <Link
                      to={item.to}
                      activeOptions={{ exact: true }}
                      className="inline-flex min-h-11 items-center rounded-md px-3 text-foreground underline-offset-4 hover:underline aria-[current=page]:font-bold aria-[current=page]:underline"
                    >
                      {t(item.labelKey)}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
            <Preferences />
          </div>
        </header>
        <main id="main" tabIndex={-1} className="mx-auto w-full max-w-5xl flex-1 px-5 py-10">
          <OfflineUpdates />
          <Outlet />
        </main>
        <footer className="border-t-2 border-border">
          <div className="mx-auto max-w-5xl px-5 py-6 text-muted-foreground">
            {t("app.footerDisclaimer")}
          </div>
        </footer>
      </div>
      <SettingsDialog
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        openerRef={settingsOpenerRef}
      />
    </>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();

  return (
    <QueryClientProvider client={queryClient}>
      <SettingsProvider>
        <AppShell />
      </SettingsProvider>
    </QueryClientProvider>
  );
}
