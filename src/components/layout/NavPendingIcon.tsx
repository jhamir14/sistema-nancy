"use client";

import { useLinkStatus } from "next/link";
import type { LucideIcon } from "lucide-react";

// Debe renderizarse dentro de un <Link>. Da respuesta visual inmediata al toque
// mientras la navegación está en curso (útil en redes móviles lentas).
export function NavPendingIcon({ icon: Icon, className }: { icon: LucideIcon; className?: string }) {
  const { pending } = useLinkStatus();
  if (pending) {
    return (
      <span
        aria-hidden
        className="w-4 h-4 shrink-0 rounded-full border-2 border-current border-t-transparent animate-spin"
      />
    );
  }
  return <Icon className={className} />;
}
