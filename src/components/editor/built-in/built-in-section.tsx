"use client";

import { useId, type ReactNode } from "react";

// One section of the Built-in tab: a small heading over what it lists, as the Brand kit tab draws its parts.
export function BuiltInSection({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2">
      <h3 id={id} className="text-xs font-semibold text-ed-muted">
        {title}
      </h3>
      {children}
    </section>
  );
}
