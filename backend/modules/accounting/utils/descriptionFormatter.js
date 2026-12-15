const prisma = require('../../../prisma');

const PURCHASE_ID_REGEX = /Payment for purchase\s+([_a-zA-Z0-9-]+)/gi;
const REVERSAL_LINE_REGEX = /^Reversal of\s+([^\s:]+)\s+line:\s*/i;

/**
 * Formats a human-readable purchase label from supplier and notes.
 * @param {object} purchase
 * @returns {string}
 */
function formatPurchaseLabel(purchase) {
    if (!purchase) return 'Supplies';
    const label = [purchase.supplier, purchase.notes]
        .map(v => (typeof v === 'string' ? v.trim() : ''))
        .filter(Boolean)
        .join(' - ');
    return label || 'Supplies';
}

/**
 * Checks whether a token looks like an internal ID (e.g. `_ak8n9ze`, cuid, uuid)
 * rather than a normal English word.
 */
function looksLikeInternalId(token) {
    if (!token) return false;
    return token.startsWith('_') || /\d/.test(token) || token.length >= 16;
}

/**
 * Replaces technical `Payment for purchase <id>` and `Reversal of <JE> line:`
 * strings in a list of objects using a single batched Purchase lookup.
 *
 * @param {string} tenantId
 * @param {Array<object>} items
 * @param {function} getTexts - Returns array of strings from an item
 * @param {function} applyTransform - Applies transform(str) back onto the item
 */
async function resolvePurchaseDescriptions(tenantId, items, getTexts, applyTransform) {
    if (!tenantId || !Array.isArray(items) || items.length === 0) return items;

    const candidateIds = new Set();
    for (const item of items) {
        for (const text of getTexts(item)) {
            if (!text || typeof text !== 'string') continue;
            PURCHASE_ID_REGEX.lastIndex = 0;
            let match;
            while ((match = PURCHASE_ID_REGEX.exec(text)) !== null) {
                const token = match[1];
                if (looksLikeInternalId(token)) {
                    candidateIds.add(token);
                }
            }
        }
    }

    const purchaseMap = new Map();
    if (candidateIds.size > 0) {
        const purchases = await prisma.purchase.findMany({
            where: { tenantId, id: { in: Array.from(candidateIds) } },
            select: { id: true, supplier: true, notes: true }
        });
        for (const p of purchases) {
            purchaseMap.set(p.id, formatPurchaseLabel(p));
        }
    }

    const transform = (text) => {
        if (!text || typeof text !== 'string') return text;
        let cleaned = text.replace(REVERSAL_LINE_REGEX, 'Reversal of $1: ');
        cleaned = cleaned.replace(PURCHASE_ID_REGEX, (fullMatch, token) => {
            if (!looksLikeInternalId(token)) return fullMatch;
            const label = purchaseMap.get(token);
            return label ? `Payment for ${label}` : 'Payment for purchase';
        });
        return cleaned;
    };

    for (const item of items) {
        applyTransform(item, transform);
    }

    return items;
}

/**
 * Returns a human-readable source tag for memos/descriptions.
 * @param {string|null|undefined} entrySource
 * @returns {string}
 */
function formatEntrySourceTag(entrySource) {
    if (entrySource === 'scanned_receipt') return ' [Scanned Receipt]';
    if (entrySource === 'manual_entry') return ' [Manual Entry]';
    return '';
}

const SOURCE_TYPE_LABELS = {
    purchase: 'Purchase Entry',
    expense: 'Expense Entry',
    order_deposit: 'Order Deposit',
    order_delivery: 'Order Delivery',
    order_cancellation: 'Order Cancellation',
    order_spoilage: 'Production Spoilage',
    bank_import: 'Bank Import',
    bank_transfer: 'Bank / Cash Transfer',
    opening_balance: 'Opening Balance',
    reversal: 'Reversal',
    manual: 'Manual Journal Entry',
    fixed_asset: 'Fixed Asset',
    depreciation: 'Depreciation',
    asset_disposal: 'Asset Disposal',
    prepayment: 'Prepayment',
    prepayment_amortisation: 'Prepayment Amortisation',
    walk_in_sale: 'Walk-in Sale',
    month_end_close: 'Month-End Close'
};

/**
 * Derives a user-friendly origin label (e.g. "Scanned Receipt", "Manual Entry", "Bank Import")
 * from `sourceType`, `memo`, and `description`.
 */
function getSourceLabel(sourceType, memo = '', description = '') {
    const combined = `${memo || ''} ${description || ''}`;
    const isScanned = /\[Scanned Receipt\]/i.test(combined);
    const isManual = /\[Manual Entry\]/i.test(combined);

    if (sourceType === 'reversal') {
        if (isScanned) return 'Reversal (Scanned Receipt)';
        if (isManual) return 'Reversal (Manual Entry)';
        if (/Payment for /i.test(combined) || /Purchase:/i.test(combined)) return 'Reversal (Purchase)';
        return 'Reversal';
    }

    if (isScanned) return 'Scanned Receipt';
    if (isManual) return 'Manual Entry';

    if (sourceType && SOURCE_TYPE_LABELS[sourceType]) {
        return SOURCE_TYPE_LABELS[sourceType];
    }

    return sourceType ? String(sourceType).replace(/_/g, ' ') : 'System Entry';
}

module.exports = {
    formatPurchaseLabel,
    formatEntrySourceTag,
    getSourceLabel,
    resolvePurchaseDescriptions
};
