/**
 * LayerLedger Financial Dashboard Metrics Service
 * Implements Rule 3 & the 3 Foundation Metrics from the BakeWealth spec:
 * 1. Cash received this month (all naira in)
 * 2. Revenue this month (delivered orders only)
 * 3. Paid for and not delivered (balance on 2120 Customer Deposits)
 */

const prisma = require('../../../prisma');
const { resolvePurchaseDescriptions, getSourceLabel } = require('../utils/descriptionFormatter');

class FinancialDashboardService {
    /**
     * Compute dashboard financial figures for a given month or current month
     */
    async getDashboardMetrics(tenantId, options = {}) {
        const now = new Date();
        const year = options.year ? parseInt(options.year, 10) : now.getFullYear();
        const month = options.month ? parseInt(options.month, 10) : now.getMonth() + 1; // 1-12

        const startOfMonth = new Date(year, month - 1, 1, 0, 0, 0, 0);
        const endOfMonth = new Date(year, month, 0, 23, 59, 59, 999);

        // Fetch all posted journal lines for the month
        const monthlyLines = await prisma.journalLine.findMany({
            where: {
                tenantId,
                journalEntry: {
                    status: { in: ['POSTED', 'REVERSED'] },
                    entryDate: { gte: startOfMonth, lte: endOfMonth }
                }
            },
            include: {
                account: true,
                journalEntry: true
            }
        });

        // ══════════════════════════════════════════════════════════════════════════
        // METRIC 1: Cash received this month (all naira in)
        // Debits to Bank (1110) and Cash (1100), excluding internal own-account transfers
        // ══════════════════════════════════════════════════════════════════════════
        let cashReceivedThisMonth = 0;
        let cashSpentThisMonth = 0;

        let cashOnHandThisMonth = 0;
        let bankBalanceThisMonth = 0;

        for (const line of monthlyLines) {
            const code = line.account.accountCode;
            const isCashOrBank = code === '1100' || code === '1110';
            const isInternalTransfer = line.journalEntry.sourceType === 'bank_transfer';
            const isReversal = line.journalEntry.sourceType === 'reversal';

            if (isCashOrBank && !isInternalTransfer) {
                const debit = parseFloat(line.debit.toString());
                const credit = parseFloat(line.credit.toString());

                if (!isReversal) {
                    cashReceivedThisMonth += debit;
                    cashSpentThisMonth += credit;
                }
                if (code === '1100') cashOnHandThisMonth += (debit - credit);
                if (code === '1110') bankBalanceThisMonth += (debit - credit);
            }
        }
        cashReceivedThisMonth = parseFloat(cashReceivedThisMonth.toFixed(2));
        cashSpentThisMonth = parseFloat(cashSpentThisMonth.toFixed(2));
        cashOnHandThisMonth = parseFloat(cashOnHandThisMonth.toFixed(2));
        bankBalanceThisMonth = parseFloat(bankBalanceThisMonth.toFixed(2));
        const netCashAndBankThisMonth = parseFloat((cashReceivedThisMonth - cashSpentThisMonth).toFixed(2));

        // ══════════════════════════════════════════════════════════════════════════
        // METRIC 2: Revenue this month (delivered orders only)
        // Credits to 4000, 4040, 4060, 4070 (Revenue classification)
        // ══════════════════════════════════════════════════════════════════════════
        let revenueThisMonth = 0;
        let cogsThisMonth = 0;
        let operatingExpensesThisMonth = 0;

        for (const line of monthlyLines) {
            const cls = line.account.classification;
            const debit = parseFloat(line.debit.toString());
            const credit = parseFloat(line.credit.toString());

            if (cls === 'REVENUE') {
                revenueThisMonth += (credit - debit);
            } else if (cls === 'COGS') {
                cogsThisMonth += (debit - credit);
            } else if (cls === 'ADMIN_EXPENSE') {
                operatingExpensesThisMonth += (debit - credit);
            }
        }

        revenueThisMonth = parseFloat(revenueThisMonth.toFixed(2));
        cogsThisMonth = parseFloat(cogsThisMonth.toFixed(2));
        operatingExpensesThisMonth = parseFloat(operatingExpensesThisMonth.toFixed(2));

        const grossProfitThisMonth = parseFloat((revenueThisMonth - cogsThisMonth).toFixed(2));
        const netProfitThisMonth = parseFloat((grossProfitThisMonth - operatingExpensesThisMonth).toFixed(2));

        // ══════════════════════════════════════════════════════════════════════════
        // METRIC 3 & Live Balances: Single aggregated GROUP BY query instead of 4 sequential full-ledger scans
        // ══════════════════════════════════════════════════════════════════════════
        let paidForAndNotDelivered = 0;
        let accountsReceivableBalance = 0;
        let cashOnHandBalance = 0;
        let bankBalance = 0;
        let totalCashAndBank = 0;

        try {
            const targetCodes = ['1100', '1110', '1120', '2120'];
            const targetAccounts = await prisma.account.findMany({
                where: { tenantId, accountCode: { in: targetCodes } },
                select: { id: true, accountCode: true }
            });

            if (targetAccounts.length > 0) {
                const accountCodeById = new Map(targetAccounts.map(a => [a.id, a.accountCode]));
                const sums = await prisma.journalLine.groupBy({
                    by: ['accountId'],
                    where: {
                        tenantId,
                        accountId: { in: targetAccounts.map(a => a.id) },
                        journalEntry: { status: { in: ['POSTED', 'REVERSED'] }, entryDate: { lte: endOfMonth } }
                    },
                    _sum: { debit: true, credit: true }
                });

                for (const row of sums) {
                    const code = accountCodeById.get(row.accountId);
                    const debit = parseFloat((row._sum.debit || 0).toString());
                    const credit = parseFloat((row._sum.credit || 0).toString());
                    if (code === '2120') {
                        // Liability: credit-normal
                        paidForAndNotDelivered = parseFloat((credit - debit).toFixed(2));
                    } else if (code === '1120') {
                        // Asset: debit-normal
                        accountsReceivableBalance = parseFloat((debit - credit).toString() ? (debit - credit).toFixed(2) : '0');
                    } else if (code === '1100') {
                        cashOnHandBalance = parseFloat((debit - credit).toFixed(2));
                    } else if (code === '1110') {
                        bankBalance = parseFloat((debit - credit).toFixed(2));
                    }
                }
                totalCashAndBank = parseFloat((cashOnHandBalance + bankBalance).toFixed(2));
            }
        } catch (e) {
            paidForAndNotDelivered = 0;
            accountsReceivableBalance = 0;
            totalCashAndBank = 0;
        }

        // ══════════════════════════════════════════════════════════════════════════
        // DEPOSIT & OUTSTANDING: Clients who made a deposit (> 0) but have not fully paid
        // ══════════════════════════════════════════════════════════════════════════
        let depositAndOutstandingCount = 0;
        let depositAndOutstandingDepositPaid = 0;
        let depositAndOutstandingBalance = 0;

        try {
            const activeOrders = await prisma.order.findMany({
                where: {
                    tenantId,
                    isForfeited: false,
                    status: { notIn: ['cancelled', 'forfeited'] },
                    totalPrice: { gt: 0 }
                },
                select: {
                    id: true,
                    totalPrice: true,
                    metadata: true,
                    payments: { select: { amount: true } }
                }
            });

            for (const ord of activeOrders) {
                const totalPrice = Number(ord.totalPrice) || 0;
                const paymentsSum = (ord.payments || []).reduce((s, p) => s + (Number(p.amount) || 0), 0);
                const metaDeposit = Number(ord.metadata?.depositAmount || ord.metadata?.amountPaid || 0) || 0;
                const paid = paymentsSum > 0 ? paymentsSum : metaDeposit;
                const remaining = totalPrice - paid;

                if (paid > 0.01 && remaining > 0.01) {
                    depositAndOutstandingCount++;
                    depositAndOutstandingDepositPaid += paid;
                    depositAndOutstandingBalance += remaining;
                }
            }
            depositAndOutstandingDepositPaid = parseFloat(depositAndOutstandingDepositPaid.toFixed(2));
            depositAndOutstandingBalance = parseFloat(depositAndOutstandingBalance.toFixed(2));
        } catch (e) {
            depositAndOutstandingCount = 0;
            depositAndOutstandingDepositPaid = 0;
            depositAndOutstandingBalance = 0;
        }

        let latestEntryPeriod = null;
        if (monthlyLines.length === 0) {
            const latestEntry = await prisma.journalEntry.findFirst({
                where: { tenantId, status: { in: ['POSTED', 'REVERSED'] } },
                orderBy: { entryDate: 'desc' },
                select: { entryDate: true }
            });
            if (latestEntry?.entryDate) {
                const d = new Date(latestEntry.entryDate);
                latestEntryPeriod = { year: d.getFullYear(), month: d.getMonth() + 1 };
            }
        }

        return {
            period: {
                year,
                month,
                startDate: startOfMonth,
                endDate: endOfMonth
            },
            latestEntryPeriod,
            foundationMetrics: {
                cashReceivedThisMonth,
                revenueThisMonth,
                paidForAndNotDelivered,
                depositAndOutstandingCount,
                depositAndOutstandingDepositPaid,
                depositAndOutstandingBalance
            },
            operationalMetrics: {
                cashSpentThisMonth,
                netCashAndBankThisMonth,
                cashOnHandThisMonth,
                bankBalanceThisMonth,
                cogsThisMonth,
                operatingExpensesThisMonth,
                grossProfitThisMonth,
                netProfitThisMonth,
                accountsReceivableBalance,
                cashOnHandBalance,
                bankBalance,
                totalCashAndBank
            }
        };
    }

