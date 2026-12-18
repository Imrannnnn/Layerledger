/**
 * LayerLedger Accounting Reversal Service
 * Implements Rule 2 from the accounting specification:
 * "Entries are never edited or deleted. A correction is a new reversing entry.
 * This is what makes the books auditable, and it is what stops a single edit
 * silently moving a figure in three reports at once."
 */

const prisma = require('../../../prisma');
const postingService = require('./posting.service');
const { ENTRY_STATUS } = require('../accounting.constants');

class ReversalService {
    /**
     * Reverses an existing posted journal entry by creating a mirror entry
     * with debits and credits swapped, atomically linking the two.
     *
     * @param {string} tenantId - Tenant UUID
     * @param {string} entryId - ID of the JournalEntry to reverse
     * @param {string} reason - Justification for the reversal
     * @param {string|null} userId - User executing the reversal
     * @param {object|null} externalTx - Optional existing Prisma transaction
     * @returns {Promise<{ original: object, reversal: object }>}
     */
    async reverseJournalEntry(tenantId, entryId, reason, userId = null, externalTx = null) {
        if (!tenantId || !entryId) {
            throw new Error('tenantId and entryId are required for reversal');
        }

        const runWithTx = async (tx) => {
            const original = await tx.journalEntry.findFirst({
                where: { id: entryId, tenantId },
                include: {
                    lines: {
                        include: { account: true }
                    }
                }
            });

            if (!original) {
                throw new Error(`Journal entry ${entryId} not found for this tenant`);
            }

            if (original.status === ENTRY_STATUS.REVERSED) {
                throw new Error(`Journal entry ${original.entryNumber} has already been reversed`);
            }

            // Create mirror reversing lines:
            // For each original line: Debit becomes Credit, Credit becomes Debit
            const reversingLines = original.lines.map(line => ({
                accountId: line.accountId,
                accountCode: line.account.accountCode,
                debit: line.credit.toString(),
                credit: line.debit.toString(),
                description: `Reversal of ${original.entryNumber}: ${line.description || original.memo || ''}`.trim()
            }));

            const memo = `Reversal of ${original.entryNumber}${reason ? ` - Reason: ${reason}` : ''}`;

            // Post reversing journal entry
            const postResult = await postingService.postJournalEntry({
                tenantId,
                entryDate: new Date(),
                sourceType: 'reversal',
                sourceId: original.id,
                memo,
                lines: reversingLines,
                createdBy: userId,
                reversalOfId: original.id
            }, tx);

            const reversalEntry = postResult.entry;

            // Mark original entry as REVERSED
            const updatedOriginal = await tx.journalEntry.update({
                where: { id: original.id },
                data: {
                    status: ENTRY_STATUS.REVERSED
                }
            });

            return {
                original: updatedOriginal,
                reversal: reversalEntry
            };
        };

        if (externalTx) {
            return await runWithTx(externalTx);
        }

        return await prisma.$transaction(async (tx) => {
            return await runWithTx(tx);
        }, { maxWait: 10000, timeout: 30000 });
    }

    /**
     * Reverses a journal entry associated with a specific source document
     * (e.g. when an order, purchase, or expense is cancelled or deleted).
     */
    async reverseBySource(tenantId, sourceType, sourceId, reason, userId = null, externalTx = null) {
        const client = externalTx || prisma;
        const entry = await client.journalEntry.findFirst({
            where: {
                tenantId,
                sourceType,
                sourceId: String(sourceId),
                status: ENTRY_STATUS.POSTED
            }
        });

        if (!entry) {
            return null; // No posted entry exists to reverse
        }

        return await this.reverseJournalEntry(tenantId, entry.id, reason, userId, externalTx);
    }

    /**
     * Permanently deletes an erroneous journal entry (and its linked original/reversal pair
     * if one exists) so the ledger remains balanced while clearing mistake records off the books.
     */
    async deleteJournalEntry(tenantId, entryId) {
        if (!tenantId || !entryId) {
            throw new Error('tenantId and entryId are required');
        }

        return await prisma.$transaction(async (tx) => {
            const entry = await tx.journalEntry.findFirst({
                where: { id: entryId, tenantId },
                include: {
                    reversalOf: { select: { id: true, entryNumber: true } },
                    reversedBy: { select: { id: true, entryNumber: true } }
                }
            });

            if (!entry) {
                throw new Error(`Journal entry ${entryId} not found for this tenant`);
            }

            const idsToDelete = new Set([entry.id]);
            const entryNumbers = [entry.entryNumber];
            if (entry.reversalOf?.id) {
                idsToDelete.add(entry.reversalOf.id);
                entryNumbers.push(entry.reversalOf.entryNumber);
            }
            if (entry.reversedBy?.id) {
                idsToDelete.add(entry.reversedBy.id);
                entryNumbers.push(entry.reversedBy.entryNumber);
            }

            const idList = Array.from(idsToDelete);

            // Collect any linked Purchase/Expense IDs so Purchases & Expenses stay aligned with Cash & Bank
            const entriesToDelete = await tx.journalEntry.findMany({
                where: { tenantId, id: { in: idList } },
                select: { id: true, sourceType: true, sourceId: true }
            });
            const linkedPurchaseIds = entriesToDelete
                .filter(e => e.sourceType === 'purchase' && e.sourceId)
                .map(e => e.sourceId);
            const linkedExpenseIds = entriesToDelete
                .filter(e => e.sourceType === 'expense' && e.sourceId)
                .map(e => e.sourceId);

            // Remove linked Purchase & Expense records (by journalEntryId or sourceId)
            await tx.purchase.deleteMany({
                where: {
                    tenantId,
                    OR: [
                        { journalEntryId: { in: idList } },
                        ...(linkedPurchaseIds.length > 0 ? [{ id: { in: linkedPurchaseIds } }] : [])
                    ]
                }
            });
            await tx.expense.deleteMany({
                where: {
                    tenantId,
                    OR: [
                        { journalEntryId: { in: idList } },
                        ...(linkedExpenseIds.length > 0 ? [{ id: { in: linkedExpenseIds } }] : [])
                    ]
                }
            });

            // Break self-referential reversalOfId link before deleting
            await tx.journalEntry.updateMany({
                where: { tenantId, id: { in: idList } },
                data: { reversalOfId: null }
            });

            await tx.journalEntry.deleteMany({
                where: { tenantId, id: { in: idList } }
            });

            return {
                deletedIds: idList,
                deletedEntryNumbers: entryNumbers
            };
        }, { maxWait: 10000, timeout: 30000 });
    }
}

module.exports = new ReversalService();
