"use server";

import { put } from "@vercel/blob";
import { getCurrentSession } from "@/lib/auth";

const MAX_BYTES = 900 * 1024; // El cliente reduce la foto antes de enviarla; esto es un tope de seguridad
const ALLOWED_TYPES = ["image/webp", "image/jpeg", "image/png"];

export async function uploadShoeImage(formData: FormData) {
  const session = await getCurrentSession();
  if (!session) {
    return { success: false as const, error: "Tu sesión expiró. Vuelve a iniciar sesión." };
  }

  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) {
    return { success: false as const, error: "No se recibió ninguna foto" };
  }
  if (!ALLOWED_TYPES.includes(file.type)) {
    return { success: false as const, error: "Formato no permitido. Usa JPG, PNG o WEBP." };
  }
  if (file.size > MAX_BYTES) {
    return { success: false as const, error: "La foto es demasiado pesada" };
  }

  try {
    const ext = file.type === "image/png" ? "png" : file.type === "image/jpeg" ? "jpg" : "webp";
    const blob = await put(`zapatillas/foto.${ext}`, file, {
      access: "public",
      addRandomSuffix: true,
      contentType: file.type,
    });
    return { success: true as const, url: blob.url };
  } catch (error) {
    console.error("Error al subir foto:", error);
    return { success: false as const, error: "No se pudo subir la foto. Inténtalo de nuevo." };
  }
}
