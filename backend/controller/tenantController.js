/**
 * ----------------------------------------------------------------------
 * Tenant Controller
 * ----------------------------------------------------------------------
 * Purpose: Manages the organization's or individual's workspace details.
 */

const prisma = require('../prisma');
const { asyncHandler } = require('../middleware/custommiddleware');
const { clearUserCache } = require('../middleware/authMiddleware');

/**
 * @desc    Get current tenant details and settings
 * @route   GET /api/tenant
 * @access  Private (Requires valid JWT with tenantId)
 */
const getTenantDetails = asyncHandler(async (req, res) => {
    const tenantId = req.user.tenantId; 

    const tenant = await prisma.tenant.findUnique({ where: { id: tenantId } });
    if (!tenant) {
        res.status(404);
        throw new Error('Tenant not found');
    }

    const settings = tenant.settings || {};
    const appConfig = { ...(settings.appConfig || {}) };
    const isOnboarded = Boolean(
        settings.onboarded === true ||
        appConfig.ll_onboarded === "1" ||
        appConfig.ll_onboarded === 1
    );

    let needsDbPersist = false;

    if (!appConfig.ll_co) {
        appConfig.ll_co = JSON.stringify({
            name: tenant.name,
            tagline: "",
            address: "",
            phone: tenant.contactPhone || "",
            email: tenant.contactEmail || "",
            pin: "1234",
            primaryColor: "#f6ae13",
            sidebarColor: "#0a0a0a",
            logo: tenant.logoUrl || ""
        });
        needsDbPersist = true;
    }

    if (settings.onboarded !== isOnboarded) {
        needsDbPersist = true;
    }

    let currentTenant = tenant;
    if (needsDbPersist) {
        currentTenant = await prisma.tenant.update({
            where: { id: tenantId },
            data: {
                settings: {
                    ...settings,
                    onboarded: isOnboarded,
                    appConfig
                }
            }
        });
    }

    if (appConfig.ll_co) {
        try {
            const co = typeof appConfig.ll_co === 'string' ? JSON.parse(appConfig.ll_co) : appConfig.ll_co;
            if (co && typeof co === 'object') {
                const updateFields = {};
                if (!currentTenant.contactEmail && co.email) updateFields.contactEmail = co.email;
                if (!currentTenant.contactPhone && co.phone) updateFields.contactPhone = co.phone;
                if (!currentTenant.logoUrl && co.logo) updateFields.logoUrl = co.logo;
                if (co.name && co.name !== "My Bakery" && co.name !== "BakeWealth Workspace" && currentTenant.name !== co.name) {
                    updateFields.name = co.name;
                }
                if (Object.keys(updateFields).length > 0) {
                    currentTenant = await prisma.tenant.update({
                        where: { id: tenantId },
                        data: updateFields
                    });
                }
            }
        } catch {
            // Non-fatal sync notice ignored
        }
    }

    const enrichedTenant = {
        ...currentTenant,
        settings: {
            ...settings,
            onboarded: isOnboarded,
            appConfig
        },
        isOnboarded
    };

    res.json(enrichedTenant);
});

/**
 * @desc    Update current tenant details (e.g. company name, address, settings)
 * @route   PUT /api/tenant
 * @access  Private (Requires valid JWT and likely 'owner' role)
 */
