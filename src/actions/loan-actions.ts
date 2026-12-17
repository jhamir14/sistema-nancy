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

export async function getLoans() {
  try {
    return await prisma.loan.findMany({
      select: {
        id: true,
        loanCode: true,
        status: true,
        principalAmount: true,
        interestRate: true,
        totalInterest: true,
        totalAmount: true,
        interestCyclesApplied: true,
        frequency: true,
        installmentsCount: true,
        disbursementDate: true,
        customer: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            documentNumber: true,
            phone: true,
          },
        },
        installments: {
          select: {
            id: true,
            paidAmount: true,
            status: true,
          },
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
