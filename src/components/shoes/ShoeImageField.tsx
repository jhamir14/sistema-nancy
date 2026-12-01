"use client";

import { useRef, useState } from "react";
import { Camera, Link2, Loader2, X } from "lucide-react";
import { uploadShoeImage } from "@/actions/upload-actions";

const MAX_SIDE = 1200; // px del lado mayor tras reducir

// Reduce la foto en el propio celular antes de subirla: una foto de cámara
// (3–8 MB) queda en ~100–250 KB, sube rápido y carga rápido en el catálogo.
async function compressImage(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();

  const toBlob = (type: string, quality: number) =>
    new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));

  // Algunos navegadores (Safari) no codifican WEBP y devuelven PNG: en ese caso usar JPEG.
  const webp = await toBlob("image/webp", 0.82);
  if (webp && webp.type === "image/webp") return webp;
  const jpeg = await toBlob("image/jpeg", 0.82);
  if (!jpeg) throw new Error("No se pudo procesar la imagen");
  return jpeg;
}

export function ShoeImageField({
  value,
  onChange,
  label = "Foto del Modelo (Opcional)",
}: {
  value: string;
  onChange: (url: string) => void;
  label?: string;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [mode, setMode] = useState<"upload" | "url">(value && !value.includes("blob.vercel-storage.com") ? "url" : "upload");
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = ""; // permite volver a elegir la misma foto
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setError("El archivo seleccionado no es una imagen");
      return;
    }

    setError(null);
    setUploading(true);
    try {
      const compressed = await compressImage(file);
      const ext = compressed.type === "image/webp" ? "webp" : "jpg";
      const formData = new FormData();
      formData.append("file", new File([compressed], `foto.${ext}`, { type: compressed.type }));
      const res = await uploadShoeImage(formData);
      if (res.success) onChange(res.url);
      else setError(res.error);
    } catch {
      setError("No se pudo leer la foto. Prueba con otra imagen.");
    } finally {
      setUploading(false);
    }
  }

  const tabClass = (active: boolean) =>
    `flex-1 flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-[11px] font-bold transition ${
      active ? "bg-white text-slate-900 shadow-sm" : "text-slate-500"
    }`;

  return (
    <div>
      <label className="block font-semibold text-slate-700 mb-1">{label}</label>

      <div className="flex gap-1 p-1 rounded-xl bg-slate-100 mb-2">
        <button type="button" onClick={() => setMode("upload")} className={tabClass(mode === "upload")}>
          <Camera className="w-3.5 h-3.5" /> Subir foto
        </button>
        <button type="button" onClick={() => setMode("url")} className={tabClass(mode === "url")}>
          <Link2 className="w-3.5 h-3.5" /> Enlace
        </button>
      </div>

      {mode === "upload" ? (
        <>
          {/* accept="image/*" en el celular ofrece cámara o galería */}
          <input ref={fileRef} type="file" accept="image/*" onChange={handleFile} className="hidden" />
          <button
            type="button"
            disabled={uploading}
            onClick={() => fileRef.current?.click()}
            className="w-full flex items-center justify-center gap-2 p-3 rounded-xl border-2 border-dashed border-slate-300 text-slate-600 hover:border-amber-400 hover:bg-amber-50 font-semibold text-xs transition disabled:opacity-60"
          >
            {uploading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" /> Subiendo foto...
              </>
            ) : (
              <>
                <Camera className="w-4 h-4 text-amber-500" />
                {value ? "Cambiar foto" : "Tomar foto o elegir de la galería"}
              </>
            )}
          </button>
        </>
      ) : (
        <input
          type="url"
          placeholder="https://... enlace de la foto"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="w-full p-2.5 rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-amber-500 text-xs font-mono"
        />
      )}

      {error && <p className="mt-1.5 text-[11px] font-semibold text-rose-600">{error}</p>}

      {value && (
        <div className="mt-2.5 relative w-full h-32 rounded-xl overflow-hidden border border-slate-200 bg-slate-100">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={value} alt="Vista previa" className="w-full h-full object-cover" />
          <button
            type="button"
            onClick={() => onChange("")}
            aria-label="Quitar foto"
            className="absolute top-1.5 right-1.5 p-1 rounded-full bg-slate-900/70 text-white hover:bg-slate-900"
          >
            <X className="w-3.5 h-3.5" />
          </button>
          <span className="absolute bottom-1.5 right-2 px-2 py-0.5 rounded bg-slate-900/70 text-[9px] font-bold text-white">
            Vista Previa
          </span>
        </div>
      )}
    </div>
  );
}