const updateTenantDetails = asyncHandler(async (req, res) => {
    const tenantId = req.user.tenantId;
    let { name, contactEmail, contactPhone, logoUrl, settings } = req.body;

    const existingTenant = await prisma.tenant.findUnique({ where: { id: tenantId } });
    if (!existingTenant) {
        res.status(404);
        throw new Error('Tenant not found');
    }

    let mergedSettings = existingTenant.settings || {};
    if (settings) {
        const existingConfig = (existingTenant.settings && existingTenant.settings.appConfig) || {};
        const incomingConfig = settings.appConfig || {};

        mergedSettings = {
            ...existingTenant.settings,
            ...settings,
            appConfig: {
                ...existingConfig,
                ...incomingConfig
            }
        };
    }

    // Keep appConfig.ll_co and top-level Tenant columns strictly synchronized and persistent
    if (mergedSettings.appConfig && mergedSettings.appConfig.ll_co) {
        try {
            const coObj = typeof mergedSettings.appConfig.ll_co === 'string'
                ? JSON.parse(mergedSettings.appConfig.ll_co)
                : mergedSettings.appConfig.ll_co;
            if (coObj && typeof coObj === 'object') {
                if (name && name !== existingTenant.name) {
                    coObj.name = name;
                } else if ((!name || name === existingTenant.name) && coObj.name && coObj.name !== "My Bakery" && coObj.name !== "BakeWealth Workspace") {
                    name = coObj.name;
                }

                if (contactEmail) coObj.email = contactEmail;
                else if (coObj.email) contactEmail = coObj.email;

                if (contactPhone) coObj.phone = contactPhone;
                else if (coObj.phone) contactPhone = coObj.phone;

                if (logoUrl) coObj.logo = logoUrl;
                else if (coObj.logo) logoUrl = coObj.logo;

                mergedSettings.appConfig.ll_co = JSON.stringify(coObj);
            }
        } catch {
            // Malformed JSON parse notice ignored
        }
    } else {
        // If appConfig.ll_co does not exist yet, initialize it persistently
        mergedSettings.appConfig = mergedSettings.appConfig || {};
        mergedSettings.appConfig.ll_co = JSON.stringify({
            name: name || existingTenant.name,
            tagline: "",
            address: "",
            phone: contactPhone || existingTenant.contactPhone || "",
            email: contactEmail || existingTenant.contactEmail || "",
            pin: "1234",
            primaryColor: "#f6ae13",
            sidebarColor: "#0a0a0a",
            logo: logoUrl || existingTenant.logoUrl || ""
        });
    }

    const updatedTenant = await prisma.tenant.update({
        where: { id: tenantId },
        data: {
            name: name !== undefined ? name : existingTenant.name,
            contactEmail: contactEmail !== undefined ? contactEmail : existingTenant.contactEmail,
            contactPhone: contactPhone !== undefined ? contactPhone : existingTenant.contactPhone,
            logoUrl: logoUrl !== undefined ? logoUrl : existingTenant.logoUrl,
            settings: mergedSettings
        }
    });

    const isOnboarded = Boolean(
        updatedTenant.settings?.onboarded === true ||
        updatedTenant.settings?.appConfig?.ll_onboarded === "1" ||
        updatedTenant.settings?.appConfig?.ll_onboarded === 1
    );

    res.json({
        ...updatedTenant,
        isOnboarded
    });
});

/**
 * @desc    Clear all tenant data directly from the database (Danger zone reset)
 * @route   DELETE /api/tenant/data
 * @access  Private (Owner only)
 */
const clearAllTenantData = asyncHandler(async (req, res) => {
    const tenantId = req.user.tenantId;

    await prisma.$transaction(async (tx) => {
        // 1. Unlink purchases before deleting inventory items
        await tx.purchase.updateMany({
            where: { tenantId, itemId: { not: null } },
            data: { itemId: null }
        });

        // 2. Delete purchases
        await tx.purchase.deleteMany({ where: { tenantId } });

        // 3. Delete inventory history
        await tx.inventoryHistory.deleteMany({ where: { tenantId } });

        // 4. Delete recipe ingredients
        await tx.recipeIngredient.deleteMany({
            where: { recipe: { tenantId } }
        });

        // 5. Delete order payments & order items & invoices
        await tx.orderPayment.deleteMany({
            where: { order: { tenantId } }
        });
        await tx.orderItem.deleteMany({
            where: { order: { tenantId } }
        });
        await tx.invoice.deleteMany({ where: { tenantId } });

        // 6. Delete orders
        await tx.order.deleteMany({ where: { tenantId } });

        // 7. Delete recipes
        await tx.recipe.deleteMany({ where: { tenantId } });

        // 8a. Unlink opening stock items referencing inventory items
        await tx.openingStock.updateMany({
            where: { tenantId, itemId: { not: null } },
            data: { itemId: null }
        });

        // 8b. Delete opening stock
        await tx.openingStock.deleteMany({ where: { tenantId } });

        // 8c. Delete inventory items
        await tx.inventoryItem.deleteMany({ where: { tenantId } });

        // 9. Delete expenses and transactions
        await tx.expense.deleteMany({ where: { tenantId } });
        await tx.transaction.deleteMany({ where: { tenantId } });

        // 10. Delete packaging and decorations
        await tx.packaging.deleteMany({ where: { tenantId } });
        await tx.decoration.deleteMany({ where: { tenantId } });

        // 11. Delete clients
        await tx.client.deleteMany({ where: { tenantId } });

        // 12. Reset tenant settings in database to empty configs
        const tenant = await tx.tenant.findUnique({ where: { id: tenantId } });
        const existingSettings = (tenant && tenant.settings) || {};
        await tx.tenant.update({
            where: { id: tenantId },
            data: {
                settings: {
                    ...existingSettings,
                    appConfig: {}
                }
            }
        });
    }, { maxWait: 10000, timeout: 45000 });

        res.json({ message: 'All tenant data cleared successfully from database' });
});

