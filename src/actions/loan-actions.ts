"use server";

import { prisma } from "@/lib/prisma";
import { calculateDueDates, calculateScheduledMonths } from "@/lib/utils";
import { PaymentFrequency } from "@/lib/types";
import { revalidatePath } from "next/cache";

export interface CreateLoanInput {
  customerId: string;
  principalAmount: number;   // Monto que se entrega en mano
  interestRate: number;      // % tasa de interés mensual (cada 30 días)
  frequency: PaymentFrequency; // 'WEEKLY' | 'BIWEEKLY' | 'MONTHLY'
  installmentsCount: number; // Ej. 4 cuotas semanales o 2 cuotas mensuales
  startDate: string;         // Fecha de desembolso (YYYY-MM-DD)
}

/**
 * Revisa los préstamos activos y genera automáticamente un nuevo cobro de interés mensual
 * cada 30 días transcurridos desde la fecha de desembolso, siempre que el préstamo siga activo.
 */
export async function syncMonthlyLoanInterests() {
  try {
    const activeLoans = await prisma.loan.findMany({
      where: {
        status: "ACTIVE",
        interestRate: { gt: 0 },
      },
      include: {
        installments: {
          select: {
            installmentNumber: true,
            expectedAmount: true,
            penaltyAmount: true,
            paidAmount: true,
            status: true,
          },
        },
      },
    });

    if (activeLoans.length === 0) return;

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    for (const loan of activeLoans) {
      const remainingDebt = loan.installments.reduce(
        (acc, inst) => acc + Math.max(0, inst.expectedAmount + inst.penaltyAmount - inst.paidAmount),
        0
      );
      if (remainingDebt <= 0.01) continue;

      const startDay = new Date(loan.disbursementDate);
      startDay.setHours(0, 0, 0, 0);

      const elapsedDays = Math.floor((today.getTime() - startDay.getTime()) / (1000 * 60 * 60 * 24));
      if (elapsedDays < 30) continue;

      const elapsedCycles = Math.floor(elapsedDays / 30) + 1;
      if (elapsedCycles <= loan.interestCyclesApplied) continue;

      await prisma.$transaction(async (tx) => {
        const freshLoan = await tx.loan.findUnique({
          where: { id: loan.id },
          include: {
            installments: {
              select: { installmentNumber: true },
            },
          },
        });

        if (!freshLoan || freshLoan.status !== "ACTIVE") return;
        if (elapsedCycles <= freshLoan.interestCyclesApplied) return;

        const cyclesToAdd = elapsedCycles - freshLoan.interestCyclesApplied;
        const monthlyInterest = Number(
          ((freshLoan.principalAmount * freshLoan.interestRate) / 100).toFixed(2)
        );

        if (monthlyInterest <= 0) {
          await tx.loan.update({
            where: { id: freshLoan.id },
            data: { interestCyclesApplied: elapsedCycles },
          });
          return;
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
      });
    }
  } catch (error) {
    console.error("Error al sincronizar intereses mensuales:", error);
  }
}

export async function getLoans() {
  try {
    await syncMonthlyLoanInterests();

    return await prisma.loan.findMany({
      include: {
        customer: true,
        installments: {
          include: { payments: true },
          orderBy: { installmentNumber: "asc" },
        },
      },
      orderBy: { createdAt: "desc" },
    });
  } catch (error) {
    console.error("Error al obtener préstamos:", error);
    throw new Error("No se pudo obtener la lista de préstamos");
  }
}

export async function getLoanById(id: string) {
  try {
    await syncMonthlyLoanInterests();

    return await prisma.loan.findUnique({
      where: { id },
      include: {
        customer: true,
        installments: {
          include: { payments: true },
          orderBy: { installmentNumber: "asc" },
        },
      },
    });
  } catch (error) {
    console.error("Error al obtener préstamo por ID:", error);
    throw new Error("No se pudo obtener el detalle del préstamo");
  }
}

export async function createLoan(data: CreateLoanInput) {
  try {
    if (data.principalAmount <= 0) {
      return { success: false, error: "El monto a prestar debe ser mayor a 0" };
    }
    if (data.installmentsCount <= 0) {
      return { success: false, error: "El número de cuotas debe ser al menos 1" };
    }
    if (data.frequency !== "WEEKLY" && data.frequency !== "BIWEEKLY" && data.frequency !== "MONTHLY") {
      return { success: false, error: "La frecuencia de pago debe ser Semanal, Quincenal o Mensual" };
    }

    // Cálculos financieros basados en tasa de interés MENSUAL (cada 30 días)
    const principal = Number(data.principalAmount);
    const rate = Math.max(0, Number(data.interestRate));
    const scheduledMonths = calculateScheduledMonths(data.installmentsCount, data.frequency);
    const monthlyInterest = Number(((principal * rate) / 100).toFixed(2));
    const totalInterest = Number((monthlyInterest * scheduledMonths).toFixed(2));
    const totalAmount = Number((principal + totalInterest).toFixed(2));
    const amountPerInstallment = Number((totalAmount / data.installmentsCount).toFixed(2));

    // Generar correlativo
    const count = await prisma.loan.count();
    const loanCode = `PRE-${String(count + 1).padStart(4, "0")}`;

    // Fechas de vencimiento (manteniendo la fecha exacta local sin desfase UTC)
    const start = data.startDate ? new Date(`${data.startDate}T12:00:00`) : new Date();
    const dueDates = calculateDueDates(start, data.installmentsCount, data.frequency);

    const loan = await prisma.$transaction(async (tx) => {
      // 1. Crear el préstamo
      const createdLoan = await tx.loan.create({
        data: {
          loanCode,
          customerId: data.customerId,
          principalAmount: principal,
          interestRate: rate,
          totalInterest,
          totalAmount,
          interestCyclesApplied: scheduledMonths,
          frequency: data.frequency,
          installmentsCount: data.installmentsCount,
          disbursementDate: start,
          firstDueDate: dueDates[0],
          collateral: null,
          status: "ACTIVE",
          notes: null,
          installments: {
            create: dueDates.map((date, idx) => ({
              installmentNumber: idx + 1,
              dueDate: date,
              expectedAmount: amountPerInstallment,
              paidAmount: 0,
              penaltyAmount: 0,
              status: "PENDING",
            })),
          },
        },
        include: { customer: true, installments: true },
      });

      // 2. Registrar egreso de caja por desembolso de préstamo
      await tx.cashTransaction.create({
        data: {
          type: "EXPENSE",
          category: "LOAN_DISBURSEMENT",
          amount: principal,
          description: `Desembolso de préstamo ${loanCode} al cliente ${createdLoan.customer.firstName} ${createdLoan.customer.lastName}`,
          referenceId: createdLoan.id,
        },
      });

      return createdLoan;
    });

    revalidatePath("/prestamos");
    revalidatePath("/cobranzas");
    revalidatePath("/caja");
    revalidatePath("/");
    return { success: true, loan };
  } catch (error) {
    console.error("Error al crear préstamo:", error);
    return { success: false, error: "Ocurrió un error al registrar el préstamo" };
  }
}
