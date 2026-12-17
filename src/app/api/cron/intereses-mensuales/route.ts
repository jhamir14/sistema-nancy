import { revalidatePath } from "next/cache";
import { timingSafeEqual } from "node:crypto";
import { syncMonthlyLoanInterests } from "@/lib/loan-interest";

// Tarea diaria (ver "schedules" en vercel.json): genera el interés mensual de los
// préstamos que cumplieron un nuevo ciclo de 30 días. Antes se calculaba al abrir
// cada página, lo que hacía lentas las cargas.
export const dynamic = "force-dynamic";
export const maxDuration = 300;

function isAuthorized(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const received = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  return received.length === expected.length && timingSafeEqual(received, expected);
}

export async function GET(request: Request) {
  if (!isAuthorized(request)) {
    return new Response("Unauthorized", { status: 401 });
  }

  const updatedLoans = await syncMonthlyLoanInterests();

  if (updatedLoans > 0) {
    revalidatePath("/", "layout");
  }

  return Response.json({ ok: true, updatedLoans });
}