/**
 * @desc    Get complete tenant bootstrap data in a single optimized database query
 * @route   GET /api/tenant/bootstrap
 * @access  Private
 */
const getTenantBootstrap = asyncHandler(async (req, res) => {
    const tenantId = req.user.tenantId;

    // Run queries in 2 safe concurrent batches to balance pool socket usage and halve roundtrip latency
    const tenant = await prisma.tenant.findUnique({ where: { id: tenantId } });
    if (!tenant) {
        res.status(404);
        throw new Error('Tenant not found');
    }

    const [inventory, openingStock, recipes, orders] = await Promise.all([
        prisma.inventoryItem.findMany({ where: { tenantId }, orderBy: [{ category: 'asc' }, { name: 'asc' }] }),
        prisma.openingStock.findMany({ where: { tenantId }, orderBy: { name: 'asc' } }),
        prisma.recipe.findMany({ where: { tenantId }, include: { ingredients: true } }),
        prisma.order.findMany({
            where: { tenantId },
            include: { client: { select: { name: true, phone: true } } },
            orderBy: { orderDate: 'desc' },
            take: 500
        })
    ]);

    const [expenses, purchases, invoices, transactions, clients] = await Promise.all([
        prisma.expense.findMany({ where: { tenantId }, orderBy: { date: 'desc' }, take: 500 }),
        prisma.purchase.findMany({ where: { tenantId }, orderBy: { date: 'desc' }, take: 500 }),
        prisma.invoice.findMany({ where: { tenantId }, orderBy: { createdAt: 'desc' }, take: 500 }),
        prisma.transaction.findMany({ where: { tenantId }, orderBy: { date: 'desc' }, take: 500 }),
        prisma.client.findMany({ where: { tenantId }, include: { _count: { select: { orders: true } } }, orderBy: { name: 'asc' }, take: 1000 })
    ]);


    const settings = tenant.settings || {};
    const appConfig = { ...(settings.appConfig || {}) };
    const isOnboarded = Boolean(
        settings.onboarded === true ||
        appConfig.ll_onboarded === "1" ||
        appConfig.ll_onboarded === 1
    );

    let needsDbPersist = false;
    if (!appConfig.ll_co) {
        appConfig.ll_co = JSON.stringify({
            name: tenant.name,
            tagline: "",
            address: "",
            phone: tenant.contactPhone || "",
            email: tenant.contactEmail || "",
            pin: "1234",
            primaryColor: "#f6ae13",
            sidebarColor: "#0a0a0a",
            logo: tenant.logoUrl || ""
        });
        needsDbPersist = true;
    }

    if (settings.onboarded !== isOnboarded) {
        needsDbPersist = true;
    }

    let currentTenant = tenant;
    if (needsDbPersist) {
        currentTenant = await prisma.tenant.update({
            where: { id: tenantId },
            data: {
                settings: {
                    ...settings,
                    onboarded: isOnboarded,
                    appConfig
                }
            }
        });
    }

    if (appConfig.ll_co) {
        try {
            const co = typeof appConfig.ll_co === 'string' ? JSON.parse(appConfig.ll_co) : appConfig.ll_co;
            if (co && typeof co === 'object') {
                const updateFields = {};
                if (!currentTenant.contactEmail && co.email) updateFields.contactEmail = co.email;
                if (!currentTenant.contactPhone && co.phone) updateFields.contactPhone = co.phone;
                if (!currentTenant.logoUrl && co.logo) updateFields.logoUrl = co.logo;
                if (co.name && co.name !== "My Bakery" && co.name !== "BakeWealth Workspace" && currentTenant.name !== co.name) {
                    updateFields.name = co.name;
                }
                if (Object.keys(updateFields).length > 0) {
                    currentTenant = await prisma.tenant.update({
                        where: { id: tenantId },
                        data: updateFields
                    });
                }
            }
        } catch {
            // Non-fatal sync notice ignored
        }
    }

    const enrichedTenant = {
        ...currentTenant,
        settings: {
            ...settings,
            onboarded: isOnboarded,
            appConfig
        },
        isOnboarded
    };

    res.json({
        tenant: enrichedTenant,
        isOnboarded,
        inventory,
        openingStock,
        recipes,
        orders,
        expenses,
        purchases,
        invoices,
        transactions,
        clients
    });
});

