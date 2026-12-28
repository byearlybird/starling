import type { ReactNode } from "react";

export function CenteredPage({ children }: { children?: ReactNode }) {
  return <main className="grid h-full place-items-center p-6">{children}</main>;
}
