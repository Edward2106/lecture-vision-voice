import type { ReactNode } from "react";

export function MockBanner() {
  return (
    <p className="mock-banner rounded-md border-2 border-warning-foreground bg-warning px-4 py-3 text-lg font-bold text-warning-foreground">
      MOCK DATA: not real pipeline output
    </p>
  );
}

export function ErrorNotice({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div role="alert" className="notice break-words rounded-md border-2 border-destructive bg-card p-4 text-card-foreground">
      <p className="font-bold text-destructive">{title}</p>
      <div className="mt-1">{children}</div>
    </div>
  );
}

export function StatusNotice({ children }: { children: ReactNode }) {
  return (
    <p role="status" className="text-muted-foreground">
      {children}
    </p>
  );
}
