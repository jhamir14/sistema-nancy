"use server";

import { prisma } from "@/lib/prisma";

const PENDING_STATUSES = ["PENDING", "PARTIAL", "OVERDUE"];

type InstallmentSums = {
  _sum: {
    expectedAmount: number | null;
    penaltyAmount: number | null;
    paidAmount: number | null;
  };
};

// Saldo pendiente (cuota + mora - abonado) a partir de una agregación de cuotas.
function remainingFrom(agg: InstallmentSums): number {
  return (
    (agg._sum.expectedAmount ?? 0) +
    (agg._sum.penaltyAmount ?? 0) -
    (agg._sum.paidAmount ?? 0)
  );
}

const installmentSums = {
  _sum: { expectedAmount: true, penaltyAmount: true, paidAmount: true },
} as const;

export async function getDashboardMetrics() {
  try {
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const endOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    const sevenDaysFromNow = new Date(startOfToday);
    sevenDaysFromNow.setDate(sevenDaysFromNow.getDate() + 7);

    // Rangos de los últimos 6 meses para la gráfica de cobranzas
    const monthNames = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Set", "Oct", "Nov", "Dic"];
    const monthRanges = [5, 4, 3, 2, 1, 0].map((i) => {
      const start = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const end = new Date(now.getFullYear(), now.getMonth() - i + 1, 1);
      const label = `${monthNames[start.getMonth()]} ${start.getFullYear().toString().slice(-2)}`;
      return { start, end, label };
    });

    // Las sumas y conteos se calculan en la base de datos en lugar de traer
    // todas las filas al servidor, así el panel no se vuelve más lento a medida
    // que crecen los préstamos, cuotas y pagos.
    const [
      variants,
      loansAgg,
      loanInstallmentsAgg,
      activeCreditsCount,
      activeCreditItems,
      creditInstallmentsAgg,
      allTimePaymentsAgg,
      thisMonthPaymentsAgg,
      todayPaymentsAgg,
      overdueAgg,
      dueTodayAgg,
      dueTodayOrSoon,
      customersCount,
      shoesCount,
      recentCashTransactions,
      monthlyPaymentsAggs,
    ] = await Promise.all([
      // 1. Variantes de calzado y stock (necesarias para el reparto por marca)
      prisma.shoeVariant.findMany({
        select: {
          stock: true,
          minStockAlert: true,
          shoe: {
            select: {
              brand: true,
              purchasePrice: true,
            },
          },
        },
      }),
      // 2. Préstamos en efectivo activos: capital y cantidad
      prisma.loan.aggregate({
        where: { status: "ACTIVE" },
        _sum: { principalAmount: true },
        _count: { _all: true },
      }),
      // 2b. Saldo por cobrar de préstamos activos
      prisma.installment.aggregate({
        where: { status: { not: "PAID" }, loan: { status: "ACTIVE" } },
        ...installmentSums,
      }),
      // 3. Créditos de calzado activos
      prisma.shoeCredit.count({ where: { status: "ACTIVE" } }),
      // 3b. Costo de los pares entregados en créditos activos
      prisma.shoeCreditItem.findMany({
        where: { shoeCredit: { status: "ACTIVE" } },
        select: { quantity: true, unitCost: true },
      }),
      // 3c. Saldo por cobrar de créditos activos
      prisma.installment.aggregate({
        where: { status: { not: "PAID" }, shoeCredit: { status: "ACTIVE" } },
        ...installmentSums,
      }),
      // 4. Recaudación: histórica, del mes y de hoy
      prisma.payment.aggregate({ _sum: { amount: true } }),
      prisma.payment.aggregate({
        where: { paymentDate: { gte: startOfMonth } },
        _sum: { amount: true },
      }),
      prisma.payment.aggregate({
        where: { paymentDate: { gte: startOfToday } },
        _sum: { amount: true },
      }),
      // 5. Cuotas vencidas (antes de hoy)
      prisma.installment.aggregate({
        where: { status: { in: PENDING_STATUSES }, dueDate: { lt: startOfToday } },
        ...installmentSums,
        _count: { _all: true },
      }),
      // 5b. Cuotas que vencen hoy
      prisma.installment.aggregate({
        where: {
          status: { in: PENDING_STATUSES },
          dueDate: { gte: startOfToday, lte: endOfToday },
        },
        ...installmentSums,
        _count: { _all: true },
      }),
      // 5c. Próximos cobros (hoy y los próximos 7 días), solo los 10 primeros
      prisma.installment.findMany({
        where: {
          status: { in: PENDING_STATUSES },
          dueDate: { gte: startOfToday, lte: sevenDaysFromNow },
        },
        select: {
          id: true,
          installmentNumber: true,
          dueDate: true,
          expectedAmount: true,
          penaltyAmount: true,
          paidAmount: true,
          loanId: true,
          shoeCreditId: true,
          loan: {
            select: {
              loanCode: true,
              frequency: true,
              customer: {
                select: { firstName: true, lastName: true, phone: true },
              },
            },
          },
          shoeCredit: {
            select: {
              creditCode: true,
              frequency: true,
              customer: {
                select: { firstName: true, lastName: true, phone: true },
              },
            },
          },
        },
        orderBy: { dueDate: "asc" },
        take: 10,
      }),
      // 6. Contador de clientes activos
      prisma.customer.count({ where: { status: "ACTIVE" } }),
      // 7. Contador de modelos de zapatillas
      prisma.shoe.count({ where: { isActive: true } }),
      // 8. Movimientos recientes de caja
      prisma.cashTransaction.findMany({
        take: 8,
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          type: true,
          description: true,
          amount: true,
          createdAt: true,
        },
      }),
      // 9. Cobranzas por mes (últimos 6 meses)
      Promise.all(
        monthRanges.map(({ start, end }) =>
          prisma.payment.aggregate({
            where: { paymentDate: { gte: start, lt: end } },
            _sum: { amount: true },
            _count: { _all: true },
          })
        )
      ),
    ]);

    // 1. Cálculos de calzado e inversión en stock
    let totalInvestedInShoeStock = 0;
    let totalPhysicalPairsInStock = 0;
    let lowStockCount = 0;

    variants.forEach((v) => {
      totalPhysicalPairsInStock += v.stock;
      totalInvestedInShoeStock += v.stock * v.shoe.purchasePrice;
      if (v.stock <= v.minStockAlert) lowStockCount++;
    });

    // 2. Préstamos en efectivo
    const totalCapitalInActiveLoans = loansAgg._sum.principalAmount ?? 0;
    const totalReceivableFromLoans = remainingFrom(loanInstallmentsAgg);

    // 3. Créditos de zapatillas
    const totalCostOfShoesInActiveCredits = activeCreditItems.reduce(
      (acc, item) => acc + item.quantity * item.unitCost,
      0
    );
    const totalReceivableFromShoeCredits = remainingFrom(creditInstallmentsAgg);

    // 4. Gran Total de Dinero Invertido
    const totalMoneyInvested =
      totalInvestedInShoeStock + totalCapitalInActiveLoans + totalCostOfShoesInActiveCredits;

    // 5. Total de Cartera por Cobrar (Dinero en la calle)
    const totalReceivable = totalReceivableFromLoans + totalReceivableFromShoeCredits;

    // 6. Recaudación y Cobranzas
    const totalCollectedAllTime = allTimePaymentsAgg._sum.amount ?? 0;
    const totalCollectedThisMonth = thisMonthPaymentsAgg._sum.amount ?? 0;
    const totalCollectedToday = todayPaymentsAgg._sum.amount ?? 0;

    // 7. Cuotas que vencen hoy y cuotas vencidas
    const totalDueToday = remainingFrom(dueTodayAgg);
    const countDueToday = dueTodayAgg._count._all;
    const totalOverdueAmount = remainingFrom(overdueAgg);
    const overdueInstallmentsCount = overdueAgg._count._all;

    // 8. Datos para Gráfica de Cobranzas Mensuales (Últimos 6 meses)
    const monthlyCollection = monthRanges.map(({ label }, idx) => ({
      month: label,
      total: monthlyPaymentsAggs[idx]._sum.amount ?? 0,
      count: monthlyPaymentsAggs[idx]._count._all,
    }));

    // 9. Distribución de Marcas de Calzado en Stock
    const brandMap: Record<string, { brand: string; pairs: number; invested: number }> = {};
    variants.forEach((v) => {
      const b = v.shoe.brand.trim();
      if (!brandMap[b]) {
        brandMap[b] = { brand: b, pairs: 0, invested: 0 };
      }
      brandMap[b].pairs += v.stock;
      brandMap[b].invested += v.stock * v.shoe.purchasePrice;
    });
    const brandDistribution = Object.values(brandMap).sort((a, b) => b.pairs - a.pairs);

    return {
      totalMoneyInvested,
      totalInvestedInShoeStock,
      totalCapitalInActiveLoans,
      totalCostOfShoesInActiveCredits,
      totalPhysicalPairsInStock,
      totalReceivable,
      totalReceivableFromLoans,
      totalReceivableFromShoeCredits,
      totalDueToday,
      countDueToday,
      totalCollectedToday,
      totalCollectedThisMonth,
      totalCollectedAllTime,
      totalOverdueAmount,
      overdueInstallmentsCount,
      customersCount,
      shoesCount,
      activeLoansCount: loansAgg._count._all,
      activeCreditsCount,
      lowStockCount,
      dueTodayOrSoon,
      recentCashTransactions,
      monthlyCollection,
      brandDistribution,
    };
  } catch (error) {
    console.error("Error al obtener métricas del dashboard:", error);
    throw new Error("No se pudieron cargar las estadísticas financieras");
  }
}
