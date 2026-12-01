import crypto from "crypto";
import { prisma } from "@/lib/prisma";

// Utilidades de contraseñas. Viven fuera de los archivos "use server" para que
// no se expongan como Server Actions invocables desde el navegador.

export function hashPassword(password: string, existingSalt?: string) {
  const salt = existingSalt || crypto.randomBytes(16).toString("hex");
  const hash = crypto.pbkdf2Sync(password, salt, 10000, 64, "sha512").toString("hex");
  return { hash, salt };
}

// Comparación en tiempo constante (resistente a ataques de temporización)
export function verifyPassword(password: string, hash: string, salt: string) {
  try {
    const check = crypto.pbkdf2Sync(password, salt, 10000, 64, "sha512").toString("hex");
    return crypto.timingSafeEqual(Buffer.from(check, "hex"), Buffer.from(hash, "hex"));
  } catch {
    return false;
  }
}

// Crea el primer administrador solo si la base no tiene usuarios Y se definió
// ADMIN_INITIAL_PASSWORD. No existe ninguna contraseña por defecto en el código.
export async function ensureInitialAdmin() {
  const password = process.env.ADMIN_INITIAL_PASSWORD;
  if (!password) return;
  if (password.length < 8) {
    console.error("ADMIN_INITIAL_PASSWORD debe tener al menos 8 caracteres; no se creó el administrador.");
    return;
  }

  try {
    const count = await prisma.user.count();
    if (count > 0) return;

    const username = (process.env.ADMIN_INITIAL_USERNAME || "nancy").trim().toLowerCase();
    const { hash, salt } = hashPassword(password);
    await prisma.user.create({
      data: {
        username,
        name: "Nancy (Administradora)",
        passwordHash: hash,
        salt,
        role: "ADMIN",
        isActive: true,
      },
    });
    console.log(`Administrador inicial creado: ${username}`);
  } catch (error) {
    console.error("Error al inicializar el administrador:", error);
  }
}
