import { prisma } from "@/lib/prisma";

/**
 * Revisa los préstamos activos con >= 30 días de antigüedad y genera automáticamente
 * un nuevo cobro de interés mensual por cada ciclo de 30 días transcurrido.
 *
 * Se ejecuta una vez al día desde la tarea programada
 * (src/app/api/cron/intereses-mensuales/route.ts), no al cargar páginas.
 * Es idempotente: `interestCyclesApplied` evita cobrar dos veces el mismo ciclo.
 *
 * Devuelve cuántos préstamos recibieron nuevos intereses.
 */
export async function syncMonthlyLoanInterests(): Promise<number> {
  let updatedLoans = 0;
  try {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    // Solo buscar préstamos activos cuya fecha de desembolso tenga al menos 30 días
    const thirtyDaysAgo = new Date(today);
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
    thirtyDaysAgo.setHours(23, 59, 59, 999);

    const candidateLoans = await prisma.loan.findMany({
      where: {
        status: "ACTIVE",
        interestRate: { gt: 0 },
        disbursementDate: { lte: thirtyDaysAgo },
      },
      select: {
        id: true,
        principalAmount: true,
        interestRate: true,
        disbursementDate: true,
        interestCyclesApplied: true,
      },
    });

    if (candidateLoans.length === 0) return 0;

    for (const loan of candidateLoans) {
      const startDay = new Date(loan.disbursementDate);
      startDay.setHours(0, 0, 0, 0);

      const elapsedDays = Math.floor((today.getTime() - startDay.getTime()) / (1000 * 60 * 60 * 24));
      if (elapsedDays < 30) continue;

      const elapsedCycles = Math.floor(elapsedDays / 30) + 1;
      if (elapsedCycles <= loan.interestCyclesApplied) continue;

      const applied = await prisma.$transaction(async (tx): Promise<boolean> => {
        const freshLoan = await tx.loan.findUnique({
          where: { id: loan.id },
          select: {
            id: true,
            status: true,
            principalAmount: true,
            interestRate: true,
            disbursementDate: true,
            interestCyclesApplied: true,
            installments: {
              select: {
                installmentNumber: true,
                expectedAmount: true,
                penaltyAmount: true,
                paidAmount: true,
              },
            },
          },
        });

        if (!freshLoan || freshLoan.status !== "ACTIVE") return false;
        if (elapsedCycles <= freshLoan.interestCyclesApplied) return false;

        const remainingDebt = freshLoan.installments.reduce(
          (acc, inst) => acc + Math.max(0, inst.expectedAmount + inst.penaltyAmount - inst.paidAmount),
          0
        );
        if (remainingDebt <= 0.01) return false;

        const cyclesToAdd = elapsedCycles - freshLoan.interestCyclesApplied;
        const monthlyInterest = Number(
          ((freshLoan.principalAmount * freshLoan.interestRate) / 100).toFixed(2)
        );

        if (monthlyInterest <= 0) {
          await tx.loan.update({
            where: { id: freshLoan.id },
            data: { interestCyclesApplied: elapsedCycles },
          });
          return false;
        }

        let maxInstallmentNumber = freshLoan.installments.reduce(
          (max, inst) => Math.max(max, inst.installmentNumber),
          0
        );

        for (let cycle = freshLoan.interestCyclesApplied + 1; cycle <= elapsedCycles; cycle++) {
          const cycleDueDate = new Date(freshLoan.disbursementDate);
          cycleDueDate.setDate(cycleDueDate.getDate() + (cycle - 1) * 30);

          maxInstallmentNumber += 1;
          await tx.installment.create({
            data: {
              loanId: freshLoan.id,
              installmentNumber: maxInstallmentNumber,
              dueDate: cycleDueDate,
              expectedAmount: monthlyInterest,
              paidAmount: 0,
              penaltyAmount: 0,
              status: "PENDING",
            },
          });
        }

        const addedInterestTotal = Number((monthlyInterest * cyclesToAdd).toFixed(2));
        await tx.loan.update({
          where: { id: freshLoan.id },
          data: {
            totalInterest: { increment: addedInterestTotal },
            totalAmount: { increment: addedInterestTotal },
            installmentsCount: { increment: cyclesToAdd },
            interestCyclesApplied: elapsedCycles,
          },
        });
        return true;
      });
      if (applied) updatedLoans++;
    }
    return updatedLoans;
  } catch (error) {
    console.error("Error al sincronizar intereses mensuales:", error);
    // Se relanza para que la ejecución de la tarea programada quede marcada como fallida.
    throw error;
  }
}