const DEFAULT_MULTS = {
    "4-round": 0.5, "4-square": 0.6, "4-sheet": 0.8,
    "5-round": 0.7, "5-square": 0.85, "5-sheet": 0.9,
    "6-round": 1.0, "6-square": 1.2, "6-sheet": 1.3,
    "7-round": 1.4, "7-square": 1.65, "7-sheet": 1.7,
    "8-round": 1.8, "8-square": 2.15, "8-sheet": 2.2,
    "9-round": 2.3, "9-square": 2.75, "9-sheet": 2.8,
    "10-round": 2.8, "10-square": 3.35, "10-sheet": 3.4,
    "12-round": 4.0, "12-square": 4.8, "12-sheet": 4.9,
    "14-round": 5.5, "14-square": 6.6, "14-sheet": 6.7
};

const DEFAULT_RECURRING_COSTS = [
    { id: 'cost-rent', name: 'Rent and occupancy', amount: 350000, productionPct: 70, basis: 'Floor area (70% kitchen / 30% front)' },
    { id: 'cost-power', name: 'Electricity and gas', amount: 150000, productionPct: 80, basis: 'Ovens, chillers & provers load' },
    { id: 'cost-water', name: 'Water', amount: 25000, productionPct: 100, basis: 'Baking & kitchen sanitization' },
    { id: 'cost-kitchen-wages', name: 'Baker and kitchen wages', amount: 250000, productionPct: 100, basis: 'Direct kitchen baking labor' },
    { id: 'cost-office-wages', name: 'Office and sales wages', amount: 100000, productionPct: 0, basis: 'Admin & sales compensation' },
    { id: 'cost-equip-deprec', name: 'Equipment depreciation', amount: 50000, productionPct: 100, basis: 'Production machines & ovens (5060)' },
    { id: 'cost-office-deprec', name: 'Office and computer depreciation', amount: 15000, productionPct: 0, basis: 'Admin PC & POS tablets (6400)' },
    { id: 'cost-transport', name: 'Transport and logistics', amount: 40000, productionPct: 0, basis: 'Administrative errands & travel' }
];

const DEFAULT_MARGINS = {
    profitPct: 50,
    overheadPct: 27,
    accessoryPct: 10,
    miscPct: 5,
    monthlyOverhead: 900000,
    annualProductionHours: 1800,
    ordersPerMonth: 20,
    hourlyRate: 6000,
    perOrderRate: 45000,
    recurringCosts: DEFAULT_RECURRING_COSTS
};

/**
 * @desc    Get pricing settings (size multipliers & profit/overhead margins) for the tenant
 * @route   GET /api/tenant/pricing
 * @access  Private
 */
