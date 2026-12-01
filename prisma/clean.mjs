import { PrismaClient } from "@prisma/client";
import crypto from "crypto";

const prisma = new PrismaClient();

const adminUsername = (process.env.ADMIN_INITIAL_USERNAME || "nancy").trim().toLowerCase();
const adminPassword = process.env.ADMIN_INITIAL_PASSWORD;

async function cleanDatabase() {
  // Verificar antes de borrar nada: sin contraseña definida no se toca la base.
  if (!adminPassword || adminPassword.length < 8) {
    throw new Error("Define ADMIN_INITIAL_PASSWORD (mínimo 8 caracteres) antes de ejecutar este script.");
  }

  console.log("Limpiando todos los datos de prueba e imaginarios...");

  // 1. Eliminar transacciones, pagos y movimientos
  await prisma.payment.deleteMany();
  await prisma.cashTransaction.deleteMany();
  await prisma.installment.deleteMany();

  // 2. Eliminar créditos y préstamos
  await prisma.shoeCreditItem.deleteMany();
  await prisma.shoeCredit.deleteMany();
  await prisma.loan.deleteMany();

  // 3. Eliminar inventario y variantes de calzado
  await prisma.shoeVariant.deleteMany();
  await prisma.shoe.deleteMany();

  // 4. Eliminar clientes de prueba
  await prisma.customer.deleteMany();

  // 5. Dejar únicamente al usuario Administrador (Nancy)
  await prisma.user.deleteMany();
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.pbkdf2Sync(adminPassword, salt, 10000, 64, "sha512").toString("hex");

  await prisma.user.create({
    data: {
      username: adminUsername,
      name: "Nancy (Administradora)",
      passwordHash: hash,
      salt: salt,
      role: "ADMIN",
      isActive: true,
    },
  });

  console.log("SUCCESS: Base de datos limpia (0 clientes, 0 zapatillas, 0 préstamos).");
  console.log(`ADMIN: Usuario ${adminUsername} listo (contraseña tomada de ADMIN_INITIAL_PASSWORD).`);
}

cleanDatabase()
  .catch((e) => {
    console.error("Error al limpiar:", e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