    /**
     * Full itemized breakdown for any dashboard accounting metric
     */
    async getMetricBreakdown(tenantId, metric, options = {}) {
        const now = new Date();
        const year = options.year ? parseInt(options.year, 10) : now.getFullYear();
        const month = options.month ? parseInt(options.month, 10) : now.getMonth() + 1;
        const startOfMonth = new Date(year, month - 1, 1, 0, 0, 0, 0);
        const endOfMonth = new Date(year, month, 0, 23, 59, 59, 999);

        const formatLine = (line, amount, extra = {}) => ({
            id: line.id,
            entryId: line.journalEntryId,
            entryNumber: line.journalEntry?.entryNumber || '',
            entryStatus: line.journalEntry?.status || 'POSTED',
            date: line.journalEntry?.entryDate || null,
            sourceType: line.journalEntry?.sourceType || '',
            sourceLabel: getSourceLabel(line.journalEntry?.sourceType, line.journalEntry?.memo, line.description),
            memo: line.description || line.journalEntry?.memo || '',
            accountCode: line.account?.accountCode || '',
            accountName: line.account?.accountName || '',
            debit: parseFloat(line.debit.toString()),
            credit: parseFloat(line.credit.toString()),
            amount: parseFloat(amount.toFixed(2)),
            ...extra
        });

        if (metric === 'deposit_outstanding') {
            const activeOrders = await prisma.order.findMany({
                where: {
                    tenantId,
                    isForfeited: false,
                    status: { notIn: ['cancelled', 'forfeited'] },
                    totalPrice: { gt: 0 }
                },
                include: {
                    client: { select: { name: true, phone: true } },
                    payments: { orderBy: { date: 'desc' } }
                },
                orderBy: { orderDate: 'desc' }
            });

            const items = [];
            let totalOrderValue = 0;
            let totalDepositPaid = 0;
            let totalBalanceRemaining = 0;

            for (const ord of activeOrders) {
                const totalPrice = Number(ord.totalPrice) || 0;
                const paymentsSum = (ord.payments || []).reduce((s, p) => s + (Number(p.amount) || 0), 0);
                const metaDeposit = Number(ord.metadata?.depositAmount || ord.metadata?.amountPaid || 0) || 0;
                const paid = paymentsSum > 0 ? paymentsSum : metaDeposit;
                const remaining = totalPrice - paid;

                if (paid > 0.01 && remaining > 0.01) {
                    totalOrderValue += totalPrice;
                    totalDepositPaid += paid;
                    totalBalanceRemaining += remaining;
                    items.push({
                        id: ord.id,
                        clientName: ord.client?.name || ord.metadata?.clientName || 'Walk-in / Client',
                        clientPhone: ord.client?.phone || ord.metadata?.clientPhone || '—',
                        status: ord.status,
                        orderDate: ord.orderDate,
                        dueDate: ord.dueDate,
                        totalPrice: parseFloat(totalPrice.toFixed(2)),
                        depositPaid: parseFloat(paid.toFixed(2)),
                        balanceRemaining: parseFloat(remaining.toFixed(2))
                    });
                }
            }

            return {
                metric,
                period: { year, month, startDate: startOfMonth, endDate: endOfMonth },
                summary: {
                    count: items.length,
                    totalOrderValue: parseFloat(totalOrderValue.toFixed(2)),
                    totalDepositPaid: parseFloat(totalDepositPaid.toFixed(2)),
                    totalAmount: parseFloat(totalBalanceRemaining.toFixed(2))
                },
                items
            };
        }

        if (metric === 'paid_not_delivered') {
            const lines = await prisma.journalLine.findMany({
                where: {
                    tenantId,
                    account: { accountCode: '2120' },
                    journalEntry: { status: { in: ['POSTED', 'REVERSED'] }, entryDate: { lte: endOfMonth } }
                },
                include: { account: true, journalEntry: true },
                orderBy: { journalEntry: { entryDate: 'desc' } },
                take: 300
            });

            let netLiability = 0;
            const items = lines.map(l => {
                const debit = parseFloat(l.debit.toString());
                const credit = parseFloat(l.credit.toString());
                const delta = credit - debit;
                netLiability += delta;
                return formatLine(l, delta);
            });

            return {
                metric,
                period: { year, month, startDate: startOfMonth, endDate: endOfMonth },
                summary: {
                    count: items.length,
                    totalAmount: parseFloat(netLiability.toFixed(2))
                },
                items
            };
        }

        // Monthly GL-based breakdowns
        const monthlyLines = await prisma.journalLine.findMany({
            where: {
                tenantId,
                journalEntry: {
                    status: { in: ['POSTED', 'REVERSED'] },
                    entryDate: { gte: startOfMonth, lte: endOfMonth }
                }
            },
            include: { account: true, journalEntry: true },
            orderBy: { journalEntry: { entryDate: 'desc' } }
        });

        let items = [];
        let totalAmount = 0;
        const extraSummary = {};

        if (metric === 'cash_received') {
            for (const l of monthlyLines) {
                const code = l.account.accountCode;
                if ((code === '1100' || code === '1110') && l.journalEntry.sourceType !== 'bank_transfer' && l.journalEntry.sourceType !== 'reversal') {
                    const debit = parseFloat(l.debit.toString());
                    if (debit > 0) {
                        totalAmount += debit;
                        items.push(formatLine(l, debit));
                    }
                }
            }
        } else if (metric === 'revenue') {
            for (const l of monthlyLines) {
                if (l.account.classification === 'REVENUE') {
                    const amt = parseFloat(l.credit.toString()) - parseFloat(l.debit.toString());
                    totalAmount += amt;
                    items.push(formatLine(l, amt));
                }
            }
        } else if (metric === 'cogs') {
            for (const l of monthlyLines) {
                if (l.account.classification === 'COGS') {
                    const amt = parseFloat(l.debit.toString()) - parseFloat(l.credit.toString());
                    totalAmount += amt;
                    items.push(formatLine(l, amt));
                }
            }
        } else if (metric === 'operating_expenses') {
            for (const l of monthlyLines) {
                if (l.account.classification === 'ADMIN_EXPENSE') {
                    const amt = parseFloat(l.debit.toString()) - parseFloat(l.credit.toString());
                    totalAmount += amt;
                    items.push(formatLine(l, amt));
                }
            }
        } else if (metric === 'net_profit') {
            let rev = 0, cogs = 0, opex = 0;
            for (const l of monthlyLines) {
                const cls = l.account.classification;
                const debit = parseFloat(l.debit.toString());
                const credit = parseFloat(l.credit.toString());
                if (cls === 'REVENUE') {
                    const amt = credit - debit;
                    rev += amt;
                    items.push(formatLine(l, amt, { categoryGroup: 'Revenue' }));
                } else if (cls === 'COGS') {
                    const amt = debit - credit;
                    cogs += amt;
                    items.push(formatLine(l, -amt, { categoryGroup: 'Cost of Goods Sold' }));
                } else if (cls === 'ADMIN_EXPENSE') {
                    const amt = debit - credit;
                    opex += amt;
                    items.push(formatLine(l, -amt, { categoryGroup: 'Operating Expense' }));
                }
            }
            totalAmount = rev - cogs - opex;
            extraSummary.revenue = parseFloat(rev.toFixed(2));
            extraSummary.cogs = parseFloat(cogs.toFixed(2));
            extraSummary.grossProfit = parseFloat((rev - cogs).toFixed(2));
            extraSummary.operatingExpenses = parseFloat(opex.toFixed(2));
        } else if (metric === 'cash_and_bank') {
            let totalIn = 0, totalOut = 0;
            const monthlySourceMap = new Map();
            for (const l of monthlyLines) {
                const code = l.account.accountCode;
                if ((code === '1100' || code === '1110') && l.journalEntry.sourceType !== 'bank_transfer') {
                    const debit = parseFloat(l.debit.toString());
                    const credit = parseFloat(l.credit.toString());
                    const net = debit - credit;
                    totalIn += debit;
                    totalOut += credit;
                    items.push(formatLine(l, net));

                    const sType = l.journalEntry?.sourceType || 'other';
                    if (!monthlySourceMap.has(sType)) {
                        monthlySourceMap.set(sType, { sourceType: sType, totalIn: 0, totalOut: 0, net: 0, count: 0 });
                    }
                    const bucket = monthlySourceMap.get(sType);
                    bucket.totalIn += debit;
                    bucket.totalOut += credit;
                    bucket.net += net;
                    bucket.count += 1;
                }
            }
            totalAmount = totalIn - totalOut;
            extraSummary.cashInThisMonth = parseFloat(totalIn.toFixed(2));
            extraSummary.cashOutThisMonth = parseFloat(totalOut.toFixed(2));
            extraSummary.netMonthlyFlow = parseFloat((totalIn - totalOut).toFixed(2));
            extraSummary.monthlySourceBreakdown = Array.from(monthlySourceMap.values())
                .map(b => ({
                    ...b,
                    totalIn: parseFloat(b.totalIn.toFixed(2)),
                    totalOut: parseFloat(b.totalOut.toFixed(2)),
                    net: parseFloat(b.net.toFixed(2))
                }))
                .sort((a, b) => Math.abs(b.net) - Math.abs(a.net));

            const cashAccounts = await prisma.account.findMany({
                where: { tenantId, accountCode: { in: ['1100', '1110'] } },
                select: { id: true, accountCode: true }
            });
            let cumulativeItems = [];
            if (cashAccounts.length > 0) {
                const codeById = new Map(cashAccounts.map(a => [a.id, a.accountCode]));
                const cashIds = cashAccounts.map(a => a.id);
                const sums = await prisma.journalLine.groupBy({
                    by: ['accountId'],
                    where: {
                        tenantId,
                        accountId: { in: cashIds },
                        journalEntry: { status: { in: ['POSTED', 'REVERSED'] }, entryDate: { lte: endOfMonth } }
                    },
                    _sum: { debit: true, credit: true }
                });
                let cashBal = 0, bankBal = 0;
                for (const row of sums) {
                    const bal = parseFloat((row._sum.debit || 0).toString()) - parseFloat((row._sum.credit || 0).toString());
                    if (codeById.get(row.accountId) === '1100') cashBal = bal;
                    if (codeById.get(row.accountId) === '1110') bankBal = bal;
                }
                extraSummary.cashOnHandClosing = parseFloat(cashBal.toFixed(2));
                extraSummary.bankClosing = parseFloat(bankBal.toFixed(2));
                extraSummary.closingBalance = parseFloat((cashBal + bankBal).toFixed(2));

                // Fetch all-time cash & bank lines up to endOfMonth so user can inspect what built Closing Balance
                const allCashLines = await prisma.journalLine.findMany({
                    where: {
                        tenantId,
                        accountId: { in: cashIds },
                        journalEntry: { status: { in: ['POSTED', 'REVERSED'] }, entryDate: { lte: endOfMonth } }
                    },
                    include: { account: true, journalEntry: true },
                    orderBy: { journalEntry: { entryDate: 'desc' } }
                });

                let openingBeforeMonth = 0;
                const sourceMap = new Map();
                for (const l of allCashLines) {
                    const debit = parseFloat(l.debit.toString());
                    const credit = parseFloat(l.credit.toString());
                    const net = debit - credit;
                    const entryDate = l.journalEntry?.entryDate ? new Date(l.journalEntry.entryDate) : null;
                    if (entryDate && entryDate < startOfMonth) {
                        openingBeforeMonth += net;
                    }
                    const sType = l.journalEntry?.sourceType || 'other';
                    if (!sourceMap.has(sType)) {
                        sourceMap.set(sType, { sourceType: sType, totalIn: 0, totalOut: 0, net: 0, count: 0 });
                    }
                    const bucket = sourceMap.get(sType);
                    bucket.totalIn += debit;
                    bucket.totalOut += credit;
                    bucket.net += net;
                    bucket.count += 1;
                }

                extraSummary.openingBalanceBeforeMonth = parseFloat(openingBeforeMonth.toFixed(2));
                extraSummary.sourceBreakdown = Array.from(sourceMap.values())
                    .map(b => ({
                        ...b,
                        totalIn: parseFloat(b.totalIn.toFixed(2)),
                        totalOut: parseFloat(b.totalOut.toFixed(2)),
                        net: parseFloat(b.net.toFixed(2))
                    }))
                    .sort((a, b) => Math.abs(b.net) - Math.abs(a.net));

                // Sort cumulative items by largest absolute amount first so anomalies/miscalculations appear at the top
                cumulativeItems = allCashLines
                    .map(l => formatLine(l, parseFloat(l.debit.toString()) - parseFloat(l.credit.toString())))
                    .sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount))
                    .slice(0, 300);
            }
            await resolvePurchaseDescriptions(
                tenantId,
                [...items, ...cumulativeItems],
                item => [item.memo],
                (item, transform) => { item.memo = transform(item.memo); }
            );
            return {
                metric,
                period: { year, month, startDate: startOfMonth, endDate: endOfMonth },
                summary: {
                    count: items.length,
                    cumulativeCount: cumulativeItems.length,
                    totalAmount: parseFloat(totalAmount.toFixed(2)),
                    ...extraSummary
                },
                items,
                cumulativeItems
            };
        }

        await resolvePurchaseDescriptions(
            tenantId,
            items,
            item => [item.memo],
            (item, transform) => { item.memo = transform(item.memo); }
        );
        return {
            metric,
            period: { year, month, startDate: startOfMonth, endDate: endOfMonth },
            summary: {
                count: items.length,
                totalAmount: parseFloat(totalAmount.toFixed(2)),
                ...extraSummary
            },
            items
        };
    }
}

module.exports = new FinancialDashboardService();