const getTenantPricing = asyncHandler(async (req, res) => {
    const tenantId = req.user.tenantId;

    const tenant = await prisma.tenant.findUnique({ where: { id: tenantId } });
    if (!tenant) {
        res.status(404);
        throw new Error('Tenant not found');
    }

    const settings = tenant.settings || {};
    const pricing = settings.pricing || {};
    const appConfig = settings.appConfig || {};

    let multipliers = pricing.multipliers;
    if (!multipliers && appConfig.ll_multipliers) {
        try {
            multipliers = typeof appConfig.ll_multipliers === 'string'
                ? JSON.parse(appConfig.ll_multipliers)
                : appConfig.ll_multipliers;
        } catch {
            multipliers = DEFAULT_MULTS;
        }
    }
    if (!multipliers || typeof multipliers !== 'object') {
        multipliers = DEFAULT_MULTS;
    }

    const profitPct = pricing.profitPct !== undefined
        ? Number(pricing.profitPct)
        : (appConfig.ll_setting_profitPct !== undefined ? Number(appConfig.ll_setting_profitPct) : DEFAULT_MARGINS.profitPct);

    const overheadPct = pricing.overheadPct !== undefined
        ? Number(pricing.overheadPct)
        : (appConfig.ll_setting_overheadPct !== undefined ? Number(appConfig.ll_setting_overheadPct) : DEFAULT_MARGINS.overheadPct);

    const accessoryPct = pricing.accessoryPct !== undefined
        ? Number(pricing.accessoryPct)
        : (appConfig.ll_setting_accessoryPct !== undefined ? Number(appConfig.ll_setting_accessoryPct) : DEFAULT_MARGINS.accessoryPct);

    const miscPct = pricing.miscPct !== undefined
        ? Number(pricing.miscPct)
        : (appConfig.ll_setting_miscPct !== undefined ? Number(appConfig.ll_setting_miscPct) : DEFAULT_MARGINS.miscPct);

    const monthlyOverhead = pricing.monthlyOverhead !== undefined
        ? Number(pricing.monthlyOverhead)
        : (appConfig.ll_setting_monthlyOverhead !== undefined ? Number(appConfig.ll_setting_monthlyOverhead) : DEFAULT_MARGINS.monthlyOverhead);

    const annualProductionHours = pricing.annualProductionHours !== undefined
        ? Number(pricing.annualProductionHours)
        : (appConfig.ll_setting_annualProductionHours !== undefined ? Number(appConfig.ll_setting_annualProductionHours) : DEFAULT_MARGINS.annualProductionHours);

    const ordersPerMonth = pricing.ordersPerMonth !== undefined
        ? Number(pricing.ordersPerMonth)
        : (appConfig.ll_setting_ordersPerMonth !== undefined ? Number(appConfig.ll_setting_ordersPerMonth) : DEFAULT_MARGINS.ordersPerMonth);

    const derivedHourly = Math.round((monthlyOverhead * 12) / Math.max(1, annualProductionHours));
    const derivedPerOrder = Math.round(monthlyOverhead / Math.max(1, ordersPerMonth));

    const hourlyRate = pricing.hourlyRate !== undefined
        ? Number(pricing.hourlyRate)
        : (appConfig.ll_setting_hourlyRate !== undefined ? Number(appConfig.ll_setting_hourlyRate) : derivedHourly);

    const perOrderRate = pricing.perOrderRate !== undefined
        ? Number(pricing.perOrderRate)
        : (appConfig.ll_setting_perOrderRate !== undefined ? Number(appConfig.ll_setting_perOrderRate) : derivedPerOrder);

    const recurringCosts = pricing.recurringCosts !== undefined
        ? pricing.recurringCosts
        : (appConfig.ll_setting_recurringCosts !== undefined ? (typeof appConfig.ll_setting_recurringCosts === 'string' ? JSON.parse(appConfig.ll_setting_recurringCosts) : appConfig.ll_setting_recurringCosts) : DEFAULT_MARGINS.recurringCosts);

    res.json({
        multipliers,
        profitPct,
        overheadPct,
        accessoryPct,
        miscPct,
        monthlyOverhead,
        annualProductionHours,
        ordersPerMonth,
        hourlyRate,
        perOrderRate,
        recurringCosts
    });
});

/**
 * @desc    Update pricing settings (multipliers & margins) in PostgreSQL
 * @route   PUT /api/tenant/pricing
 * @access  Private (Owner only)
 */
