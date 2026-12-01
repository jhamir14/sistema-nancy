// Esqueleto que se muestra al instante al cambiar de pestaña mientras el
// servidor prepara los datos. También permite a Next.js precargar parcialmente
// las rutas dinámicas (sin este archivo, cada toque espera la respuesta completa).
export default function Loading() {
  return (
    <div className="animate-pulse space-y-4" aria-busy="true" aria-label="Cargando">
      <div className="h-7 w-48 rounded-lg bg-slate-200" />
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="h-20 rounded-xl bg-slate-200" />
        ))}
      </div>
      <div className="h-10 rounded-xl bg-slate-200" />
      <div className="space-y-2">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="h-14 rounded-xl bg-slate-200/80" />
        ))}
      </div>
    </div>
  );
}