const updateTenantPricing = asyncHandler(async (req, res) => {
    const tenantId = req.user.tenantId;
    const { multipliers, profitPct, overheadPct, accessoryPct, miscPct, monthlyOverhead, annualProductionHours, ordersPerMonth, hourlyRate, perOrderRate, recurringCosts } = req.body;

    const existingTenant = await prisma.tenant.findUnique({ where: { id: tenantId } });
    if (!existingTenant) {
        res.status(404);
        throw new Error('Tenant not found');
    }

    const currentSettings = existingTenant.settings || {};
    const currentPricing = currentSettings.pricing || {};
    const currentAppConfig = currentSettings.appConfig || {};

    const updatedMultipliers = multipliers !== undefined
        ? multipliers
        : (currentPricing.multipliers || DEFAULT_MULTS);

    const updatedProfitPct = profitPct !== undefined ? Number(profitPct) : (currentPricing.profitPct !== undefined ? Number(currentPricing.profitPct) : DEFAULT_MARGINS.profitPct);
    const updatedOverheadPct = overheadPct !== undefined ? Number(overheadPct) : (currentPricing.overheadPct !== undefined ? Number(currentPricing.overheadPct) : DEFAULT_MARGINS.overheadPct);
    const updatedAccessoryPct = accessoryPct !== undefined ? Number(accessoryPct) : (currentPricing.accessoryPct !== undefined ? Number(currentPricing.accessoryPct) : DEFAULT_MARGINS.accessoryPct);
    const updatedMiscPct = miscPct !== undefined ? Number(miscPct) : (currentPricing.miscPct !== undefined ? Number(currentPricing.miscPct) : DEFAULT_MARGINS.miscPct);

    const updatedMonthlyOverhead = monthlyOverhead !== undefined ? Number(monthlyOverhead) : (currentPricing.monthlyOverhead !== undefined ? Number(currentPricing.monthlyOverhead) : DEFAULT_MARGINS.monthlyOverhead);
    const updatedAnnualProductionHours = annualProductionHours !== undefined ? Number(annualProductionHours) : (currentPricing.annualProductionHours !== undefined ? Number(currentPricing.annualProductionHours) : DEFAULT_MARGINS.annualProductionHours);
    const updatedOrdersPerMonth = ordersPerMonth !== undefined ? Number(ordersPerMonth) : (currentPricing.ordersPerMonth !== undefined ? Number(currentPricing.ordersPerMonth) : DEFAULT_MARGINS.ordersPerMonth);

    const calcHourly = Math.round((updatedMonthlyOverhead * 12) / Math.max(1, updatedAnnualProductionHours));
    const calcPerOrder = Math.round(updatedMonthlyOverhead / Math.max(1, updatedOrdersPerMonth));

    const updatedHourlyRate = hourlyRate !== undefined ? Number(hourlyRate) : (currentPricing.hourlyRate !== undefined ? Number(currentPricing.hourlyRate) : calcHourly);
    const updatedPerOrderRate = perOrderRate !== undefined ? Number(perOrderRate) : (currentPricing.perOrderRate !== undefined ? Number(currentPricing.perOrderRate) : calcPerOrder);
    const updatedRecurringCosts = recurringCosts !== undefined ? recurringCosts : (currentPricing.recurringCosts !== undefined ? currentPricing.recurringCosts : DEFAULT_MARGINS.recurringCosts);

    const newPricing = {
        multipliers: updatedMultipliers,
        profitPct: updatedProfitPct,
        overheadPct: updatedOverheadPct,
        accessoryPct: updatedAccessoryPct,
        miscPct: updatedMiscPct,
        monthlyOverhead: updatedMonthlyOverhead,
        annualProductionHours: updatedAnnualProductionHours,
        ordersPerMonth: updatedOrdersPerMonth,
        hourlyRate: updatedHourlyRate,
        perOrderRate: updatedPerOrderRate,
        recurringCosts: updatedRecurringCosts
    };

    const newAppConfig = {
        ...currentAppConfig,
        ll_multipliers: updatedMultipliers,
        ll_setting_profitPct: updatedProfitPct,
        ll_setting_overheadPct: updatedOverheadPct,
        ll_setting_accessoryPct: updatedAccessoryPct,
        ll_setting_miscPct: updatedMiscPct,
        ll_setting_monthlyOverhead: updatedMonthlyOverhead,
        ll_setting_annualProductionHours: updatedAnnualProductionHours,
        ll_setting_ordersPerMonth: updatedOrdersPerMonth,
        ll_setting_hourlyRate: updatedHourlyRate,
        ll_setting_perOrderRate: updatedPerOrderRate,
        ll_setting_recurringCosts: updatedRecurringCosts
    };

    const mergedSettings = {
        ...currentSettings,
        pricing: newPricing,
        appConfig: newAppConfig
    };

    await prisma.tenant.update({
        where: { id: tenantId },
        data: { settings: mergedSettings }
    });

    res.json(newPricing);
});

/**
 * @desc    Reset pricing settings to defaults in PostgreSQL
 * @route   POST /api/tenant/pricing/reset
 * @access  Private (Owner only)
 */
const resetTenantPricing = asyncHandler(async (req, res) => {
    const tenantId = req.user.tenantId;

    const existingTenant = await prisma.tenant.findUnique({ where: { id: tenantId } });
    if (!existingTenant) {
        res.status(404);
        throw new Error('Tenant not found');
    }

    const currentSettings = existingTenant.settings || {};
    const currentAppConfig = currentSettings.appConfig || {};

    const defaultPricing = {
        multipliers: DEFAULT_MULTS,
        ...DEFAULT_MARGINS
    };

    const newAppConfig = {
        ...currentAppConfig,
        ll_multipliers: DEFAULT_MULTS,
        ll_setting_profitPct: DEFAULT_MARGINS.profitPct,
        ll_setting_overheadPct: DEFAULT_MARGINS.overheadPct,
        ll_setting_accessoryPct: DEFAULT_MARGINS.accessoryPct,
        ll_setting_miscPct: DEFAULT_MARGINS.miscPct,
        ll_setting_monthlyOverhead: DEFAULT_MARGINS.monthlyOverhead,
        ll_setting_annualProductionHours: DEFAULT_MARGINS.annualProductionHours,
        ll_setting_ordersPerMonth: DEFAULT_MARGINS.ordersPerMonth,
        ll_setting_hourlyRate: DEFAULT_MARGINS.hourlyRate,
        ll_setting_perOrderRate: DEFAULT_MARGINS.perOrderRate,
        ll_setting_recurringCosts: DEFAULT_MARGINS.recurringCosts
    };

    const mergedSettings = {
        ...currentSettings,
        pricing: defaultPricing,
        appConfig: newAppConfig
    };

    await prisma.tenant.update({
        where: { id: tenantId },
        data: { settings: mergedSettings }
    });

    res.json(defaultPricing);
});

/**
 * @desc    Permanently delete tenant account and ALL associated records from database
 * @route   DELETE /api/tenant/account
 * @access  Private (Owner only)
 */
const deleteTenantAccount = asyncHandler(async (req, res) => {
    const tenantId = req.user.tenantId;

    if (!tenantId) {
        res.status(400);
        throw new Error('Tenant ID not found on user');
    }

    const tenant = await prisma.tenant.findUnique({
        where: { id: tenantId }
    });

    if (!tenant) {
        res.status(404);
        throw new Error('Tenant not found');
    }

    await prisma.$transaction(async (tx) => {
        // 1. Delete payments & dependent payment records
        const tenantPayments = await tx.payment.findMany({
            where: { tenantId },
            select: { id: true }
        });
        const paymentIds = tenantPayments.map(p => p.id);

        if (paymentIds.length > 0) {
            await tx.paymentAuditEvent.deleteMany({
                where: { paymentId: { in: paymentIds } }
            });
            await tx.paymentRefund.deleteMany({
                where: { paymentId: { in: paymentIds } }
            });
            await tx.paymentAttempt.deleteMany({
                where: { paymentId: { in: paymentIds } }
            });
            await tx.payment.deleteMany({
                where: { id: { in: paymentIds } }
            });
        }

        // 2. Unlink purchases before deleting inventory items
        await tx.purchase.updateMany({
            where: { tenantId, itemId: { not: null } },
            data: { itemId: null }
        });

        // 3. Delete purchases
        await tx.purchase.deleteMany({ where: { tenantId } });

        // 4. Delete inventory history
        await tx.inventoryHistory.deleteMany({ where: { tenantId } });

        // 5. Delete recipe ingredients
        await tx.recipeIngredient.deleteMany({
            where: { recipe: { tenantId } }
        });

        // 6. Delete invoices first (which reference orders)
        await tx.invoice.deleteMany({ where: { tenantId } });

        // 7. Delete order payments & order items
        await tx.orderPayment.deleteMany({
            where: { order: { tenantId } }
        });
        await tx.orderItem.deleteMany({
            where: { order: { tenantId } }
        });

        // 8. Delete orders
        await tx.order.deleteMany({ where: { tenantId } });

        // 9. Delete recipes
        await tx.recipe.deleteMany({ where: { tenantId } });

        // 10a. Unlink opening stock items referencing inventory items
        await tx.openingStock.updateMany({
            where: { tenantId, itemId: { not: null } },
            data: { itemId: null }
        });

        // 10b. Delete opening stock
        await tx.openingStock.deleteMany({ where: { tenantId } });

        // 11. Delete packaging and decorations
        await tx.packaging.deleteMany({ where: { tenantId } });
        await tx.decoration.deleteMany({ where: { tenantId } });

        // 12. Delete expenses, transactions, and token transactions
        await tx.expense.deleteMany({ where: { tenantId } });
        await tx.transaction.deleteMany({ where: { tenantId } });
        await tx.tokenTransaction.deleteMany({ where: { tenantId } });

        // 13. Delete inventory items
        await tx.inventoryItem.deleteMany({ where: { tenantId } });

        // 14. Delete clients
        await tx.client.deleteMany({ where: { tenantId } });

        // 15. Delete users belonging to this tenant
        await tx.user.deleteMany({ where: { tenantId } });

        // 16. Finally, permanently delete the Tenant record itself
        await tx.tenant.delete({ where: { id: tenantId } });
    }, { maxWait: 15000, timeout: 60000 });

    // Invalidate user cache
    if (req.user && req.user.id) {
        clearUserCache(req.user.id);
    }

    res.json({
        success: true,
        message: 'Tenant account and all associated data permanently deleted from database'
    });
});

/**
 * @desc    Mark onboarding as completed for current tenant
 * @route   POST /api/tenant/complete-onboarding
 * @access  Private
 */
const completeOnboarding = asyncHandler(async (req, res) => {
    const tenantId = req.user.tenantId;

    const existingTenant = await prisma.tenant.findUnique({ where: { id: tenantId } });
    if (!existingTenant) {
        res.status(404);
        throw new Error('Tenant not found');
    }

    const currentSettings = existingTenant.settings || {};
    const currentAppConfig = { ...(currentSettings.appConfig || {}) };

    if (!currentAppConfig.ll_co) {
        currentAppConfig.ll_co = JSON.stringify({
            name: existingTenant.name,
            tagline: "",
            address: "",
            phone: existingTenant.contactPhone || "",
            email: existingTenant.contactEmail || "",
            pin: "1234",
            primaryColor: "#f6ae13",
            sidebarColor: "#0a0a0a",
            logo: existingTenant.logoUrl || ""
        });
    }

    currentAppConfig.ll_onboarded = "1";

    const updatedTenant = await prisma.tenant.update({
        where: { id: tenantId },
        data: {
            settings: {
                ...currentSettings,
                onboarded: true,
                appConfig: currentAppConfig
            }
        }
    });

    res.json({
        success: true,
        isOnboarded: true,
        message: 'Onboarding completed successfully',
        tenant: updatedTenant
    });
});

/**
 * @desc    Get onboarding status for current tenant
 * @route   GET /api/tenant/onboarding-status
 * @access  Private
 */
const getOnboardingStatus = asyncHandler(async (req, res) => {
    const tenantId = req.user.tenantId;

    const tenant = await prisma.tenant.findUnique({
        where: { id: tenantId },
        select: { id: true, name: true, settings: true }
    });
    if (!tenant) {
        res.status(404);
        throw new Error('Tenant not found');
    }

    const isOnboarded = Boolean(
        tenant.settings?.onboarded === true ||
        tenant.settings?.appConfig?.ll_onboarded === "1" ||
        tenant.settings?.appConfig?.ll_onboarded === 1
    );

    res.json({
        tenantId,
        name: tenant.name,
        isOnboarded
    });
});

module.exports = {
    getTenantDetails,
    updateTenantDetails,
    clearAllTenantData,
    deleteTenantAccount,
    getTenantBootstrap,
    getTenantPricing,
    updateTenantPricing,
    resetTenantPricing,
    completeOnboarding,
    getOnboardingStatus
};


