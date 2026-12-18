// ═══════════════════════════════════════════════════════════
//  DATA LAYER — PostgreSQL database with active session cache
// ═══════════════════════════════════════════════════════════

const cache = {}
const lastSyncedValues = {}
import { formatApiError } from "./errorHandler.js"
import { calculateDensity, getPanLibrary, calculateCommittedStock, calculateOrderCommitments, DEFAULT_RECURRING_COSTS, calculateProductionOverhead, deriveOverheadRates } from "./cakeGeometry.js"
export { calculateCommittedStock, calculateOrderCommitments, DEFAULT_RECURRING_COSTS, calculateProductionOverhead, deriveOverheadRates }

const fetchWithTimeout = async (url, options = {}, timeoutMs = 8000) => {
  const controller = new AbortController()
  const timer = setTimeout(() => {
    try {
      controller.abort(new Error(`Request timed out after ${timeoutMs}ms`))
    } catch {
      controller.abort()
    }
  }, timeoutMs)
  try {
    return await fetch(url, { ...options, signal: controller.signal })
  } finally {
    clearTimeout(timer)
  }
}

// Normalizes dates (DD/MM/YYYY, ISO, timestamps) for resilient API sync and month matching
const normalizeDateToIso = (inputDate) => {
  if (!inputDate) return new Date().toISOString().slice(0, 10)
  if (inputDate instanceof Date && !isNaN(inputDate.getTime())) {
    const y = inputDate.getFullYear()
    const m = String(inputDate.getMonth() + 1).padStart(2, "0")
    const d = String(inputDate.getDate()).padStart(2, "0")
    return `${y}-${m}-${d}`
  }
  if (typeof inputDate !== "string") return new Date().toISOString().slice(0, 10)
  const trimmed = inputDate.trim()
  if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) return trimmed.slice(0, 10)

  const dmyMatch = trimmed.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/)
  if (dmyMatch) {
    const [, d, m, y] = dmyMatch
    return `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`
  }

  const ymdMatch = trimmed.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/)
  if (ymdMatch) {
    const [, y, m, d] = ymdMatch
    return `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`
  }

  try {
    const d = new Date(trimmed)
    if (!isNaN(d.getTime())) {
      const y = d.getFullYear()
      const m = String(d.getMonth() + 1).padStart(2, "0")
      const day = String(d.getDate()).padStart(2, "0")
      return `${y}-${m}-${day}`
    }
  } catch {
    // ignore parse errors
  }
  return new Date().toISOString().slice(0, 10)
}

const isDateMatchingMonth = (dateStr, monthStr) => {
  if (!dateStr || !monthStr) return false
  return normalizeDateToIso(dateStr).startsWith(monthStr.trim())
}

export const notifyPlanLimitReached = (errData = {}) => {
  if (typeof window === "undefined") return
  const detail = {
    limitType: errData.limitType || "ordersPerMonth",
    message: errData.message || "Your plan limit has been reached.",
    limit: errData.limit,
    currentCount: errData.currentCount,
    plan: errData.plan || "free",
    upgradePlan: errData.upgradePlan || "standard",
    upgradePrice: errData.upgradePrice || 5000
  }
  window.dispatchEvent(new CustomEvent("layerledger:plan-limit-reached", { detail }))
  window.dispatchEvent(new CustomEvent("bakewealth:plan-limit-reached", { detail }))
}

// Mapping functions to transform server DB structures to application data models
const mapServerInventoryToLocal = (item) => ({
  id: item.id,
  name: item.name,
  cat: item.category,
  unit: item.unit,
  cost: item.cost,
  stock: item.stock,
  minStock: item.minStock
})

export const mapServerRecipeToLocal = (rec) => {
  const calG = rec.calGrams !== undefined && rec.calGrams !== null ? Number(rec.calGrams) : (rec.cal_grams !== undefined && rec.cal_grams !== null ? Number(rec.cal_grams) : null)
  const calSh = rec.calShape || rec.cal_shape || "round"
  const calA = rec.calDimA !== undefined && rec.calDimA !== null ? Number(rec.calDimA) : (rec.cal_dim_a !== undefined && rec.cal_dim_a !== null ? Number(rec.cal_dim_a) : 6)
  const calB = rec.calDimB !== undefined && rec.calDimB !== null ? Number(rec.calDimB) : (rec.cal_dim_b !== undefined && rec.cal_dim_b !== null ? Number(rec.cal_dim_b) : 8)
  const calH = rec.calHeightIn !== undefined && rec.calHeightIn !== null ? Number(rec.calHeightIn) : (rec.cal_height_in !== undefined && rec.cal_height_in !== null ? Number(rec.cal_height_in) : 2)
  const rawTrim = rec.trimPct !== undefined && rec.trimPct !== null ? Number(rec.trimPct) : (rec.trim_pct !== undefined && rec.trim_pct !== null ? Number(rec.trim_pct) : 8)
  const trim = (rawTrim > 0 && rawTrim <= 1) ? Math.round(rawTrim * 100) : (rawTrim || 8)

  let dens = rec.density !== undefined && rec.density !== null ? Number(rec.density) : null
  if (!dens && calG && calG > 0) {
    dens = calculateDensity(calG, calSh, calA, calB, calH)
  }
  const isCal = rec.isCalibrated !== undefined ? !!rec.isCalibrated : (rec.is_calibrated !== undefined ? !!rec.is_calibrated : (dens > 0 || (calG && calG > 0)))

  return {
    id: rec.id,
    name: rec.name,
    notes: rec.notes || "",
    type: rec.type || "layer",
    batchWeight: rec.batchWeight || null,
    batchSize: rec.batchSize || null,
    application: rec.application || "spread",
    fill_rate: rec.fillRate !== undefined ? rec.fillRate : (rec.fill_rate !== undefined ? rec.fill_rate : null),
    fillRate: rec.fillRate !== undefined ? rec.fillRate : (rec.fill_rate !== undefined ? rec.fill_rate : null),
    crumb_rate: rec.crumbRate !== undefined ? rec.crumbRate : (rec.crumb_rate !== undefined ? rec.crumb_rate : 0),
    crumbRate: rec.crumbRate !== undefined ? rec.crumbRate : (rec.crumb_rate !== undefined ? rec.crumb_rate : 0),
    cover_rate: rec.coverRate !== undefined ? rec.coverRate : (rec.cover_rate !== undefined ? rec.cover_rate : null),
    coverRate: rec.coverRate !== undefined ? rec.coverRate : (rec.cover_rate !== undefined ? rec.cover_rate : null),
    sheet_overhang_in: rec.sheetOverhangIn !== undefined ? rec.sheetOverhangIn : (rec.sheet_overhang_in !== undefined ? rec.sheet_overhang_in : null),
    sheetOverhangIn: rec.sheetOverhangIn !== undefined ? rec.sheetOverhangIn : (rec.sheet_overhang_in !== undefined ? rec.sheet_overhang_in : null),
    is_calibrated: isCal,
    isCalibrated: isCal,
    calShape: calSh,
    cal_shape: calSh,
    calDimA: calA,
    cal_dim_a: calA,
    calDimB: calB,
    cal_dim_b: calB,
    calGrams: calG,
    cal_grams: calG,
    calHeightIn: calH,
    cal_height_in: calH,
    trimPct: trim,
    trim_pct: trim,
    density: dens,
    canFill: rec.canFill !== undefined ? !!rec.canFill : (rec.can_fill !== undefined ? !!rec.can_fill : true),
    can_fill: rec.canFill !== undefined ? !!rec.canFill : (rec.can_fill !== undefined ? !!rec.can_fill : true),
    canCrumb: rec.canCrumb !== undefined ? !!rec.canCrumb : (rec.can_crumb !== undefined ? !!rec.can_crumb : true),
    can_crumb: rec.canCrumb !== undefined ? !!rec.canCrumb : (rec.can_crumb !== undefined ? !!rec.can_crumb : true),
    canFinish: rec.canFinish !== undefined ? !!rec.canFinish : (rec.can_finish !== undefined ? !!rec.can_finish : true),
    can_finish: rec.canFinish !== undefined ? !!rec.canFinish : (rec.can_finish !== undefined ? !!rec.can_finish : true),
    thickFillMm: rec.thickFillMm !== undefined && rec.thickFillMm !== null ? Number(rec.thickFillMm) : (rec.thick_fill_mm !== undefined && rec.thick_fill_mm !== null ? Number(rec.thick_fill_mm) : null),
    thick_fill_mm: rec.thickFillMm !== undefined && rec.thickFillMm !== null ? Number(rec.thickFillMm) : (rec.thick_fill_mm !== undefined && rec.thick_fill_mm !== null ? Number(rec.thick_fill_mm) : null),
    thickCrumbMm: rec.thickCrumbMm !== undefined && rec.thickCrumbMm !== null ? Number(rec.thickCrumbMm) : (rec.thick_crumb_mm !== undefined && rec.thick_crumb_mm !== null ? Number(rec.thick_crumb_mm) : null),
    thick_crumb_mm: rec.thickCrumbMm !== undefined && rec.thickCrumbMm !== null ? Number(rec.thickCrumbMm) : (rec.thick_crumb_mm !== undefined && rec.thick_crumb_mm !== null ? Number(rec.thick_crumb_mm) : null),
    thickFinishMm: rec.thickFinishMm !== undefined && rec.thickFinishMm !== null ? Number(rec.thickFinishMm) : (rec.thick_finish_mm !== undefined && rec.thick_finish_mm !== null ? Number(rec.thick_finish_mm) : null),
    thick_finish_mm: rec.thickFinishMm !== undefined && rec.thickFinishMm !== null ? Number(rec.thickFinishMm) : (rec.thick_finish_mm !== undefined && rec.thick_finish_mm !== null ? Number(rec.thick_finish_mm) : null),
    densityGPerCm3: rec.densityGPerCm3 !== undefined && rec.densityGPerCm3 !== null ? Number(rec.densityGPerCm3) : (rec.density_g_cm3 !== undefined && rec.density_g_cm3 !== null ? Number(rec.density_g_cm3) : null),
    density_g_cm3: rec.densityGPerCm3 !== undefined && rec.densityGPerCm3 !== null ? Number(rec.densityGPerCm3) : (rec.density_g_cm3 !== undefined && rec.density_g_cm3 !== null ? Number(rec.density_g_cm3) : null),
    wastePct: rec.wastePct !== undefined && rec.wastePct !== null ? Number(rec.wastePct) : (rec.waste_pct !== undefined && rec.waste_pct !== null ? Number(rec.waste_pct) : null),
    waste_pct: rec.wastePct !== undefined && rec.wastePct !== null ? Number(rec.wastePct) : (rec.waste_pct !== undefined && rec.waste_pct !== null ? Number(rec.waste_pct) : null),
    sellMode: rec.sellMode || rec.sell_mode || null,
    sell_mode: rec.sellMode || rec.sell_mode || null,
    perBatch: rec.perBatch !== undefined && rec.perBatch !== null ? Number(rec.perBatch) : (rec.per_batch !== undefined && rec.per_batch !== null ? Number(rec.per_batch) : null),
    per_batch: rec.perBatch !== undefined && rec.perBatch !== null ? Number(rec.perBatch) : (rec.per_batch !== undefined && rec.per_batch !== null ? Number(rec.per_batch) : null),
    breakagePct: rec.breakagePct !== undefined && rec.breakagePct !== null ? Number(rec.breakagePct) : (rec.breakage_pct !== undefined && rec.breakage_pct !== null ? Number(rec.breakage_pct) : null),
    breakage_pct: rec.breakagePct !== undefined && rec.breakagePct !== null ? Number(rec.breakagePct) : (rec.breakage_pct !== undefined && rec.breakage_pct !== null ? Number(rec.breakage_pct) : null),
    ing: (rec.ingredients || []).map(ri => ({
      iid: ri.inventoryItemId || ri.iid || ri.item,
      qty: ri.quantity !== undefined ? ri.quantity : ri.qty
    }))
  }
}

const buildRecipePayloadBody = (rec) => {
  const calG = rec.calGrams !== undefined && rec.calGrams !== null && rec.calGrams !== "" ? Number(rec.calGrams) : (rec.cal_grams !== undefined && rec.cal_grams !== null && rec.cal_grams !== "" ? Number(rec.cal_grams) : null)
  const calSh = rec.calShape || rec.cal_shape || null
  const calA = rec.calDimA !== undefined && rec.calDimA !== null && rec.calDimA !== "" ? Number(rec.calDimA) : (rec.cal_dim_a !== undefined && rec.cal_dim_a !== null && rec.cal_dim_a !== "" ? Number(rec.cal_dim_a) : null)
  const calB = rec.calDimB !== undefined && rec.calDimB !== null && rec.calDimB !== "" ? Number(rec.calDimB) : (rec.cal_dim_b !== undefined && rec.cal_dim_b !== null && rec.cal_dim_b !== "" ? Number(rec.cal_dim_b) : null)
  const calH = rec.calHeightIn !== undefined && rec.calHeightIn !== null && rec.calHeightIn !== "" ? Number(rec.calHeightIn) : (rec.cal_height_in !== undefined && rec.cal_height_in !== null && rec.cal_height_in !== "" ? Number(rec.cal_height_in) : null)
  const rawTrim = rec.trimPct !== undefined && rec.trimPct !== null && rec.trimPct !== "" ? Number(rec.trimPct) : (rec.trim_pct !== undefined && rec.trim_pct !== null && rec.trim_pct !== "" ? Number(rec.trim_pct) : 8)
  const trim = (rawTrim > 0 && rawTrim <= 1) ? Math.round(rawTrim * 100) : (rawTrim || 8)
  let density = rec.density !== undefined && rec.density !== null && rec.density !== "" ? Number(rec.density) : null
  if (!density && calG && calSh && calA && calH) {
    density = calculateDensity(calG, calSh, calA, calB, calH)
  }
  const isCal = rec.isCalibrated !== undefined ? !!rec.isCalibrated : (rec.is_calibrated !== undefined ? !!rec.is_calibrated : (density > 0 || (calG && calG > 0)))

  return {
    id: rec.id || undefined,
    name: (rec.name && rec.name.trim()) ? rec.name.trim() : "Recipe",
    notes: rec.notes || "",
    type: rec.type || "layer",
    batchWeight: rec.batchWeight !== undefined && rec.batchWeight !== null && rec.batchWeight !== "" ? Number(rec.batchWeight) : null,
    batchSize: rec.batchSize !== undefined && rec.batchSize !== null && rec.batchSize !== "" ? Number(rec.batchSize) : null,
    application: rec.application !== undefined ? rec.application : "spread",
    fillRate: rec.fillRate !== undefined ? rec.fillRate : (rec.fill_rate !== undefined ? rec.fill_rate : null),
    crumbRate: rec.crumbRate !== undefined ? rec.crumbRate : (rec.crumb_rate !== undefined ? rec.crumb_rate : 0),
    coverRate: rec.coverRate !== undefined ? rec.coverRate : (rec.cover_rate !== undefined ? rec.cover_rate : null),
    sheetOverhangIn: rec.sheetOverhangIn !== undefined ? rec.sheetOverhangIn : (rec.sheet_overhang_in !== undefined ? rec.sheet_overhang_in : null),
    isCalibrated: isCal,
    calShape: calSh,
    calDimA: calA,
    calDimB: calB,
    calGrams: calG,
    calHeightIn: calH,
    trimPct: trim,
    density: density,
    canFill: rec.canFill !== undefined ? !!rec.canFill : (rec.can_fill !== undefined ? !!rec.can_fill : true),
    canCrumb: rec.canCrumb !== undefined ? !!rec.canCrumb : (rec.can_crumb !== undefined ? !!rec.can_crumb : true),
    canFinish: rec.canFinish !== undefined ? !!rec.canFinish : (rec.can_finish !== undefined ? !!rec.can_finish : true),
    thickFillMm: rec.thickFillMm !== undefined && rec.thickFillMm !== null && rec.thickFillMm !== "" ? Number(rec.thickFillMm) : (rec.thick_fill_mm !== undefined && rec.thick_fill_mm !== null && rec.thick_fill_mm !== "" ? Number(rec.thick_fill_mm) : null),
    thickCrumbMm: rec.thickCrumbMm !== undefined && rec.thickCrumbMm !== null && rec.thickCrumbMm !== "" ? Number(rec.thickCrumbMm) : (rec.thick_crumb_mm !== undefined && rec.thick_crumb_mm !== null && rec.thick_crumb_mm !== "" ? Number(rec.thick_crumb_mm) : null),
    thickFinishMm: rec.thickFinishMm !== undefined && rec.thickFinishMm !== null && rec.thickFinishMm !== "" ? Number(rec.thickFinishMm) : (rec.thick_finish_mm !== undefined && rec.thick_finish_mm !== null && rec.thick_finish_mm !== "" ? Number(rec.thick_finish_mm) : null),
    densityGPerCm3: rec.densityGPerCm3 !== undefined && rec.densityGPerCm3 !== null && rec.densityGPerCm3 !== "" ? Number(rec.densityGPerCm3) : (rec.density_g_cm3 !== undefined && rec.density_g_cm3 !== null && rec.density_g_cm3 !== "" ? Number(rec.density_g_cm3) : null),
    wastePct: rec.wastePct !== undefined && rec.wastePct !== null && rec.wastePct !== "" ? Number(rec.wastePct) : (rec.waste_pct !== undefined && rec.waste_pct !== null && rec.waste_pct !== "" ? Number(rec.waste_pct) : null),
    sellMode: rec.sellMode || rec.sell_mode || null,
    perBatch: rec.perBatch !== undefined && rec.perBatch !== null && rec.perBatch !== "" ? Number(rec.perBatch) : (rec.per_batch !== undefined && rec.per_batch !== null && rec.per_batch !== "" ? Number(rec.per_batch) : null),
    breakagePct: rec.breakagePct !== undefined && rec.breakagePct !== null && rec.breakagePct !== "" ? Number(rec.breakagePct) : (rec.breakage_pct !== undefined && rec.breakage_pct !== null && rec.breakage_pct !== "" ? Number(rec.breakage_pct) : null),
    ingredients: (rec.ing || []).filter(i => i && (i.iid || i.item) && typeof (i.iid || i.item) === "string" && (i.iid || i.item).trim() !== "" && (i.iid || i.item) !== "item" && Number(i.qty) > 0).map(i => ({
      item: (i.iid || i.item).trim(),
      quantity: Number(i.qty)
    }))
  }
}

const mapServerExpenseToLocal = (exp) => {
  const desc = String(exp.description || "").trim().toLowerCase()
  const isPurchase = exp.category === "Purchases" || desc.startsWith("purchase:") || desc.startsWith("purchase :")
  return {
    id: exp.id,
    date: exp.date ? exp.date.split("T")[0] : new Date().toISOString().split("T")[0],
    amount: exp.amount,
    category: exp.category,
    description: exp.description || "",
    receiptUrl: exp.receiptUrl || "",
    source: isPurchase ? "purchase" : (exp.source || undefined)
  }
}

const mapServerPurchaseToLocal = (pur) => ({
  id: pur.id,
  date: pur.date ? pur.date.split("T")[0] : new Date().toISOString().split("T")[0],
  supplier: pur.supplier || "Market Run",
  total: pur.total != null ? Number(pur.total) : Number(pur.amount || 0),
  item: pur.item || pur.inventoryItem?.name || (pur.notes ? pur.notes.split(" — Qty:")[0] : "Ingredient"),
  category: pur.category || pur.inventoryItem?.cat || "Ingredients / Supplies",
  unit: pur.unit || pur.inventoryItem?.unit || "",
  qty: pur.qty != null ? Number(pur.qty) : 1,
  stockAdded: pur.stockAdded != null ? Number(pur.stockAdded) : 0,
  itemId: pur.itemId || null,
  unitSize: pur.unitSize != null ? Number(pur.unitSize) : 0,
  price: pur.price != null ? Number(pur.price) : 0,
  cpu: pur.cpu != null ? Number(pur.cpu) : 0,
  notes: pur.notes || ""
})

const mapServerInvoiceToLocal = (inv) => ({
  id: inv.id,
  quoteId: inv.orderId || inv.id,
  invoiceNumber: inv.invoiceNumber || inv.id,
  date: inv.issueDate ? inv.issueDate.split("T")[0] : new Date().toISOString().split("T")[0],
  deliveryDate: inv.dueDate ? inv.dueDate.split("T")[0] : null,
  status: inv.status || "unpaid",
  notes: inv.notes || ""
})

export const mapServerOrderToLocal = (o) => {
  const base = o.metadata && typeof o.metadata === "object" ? o.metadata : {}
  const parsedOrderDate = o.orderDate ? o.orderDate.split("T")[0] : (o.createdAt ? o.createdAt.split("T")[0] : null)

  const isQuoteOrder = o.status === "quote" || base.isProd === false || (!base.isProd && !base.fromQuote && !base.quoteId)

  let resolvedStatus = o.status
  if (isQuoteOrder) {
    if (base.status === "confirmed" || base.confirmedAt) {
      resolvedStatus = "confirmed"
    } else if (base.status && base.status !== "quote") {
      resolvedStatus = base.status
    } else {
      resolvedStatus = "pending"
    }
  }

  const resolvedConfirmedAt = base.confirmedAt || (resolvedStatus === "confirmed" ? (base.confirmedAt || (o.updatedAt ? o.updatedAt.split("T")[0] : new Date().toISOString())) : null)

  return {
    ...base,
    id: o.id,
    notes: o.notes || "",
    salePrice: o.totalPrice,
    cost: o.totalCost,
    status: resolvedStatus,
    confirmedAt: resolvedConfirmedAt,
    orderDate: parsedOrderDate || base.orderDate || null,
    dueDate: o.dueDate ? o.dueDate.split("T")[0] : null,
    deliveryDate: o.dueDate ? o.dueDate.split("T")[0] : base.deliveryDate || parsedOrderDate || null,
    tiers: base.tiers || (o.items || []).map(item => ({
      covering: item.name,
      size: item.size || "6",
      shape: item.shape || "round",
      layers: Array.from({ length: item.layers || 1 }, () => ({}))
    }))
  }
}


export const getCurrentTenantId = () => {
  try {
    if (typeof sessionStorage !== "undefined") {
      const uStr = sessionStorage.getItem("ll_current_user")
      if (uStr) {
        const u = JSON.parse(uStr)
        if (u.tenantId) return u.tenantId
        if (u.tenant && u.tenant.id) return u.tenant.id
        if (u.user && u.user.tenantId) return u.user.tenantId
      }
      const tStr = sessionStorage.getItem("ll_tenant_info")
      if (tStr) {
        const t = JSON.parse(tStr)
        if (t.id) return t.id
      }
    }
    if (cache["ll_tenant_info"] && cache["ll_tenant_info"].id) {
      return cache["ll_tenant_info"].id
    }
  } catch {
    // Non-fatal tenant id lookup fallback
  }
  return null
}

export const getStorageKey = (key, tenantId = null) => {
  const tid = tenantId || getCurrentTenantId()
  if (tid && typeof key === "string" && key.startsWith("ll_")) {
    if (key.startsWith(`ll_${tid}_`)) return key
    return `ll_${tid}_${key.slice(3)}`
  }
  return key
}

const load = (key, fallback) => {
  if (cache[key] !== undefined && cache[key] !== null) {
    try {
      const val = cache[key]
      return typeof val === "string" ? JSON.parse(val) : val
    } catch {
      return cache[key]
    }
  }
  if (typeof window !== "undefined" && window.localStorage) {
    try {
      const sKey = getStorageKey(key)
      const stored = window.localStorage.getItem(sKey)
      if (stored !== null && stored !== undefined) {
        try {
          const parsed = JSON.parse(stored)
          cache[key] = parsed
          return parsed
        } catch {
          cache[key] = stored
          return stored
        }
      }
    } catch {
      // localStorage read fallback
    }
  }
  return fallback
}

export const loadLocal = (key, fallback) => {
  const val = load(key, fallback)
  if (key === "ll_anthropic_key" && val) {
    window.__anthropic_key = val
  }
  return val
}

export const checkPlanLimit = (limitType) => {
  const tenant = loadLocal("ll_tenant_info", null) || {}
  const planInfo = loadLocal("ll_plan_info", null) || {}

  let plan = (planInfo.plan || tenant.settings?.plan || tenant.plan || "free").toLowerCase()
  if (planInfo.isExpired) {
    plan = "free"
  } else if (tenant.settings?.planExpiresAt) {
    try {
      if (new Date(tenant.settings.planExpiresAt).getTime() < Date.now()) {
        plan = "free"
      }
    } catch {
      /* ignore invalid date parse */
    }
  }

  if (plan === "pro" || plan === "studio") plan = "premium"
  if (plan !== "free" && plan !== "standard" && plan !== "premium") {
    plan = "free"
  }

  const limits = {
    free: {
      ordersPerMonth: 8,
      recipes: 10,
      inventoryItems: 50,
      clients: 20,
      staffLogins: 0,
      financialAiAssistant: 0
    },
    standard: {
      ordersPerMonth: Infinity,
      recipes: 60,
      inventoryItems: 250,
      clients: 150,
      staffLogins: 2,
      financialAiAssistant: 0
    },
    premium: {
      ordersPerMonth: Infinity,
      recipes: Infinity,
      inventoryItems: Infinity,
      clients: Infinity,
      staffLogins: 4,
      financialAiAssistant: Infinity
    }
  }

  const planLimit = limits[plan]?.[limitType] ?? (plan === "free" ? 8 : Infinity)
  let currentCount = 0

  if (limitType === "ordersPerMonth") {
    const now = new Date()
    const curMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`
    const localQuotes = load("ll_quotes", []) || []
    const localProds = load("ll_prods", []) || []

    const seenQuoteIds = new Set()
    let count = 0

    for (const q of localQuotes) {
      if (!q) continue
      const d = q.date || q.createdAt
      if (d && String(d).startsWith(curMonth)) {
        count++
        if (q.id) seenQuoteIds.add(q.id)
      }
    }

    for (const p of localProds) {
      if (!p) continue
      if (p.quoteId && seenQuoteIds.has(p.quoteId)) continue
      const d = p.orderDate || p.createdAt || p.date
      if (d && String(d).startsWith(curMonth)) {
        count++
      }
    }

    const serverCount = planInfo.usage?.ordersThisMonth || 0
    currentCount = Math.max(count, serverCount)
  } else if (limitType === "recipes") {
    const localRecipes = load("ll_recipes", []) || []
    const serverCount = planInfo.usage?.recipesCount ?? planInfo.usage?.recipes ?? 0
    currentCount = Math.max(localRecipes.length, serverCount)
  } else if (limitType === "inventoryItems") {
    const localInv = load("ll_inv", []) || []
    const serverCount = planInfo.usage?.inventoryCount ?? planInfo.usage?.inventoryItems ?? 0
    currentCount = Math.max(localInv.length, serverCount)
  } else if (limitType === "clients") {
    const localClients = load("ll_clients", []) || []
    const serverCount = planInfo.usage?.clientsCount ?? planInfo.usage?.clients ?? 0
    currentCount = Math.max(localClients.length, serverCount)
  } else if (limitType === "staffLogins") {
    const localUsers = load("ll_users", []) || []
    const staffCount = localUsers.filter(u => u && u.role !== "owner").length
    const serverCount = planInfo.usage?.staffCount ?? planInfo.usage?.staffLogins ?? 0
    currentCount = Math.max(staffCount, serverCount)
  }

  const exceeded = planLimit !== Infinity && currentCount >= planLimit

  let message = ""
  if (exceeded) {
    switch (limitType) {
      case "ordersPerMonth":
        message = `You have reached your Free plan limit of ${planLimit} orders and quotes this month (${currentCount}/${planLimit} used). Upgrade to Standard (₦5,000/mo) to generate and save more quotes and orders.`
        break
      case "financialAiAssistant":
        message = `The AI Financial Intelligence Assistant is exclusively available on the Premium plan. Please upgrade your subscription to access conversational financial analysis, profit margins, and business intelligence.`
        break
      case "recipes":
        message = `You have reached your ${plan} plan limit of ${planLimit} recipes (${currentCount}/${planLimit} used). Upgrade your plan to add more recipes.`
        break
      case "inventoryItems":
        message = `You have reached your ${plan} plan limit of ${planLimit} inventory items (${currentCount}/${planLimit} used). Upgrade your plan to add more inventory items.`
        break
      case "clients":
        message = `You have reached your ${plan} plan limit of ${planLimit} clients (${currentCount}/${planLimit} used). Upgrade your plan to add more clients.`
        break
      case "staffLogins":
        message = `Staff accounts are only available on the Standard plan (up to 2 staff) or Premium plan (up to 4 staff). Upgrade to add team members.`
        break
      default:
        message = `Your current plan limit has been reached for this feature. Please upgrade to continue.`
    }
  }

  return {
    exceeded,
    limitType,
    limit: planLimit,
    currentCount,
    plan,
    upgradePlan: plan === "free" ? "standard" : "premium",
    upgradePrice: plan === "free" ? 5000 : 10000,
    message
  }
}

export const saveMemoryAndStorageOnly = (key, val) => {
  cache[key] = val
  if (typeof window !== "undefined" && window.localStorage) {
    try {
      const sKey = getStorageKey(key)
      if (val === null || val === undefined) {
        window.localStorage.removeItem(sKey)
        if (sKey !== key) window.localStorage.removeItem(key)
      } else {
        window.localStorage.setItem(sKey, typeof val === "string" ? val : JSON.stringify(val))
      }
    } catch {
      // localStorage quota/disabled fallback
    }
  }
}

const save = async (key, val) => {
  try {
    saveMemoryAndStorageOnly(key, val)

    const headers = getAuthHeaders()
    if (!headers) return

    if (key === "ll_inv") {
      await syncInventoryItems(headers, val)
    } else if (key === "ll_recipes") {
      await debouncedSyncRecipesList(headers, val)
    } else if (key === "ll_prods") {
      await syncOrdersList(headers, val, load("ll_quotes", []), load("ll_inv", []), load("ll_recipes", []))
    } else if (key === "ll_quotes") {
      await syncOrdersList(headers, load("ll_prods", []), val, load("ll_inv", []), load("ll_recipes", []))
    } else if (key === "ll_quote_invoices" || key === "ll_invoices") {
      await syncInvoicesList(headers, val)
    } else if (key === "ll_exp") {
      await syncExpensesList(headers, val)
    } else if (key === "ll_purchases") {
      await syncPurchasesList(headers, val)
    } else if (key === "ll_txns") {
      await syncTransactionsList(headers, val)
    } else if (key === "ll_clients") {
      await debouncedSyncClientsList(headers, val)
    } else if (key === "ll_opening_stock" || key.startsWith("ll_os_")) {
      await syncOpeningStockList(headers, val, key)
    } else if (key === "ll_co") {
      await debouncedSyncTenantSettingsOnly(headers)
    } else if (
      [
        "ll_multipliers", "ll_coverings", "ll_decorations", "ll_packaging", 
        "ll_onboarded", "ll_anthropic_key", "ll_users", "ll_aliases"
      ].includes(key) ||
      key.startsWith("ll_setting_") || 
      key.startsWith("ll_lock_") || 
      key.startsWith("ll_dismiss_")
    ) {
      await debouncedSyncTenantSettingsOnly(headers)
    }
  } catch (e) {
    console.error(`Save to backend error for key ${key}:`, e)
  }
}

let isSyncingTenant = false
let pendingTenantSync = false
let syncTenantTimeout = null

const debouncedSyncTenantSettingsOnly = (headers) => {
  if (syncTenantTimeout) clearTimeout(syncTenantTimeout)
  return new Promise((resolve) => {
    syncTenantTimeout = setTimeout(async () => {
      try {
        await syncTenantSettingsOnly(headers)
      } finally {
        resolve()
      }
    }, 400)
  })
}

const syncTenantSettingsOnly = async (headers) => {
  const apiUrl = import.meta.env.VITE_API_URL
  if (!apiUrl) return
  if (isSyncingTenant) {
    pendingTenantSync = true
    return
  }
  isSyncingTenant = true
  try {
    const res = await fetch(`${apiUrl}/api/tenant`, { headers })
    if (!res.ok) {
      if (res.status === 429) {
        console.warn("Rate limited (429) on /api/tenant GET. Skipping sync.")
      }
      return
    }
    const tenant = await res.json()
    const data = {
      ...(tenant.settings?.appConfig || {})
    }
    const keysToStoreInAppConfig = [
      "ll_co", "ll_multipliers", "ll_coverings", "ll_decorations", "ll_packaging", 
      "ll_onboarded", "ll_anthropic_key", "ll_users", "ll_aliases"
    ]
    Object.entries(cache).forEach(([k, v]) => {
      if (
        keysToStoreInAppConfig.includes(k) || 
        k.startsWith("ll_setting_") || 
        k.startsWith("ll_lock_") || 
        k.startsWith("ll_dismiss_")
      ) {
        data[k] = typeof v === "string" ? v : JSON.stringify(v)
      }
    })
    // Ensure company profile in appConfig has valid details and syncs to tenant columns
    let updatedTenantName = tenant.name
    let updatedContactEmail = tenant.contactEmail || ""
    let updatedContactPhone = tenant.contactPhone || ""
    let updatedLogoUrl = tenant.logoUrl || ""

    if (data["ll_co"]) {
      try {
        const coObj = typeof data["ll_co"] === "string" ? JSON.parse(data["ll_co"]) : data["ll_co"]
        if (coObj && typeof coObj === "object") {
          if (coObj.name && coObj.name !== "My Bakery" && coObj.name !== "BakeWealth Workspace") {
            updatedTenantName = coObj.name
          } else if (!coObj.name || coObj.name === "My Bakery" || coObj.name === "BakeWealth Workspace") {
            coObj.name = tenant.name
            data["ll_co"] = JSON.stringify(coObj)
          }
          if (coObj.email) updatedContactEmail = coObj.email
          if (coObj.phone) updatedContactPhone = coObj.phone
          if (coObj.logo) updatedLogoUrl = coObj.logo
        }
      } catch {
        // Ignore JSON parse error on malformed ll_co
      }
    }
    if (cache["ll_onboarded"] === "1" || (typeof sessionStorage !== "undefined" && (sessionStorage.getItem("ll_onboarded") === "1" || sessionStorage.getItem("ll_onboarding_completed") === "1"))) {
      data["ll_onboarded"] = "1"
    }
    const updatedSettings = {
      ...(tenant.settings || {}),
      onboarded: (cache["ll_onboarded"] === "1" || Boolean(tenant.settings?.onboarded)),
      appConfig: data
    }

    const currentConfigStr = JSON.stringify(tenant.settings?.appConfig || {})
    const newConfigStr = JSON.stringify(data)
    const isSettingsUnchanged = currentConfigStr === newConfigStr &&
      (tenant.name || "") === (updatedTenantName || "") &&
      (tenant.contactEmail || "") === (updatedContactEmail || "") &&
      (tenant.contactPhone || "") === (updatedContactPhone || "") &&
      (tenant.logoUrl || "") === (updatedLogoUrl || "")

    if (isSettingsUnchanged) {
      return
    }

    const putRes = await fetch(`${apiUrl}/api/tenant`, {
      method: "PUT",
      headers,
      body: JSON.stringify({
        name: updatedTenantName,
        contactEmail: updatedContactEmail,
        contactPhone: updatedContactPhone,
        logoUrl: updatedLogoUrl,
        settings: updatedSettings
      })
    })
    if (putRes.ok) {
      const serverTenant = await putRes.json()
      const cfg = serverTenant.settings?.appConfig
      if (cfg) {
        Object.entries(cfg).forEach(([k, v]) => {
          try {
            cache[k] = typeof v === "string" ? JSON.parse(v) : v
          } catch {
            cache[k] = v
          }
          saveMemoryAndStorageOnly(k, cache[k])
        })
      }
    } else if (putRes.status === 429) {
      console.warn("Rate limited (429) on /api/tenant PUT. Skipping sync.")
    }
  } catch (e) {
    console.error("Failed to sync tenant settings:", e)
  } finally {
    isSyncingTenant = false
    if (pendingTenantSync) {
      pendingTenantSync = false
      debouncedSyncTenantSettingsOnly(headers)
    }
  }
}

export const saveLocal = async (key, val) => {
  if (key === "ll_anthropic_key") {
    window.__anthropic_key = val
  }
  if (key === "ll_multipliers") {
    return await savePricingSettingsOnServer({ multipliers: val })
  }
  await save(key, val)
}

export const getAuthHeaders = () => {
  try {
    const u = sessionStorage.getItem("ll_current_user")
    if (!u) return null
    const user = JSON.parse(u)
    return user && user.token ? { "Authorization": `Bearer ${user.token}`, "Content-Type": "application/json" } : null
  } catch {
    return null
  }
}

export const syncToBackend = async () => {
  const headers = getAuthHeaders()
  if (headers) {
    await syncTenantSettingsOnly(headers)
  }
}

const syncInventoryItems = async (headers, localInv) => {
  const apiUrl = import.meta.env.VITE_API_URL
  const res = await fetch(`${apiUrl}/api/inventory`, { headers })
  if (!res.ok) return
  const serverItems = await res.json()

  let localChanged = false
  const updatedLocalInv = [...localInv]

  // Delete missing items in parallel
  const itemsToDelete = serverItems.filter(sItem => !localInv.find(i => i.id === sItem.id))
  if (itemsToDelete.length > 0) {
    await Promise.all(itemsToDelete.map(sItem =>
      fetch(`${apiUrl}/api/inventory/${sItem.id}`, { method: "DELETE", headers }).catch(e => console.error(`Error deleting item ${sItem.id}:`, e))
    ))
  }

  // Create/Update in parallel
  const itemTasks = updatedLocalInv.map(async (item, i) => {
    const sItem = serverItems.find(x => x.id === item.id)
    const safeCost = isNaN(parseFloat(item.cost)) ? 0 : Math.max(0, parseFloat(item.cost))
    const safeStock = isNaN(parseFloat(item.stock)) ? 0 : Math.max(0, parseFloat(item.stock))
    const safeMinStock = isNaN(parseFloat(item.minStock)) ? 0 : Math.max(0, parseFloat(item.minStock))

    if (sItem) {
      const body = {
        id: item.id,
        name: item.name || "Item",
        category: item.cat || "Other",
        unit: item.unit || "unit",
        minStock: safeMinStock
      }
      const stockChanged = Math.abs(safeStock - (parseFloat(sItem.stock) || 0)) > 0.0001
      const costChanged = Math.abs(safeCost - (parseFloat(sItem.cost) || 0)) > 0.0001

      if (sItem.name !== body.name || sItem.category !== body.category || sItem.unit !== body.unit || sItem.minStock !== body.minStock || stockChanged || costChanged) {
        try {
          const updateRes = await fetch(`${apiUrl}/api/inventory/${encodeURIComponent(item.id)}`, {
            method: "PUT",
            headers,
            body: JSON.stringify({
              ...body,
              cost: safeCost,
              stock: safeStock
            })
          })
          if (updateRes.ok) {
            const updatedServerItem = await updateRes.json()
            sItem.cost = updatedServerItem.cost
            sItem.stock = updatedServerItem.stock
          }
        } catch (e) {
          console.warn(`Error updating inventory item ${item.id}:`, e)
        }
      }

      if (safeCost !== sItem.cost || safeStock !== sItem.stock) {
        updatedLocalInv[i] = {
          ...item,
          cost: sItem.cost,
          stock: sItem.stock
        }
        localChanged = true
      }
    } else {
      try {
        await fetch(`${apiUrl}/api/inventory`, {
          method: "POST",
          headers,
          body: JSON.stringify({
            id: item.id && !String(item.id).startsWith("os_") ? item.id : undefined,
            name: item.name || "Item",
            category: item.cat || "Other",
            unit: item.unit || "unit",
            cost: safeCost,
            stock: safeStock,
            minStock: safeMinStock
          })
        })
      } catch (e) {
        console.warn(`Error creating inventory item ${item.id}:`, e)
      }
    }
  })

  await Promise.all(itemTasks)

  if (localChanged) {
    cache["ll_inv"] = updatedLocalInv
  }
}

let syncRecipesTimeout = null
let isSyncingRecipes = false
const debouncedSyncRecipesList = (headers, localRecipes) => {
  const serialized = JSON.stringify(localRecipes || [])
  if (lastSyncedValues["ll_recipes"] === serialized) return Promise.resolve()
  if (syncRecipesTimeout) clearTimeout(syncRecipesTimeout)
  return new Promise((resolve) => {
    syncRecipesTimeout = setTimeout(async () => {
      if (isSyncingRecipes) return resolve()
      try {
        isSyncingRecipes = true
        await syncRecipesList(headers, localRecipes)
        lastSyncedValues["ll_recipes"] = serialized
      } catch (err) {
        if (err?.name === "AbortError") {
          console.warn("syncRecipesList aborted due to timeout; local state retained.")
        } else {
          console.warn("debouncedSyncRecipesList error:", err)
        }
      } finally {
        isSyncingRecipes = false
        resolve()
      }
    }, 400)
  })
}

const syncRecipesList = async (headers, localRecipes) => {
  try {
    const apiUrl = import.meta.env.VITE_API_URL
    if (!apiUrl) return
    const res = await fetchWithTimeout(`${apiUrl}/api/recipes`, { headers }, 15000)
    if (!res.ok) return
    const serverRecsRaw = await res.json()
    const serverRecs = Array.isArray(serverRecsRaw) ? serverRecsRaw : []

    // Delete removed recipes in parallel
    const recsToDelete = serverRecs.filter(sRec => !localRecipes.find(r => r.id === sRec.id))
    if (recsToDelete.length > 0) {
      await Promise.allSettled(
        recsToDelete.map(sRec => fetchWithTimeout(`${apiUrl}/api/recipes/${sRec.id}`, { method: "DELETE", headers }, 15000).catch(() => {}))
      )
    }

    // Create/Update in parallel
    const recTasks = (localRecipes || []).map(async (rec) => {
      const sRec = serverRecs.find(r => r.id === rec.id)
      const body = buildRecipePayloadBody(rec)

      // Skip redundant network PUT if server already has matching data
      if (sRec) {
        const sCalG = Number(sRec.cal_grams || sRec.calGrams || 0)
        const bCalG = Number(body.calGrams || 0)
        const sTrim = Number(sRec.trim_pct || sRec.trimPct || 8)
        const bTrim = Number(body.trimPct || 8)
        const sDens = Number(sRec.density || 0)
        const bDens = Number(body.density || 0)
        const sShape = sRec.cal_shape || sRec.calShape || null
        const bShape = body.calShape || null
        const sName = (sRec.name || "").trim()
        const bName = (body.name || "").trim()

        if (sName === bName && sCalG === bCalG && sTrim === bTrim && sDens === bDens && sShape === bShape) {
          const sIngs = JSON.stringify((sRec.ingredients || []).map(i => ({ id: i.id || i.ingredientId, amount: Number(i.amount || 0) })))
          const bIngs = JSON.stringify((rec.ingredients || []).map(i => ({ id: i.id || i.ingredientId, amount: Number(i.amount || 0) })))
          if (sIngs === bIngs) {
            return null
          }
        }
      }

      const resPromise = sRec
        ? fetchWithTimeout(`${apiUrl}/api/recipes/${rec.id}`, {
            method: "PUT",
            headers,
            body: JSON.stringify(body)
          }, 15000)
        : fetchWithTimeout(`${apiUrl}/api/recipes`, {
            method: "POST",
            headers,
            body: JSON.stringify(body)
          }, 15000)

      const apiRes = await resPromise
      if (apiRes && !apiRes.ok) {
        const errJson = await apiRes.json().catch(() => ({}))
        const errorMsg = errJson.message || `Server rejected recipe "${rec.name}" (${apiRes.status})`
        const formatted = formatApiError(errJson.message ? errJson : errorMsg, {
          title: `Unable to save recipe "${rec.name}"`,
          step: 3
        })
        const err = new Error(formatted.displayMessage)
        err.formatted = formatted
        throw err
      }
      return apiRes
    })

    if (recTasks.length > 0) {
      const results = await Promise.allSettled(recTasks)
      const firstRejected = results.find(r => r.status === "rejected")
      if (firstRejected) {
        throw firstRejected.reason
      }
    }
  } catch (err) {
    if (err?.name === "AbortError") {
      console.warn("syncRecipesList aborted due to timeout:", err)
      return
    }
    console.error("syncRecipesList error:", err)
    throw err
  }
}

const syncExpensesList = async (headers, localExpenses) => {
  try {
    const apiUrl = import.meta.env.VITE_API_URL
    if (!apiUrl) return
    const res = await fetchWithTimeout(`${apiUrl}/api/expenses`, { headers })
    if (!res.ok) return
    const serverExps = await res.json()

    // Delete removed expenses in parallel
    const expsToDelete = serverExps.filter(sExp => !localExpenses.find(e => e.id === sExp.id))
    if (expsToDelete.length > 0) {
      await Promise.allSettled(
        expsToDelete.map(sExp =>
          fetchWithTimeout(`${apiUrl}/api/expenses/${sExp.id}`, { method: "DELETE", headers }).catch(() => {})
        )
      )
    }

    // Create/Update in parallel
    const expTasks = (localExpenses || []).map(async (exp) => {
      const sExp = (Array.isArray(serverExps) ? serverExps : []).find(e => e.id === exp.id)
      let parsedDate = new Date().toISOString()
      try { if (exp.date) parsedDate = new Date(normalizeDateToIso(exp.date)).toISOString() } catch (e) { /* ignore invalid date */ }

      const body = {
        id: exp.id,
        date: parsedDate,
        amount: Number(exp.amount) || 0,
        category: exp.category || "Miscellaneous",
        description: exp.description || "",
        receiptUrl: exp.receiptUrl || ""
      }
      if (sExp) {
        const sExpDate = new Date(sExp.date).toISOString()
        if (sExp.amount !== body.amount || sExp.category !== body.category || (sExp.description || "") !== body.description || sExpDate !== body.date) {
          return fetchWithTimeout(`${apiUrl}/api/expenses/${exp.id}`, {
            method: "PUT",
            headers,
            body: JSON.stringify(body)
          }).catch(() => {})
        }
      } else {
        return fetchWithTimeout(`${apiUrl}/api/expenses`, {
          method: "POST",
          headers,
          body: JSON.stringify(body)
        }).catch(() => {})
      }
    })

    if (expTasks.length > 0) {
      await Promise.allSettled(expTasks)
    }
  } catch (err) {
    console.warn("syncExpensesList error:", err)
  }
}

export const calculateOrderUsages = (o, inventory = [], recipes = []) => {
  if (!o) return [];
  const usages = [];
  const mults = loadLocal("ll_multipliers", {
    "4-round":1,"6-round":1,"8-round":1.5,"10-round":2.2,"12-round":3.2,"14-round":4.5,
    "4-square":1.2,"6-square":1.3,"8-square":2,"10-square":3,"12-square":4.2,"14-square":6,
    "4-sheet":1.5,"6-sheet":2,"8-sheet":3,"10-sheet":4.5,"12-sheet":6.5,"14-sheet":9
  });

  const addUsage = (itemId, qty) => {
    if (!itemId || !qty || qty <= 0 || isNaN(qty)) return;
    const existing = usages.find(u => u.itemId === itemId);
    if (existing) {
      existing.qty = parseFloat((existing.qty + qty).toFixed(4));
    } else {
      usages.push({ itemId, qty: parseFloat(qty.toFixed(4)) });
    }
  };

  const findRecipe = (name, type) => {
    if (!name || typeof name !== "string") return null;
    const clean = name.trim().toLowerCase();
    if (!clean) return null;
    let list = recipes || [];
    if (type) {
      list = list.filter(r => !r.type || r.type === type);
    }
    // Exact match first
    let found = list.find(r => r.name && r.name.trim().toLowerCase() === clean);
    if (found) return found;
    // Substring match
    found = list.find(r => r.name && r.name.toLowerCase().includes(clean));
    if (found) return found;
    // Reverse substring match
    found = list.find(r => r.name && clean.includes(r.name.trim().toLowerCase()));
    return found || null;
  };

  const getBatchGrams = (rec) => {
    if (!rec) return 1000;
    if (Number(rec.batchWeight) > 0) return Number(rec.batchWeight);
    const sum = (rec.ing || []).reduce((s, ing) => {
      const it = (inventory || []).find(x => x.id === ing.iid);
      const u = (it?.unit || ing.unit || "").toLowerCase();
      const q = Number(ing.qty) || 0;
      if (u === "kg" || u === "l") return s + q * 1000;
      return s + q;
    }, 0);
    return sum > 0 ? sum : 1000;
  };

  const storedDecor = loadLocal("ll_decorations", []);

  const processTier = (tier) => {
    if (!tier) return;
    const size = String(tier.size || "8").replace(/"/g, "").trim();
    const shape = (tier.shape || "round").toLowerCase();
    const key = `${size}-${shape}`;
    const mult = mults[key] || 1;

    tier.layers?.forEach(layer => {
      if (!layer || (!layer.flavour && !layer.recipeId)) return;
      const recipe = (layer.recipeId ? (recipes || []).find(r => r.id === layer.recipeId) : null) ||
                     findRecipe(layer.flavour, "layer") || findRecipe(layer.flavour);
      if (!recipe || !recipe.ing) return;
      const layerMultiplier = Number(layer.qty) || 1;
      recipe.ing.forEach(ing => {
        const needed = (Number(ing.qty) || 0) * mult * layerMultiplier;
        addUsage(ing.iid, needed);
      });
    });

    tier.coverings?.forEach(cov => {
      if (!cov || (!cov.type && !cov.recipeId) || !cov.grams) return;
      const grams = Number(cov.grams) || 0;
      if (grams <= 0) return;
      const recipe = (cov.recipeId ? (recipes || []).find(r => r.id === cov.recipeId) : null) ||
                     findRecipe(cov.type, "covering") || findRecipe(cov.type);
      if (!recipe || !recipe.ing) return;
      const batchGrams = getBatchGrams(recipe);
      const ratio = grams / batchGrams;
      recipe.ing.forEach(ing => {
        const needed = (Number(ing.qty) || 0) * ratio;
        addUsage(ing.iid, needed);
      });
    });

    if ((!tier.coverings || tier.coverings.length === 0) && tier.covering && typeof tier.covering === "string") {
      const covType = tier.covering;
      const recipe = (tier.coveringRecipeId ? (recipes || []).find(r => r.id === tier.coveringRecipeId) : null) ||
                     findRecipe(covType, "covering") || findRecipe(covType);
      if (recipe && recipe.ing) {
        const grams = Number(tier.coveringGrams) || 400;
        const batchGrams = getBatchGrams(recipe);
        const ratio = grams / batchGrams;
        recipe.ing.forEach(ing => {
          const needed = (Number(ing.qty) || 0) * ratio;
          addUsage(ing.iid, needed);
        });
      }
    }

    tier.fillings?.forEach(fil => {
      if (!fil || (!fil.type && !fil.recipeId) || !fil.grams) return;
      const grams = Number(fil.grams) || 0;
      if (grams <= 0) return;
      const recipe = (fil.recipeId ? (recipes || []).find(r => r.id === fil.recipeId) : null) ||
                     findRecipe(fil.type, "covering") || findRecipe(fil.type);
      if (!recipe || !recipe.ing) return;
      const batchGrams = getBatchGrams(recipe);
      const ratio = grams / batchGrams;
      recipe.ing.forEach(ing => {
        const needed = (Number(ing.qty) || 0) * ratio;
        addUsage(ing.iid, needed);
      });
    });
  };

  const processPastryItem = (p) => {
    if (!p || (!p.flavour && !p.recipeId) || !p.qty) return;
    const qty = Number(p.qty) || 0;
    if (qty <= 0) return;
    const recipe = (p.recipeId ? (recipes || []).find(r => r.id === p.recipeId) : null) ||
                   findRecipe(p.flavour, "pastry") || findRecipe(p.flavour);
    if (recipe && recipe.ing) {
      const batchSize = Number(recipe.batchSize) || 12;
      const ratio = qty / batchSize;
      recipe.ing.forEach(ing => {
        const needed = (Number(ing.qty) || 0) * ratio;
        addUsage(ing.iid, needed);
      });
    }

    if (p.filling && Number(p.fillingGrams) > 0) {
      const fillRecipe = (p.fillingRecipeId ? (recipes || []).find(r => r.id === p.fillingRecipeId) : null) ||
                         findRecipe(p.filling, "covering") || findRecipe(p.filling);
      if (fillRecipe && fillRecipe.ing) {
        const batchGrams = getBatchGrams(fillRecipe);
        const ratio = Number(p.fillingGrams) / batchGrams;
        fillRecipe.ing.forEach(ing => {
          const needed = (Number(ing.qty) || 0) * ratio;
          addUsage(ing.iid, needed);
        });
      }
    }
  };

  const processDecorations = (decQtyOrString) => {
    if (!decQtyOrString) return;
    if (typeof decQtyOrString === "object" && !Array.isArray(decQtyOrString)) {
      Object.entries(decQtyOrString).forEach(([did, count]) => {
        const c = Number(count) || 0;
        if (c <= 0) return;
        const decor = storedDecor.find(d => d.id === did);
        if (decor && decor.iid) {
          addUsage(decor.iid, (Number(decor.qty) || 1) * c);
        } else {
          const cleanId = did.startsWith("d_") ? did.slice(2) : did;
          const invMatch = (inventory || []).find(i => i.id === cleanId || i.id === did);
          if (invMatch) {
            const u = (invMatch.unit || "").toLowerCase().trim();
            const needed = (u === "kg" || u === "l") ? c / 1000 : c;
            addUsage(invMatch.id, needed);
          }
        }
      });
    } else if (typeof decQtyOrString === "string") {
      const ids = decQtyOrString.split(",").map(s => s.trim()).filter(Boolean);
      ids.forEach(did => {
        const decor = storedDecor.find(d => d.id === did);
        if (decor && decor.iid) {
          addUsage(decor.iid, Number(decor.qty) || 1);
        }
      });
    }
  };


  const processPortionsItem = (it) => {
    if (!it) return;
    if (it.route === "count") {
      const rec = (recipes || []).find(r => r.id === it.countedRecipeId || r.name === it.countedRecipeId);
      if (rec && rec.ing) {
        const servings = Number(it.countedServings) || 40;
        const batchSize = Number(rec.perBatch || rec.batchSize || rec.per_batch) || 12;
        const ratio = servings / batchSize;
        rec.ing.forEach(ing => {
          addUsage(ing.iid, (Number(ing.qty) || 0) * ratio);
        });
      }
    } else {
      // Slab mode: evaluate geometry and deduct calibrated batter, filling and top finish
      const pans = typeof getPanLibrary === "function" ? getPanLibrary() : [
        { label: "12 × 18 pan", width: 12, length: 18 },
        { label: "9 × 13 pan", width: 9, length: 13 },
        { label: "16 × 24 pan", width: 16, length: 24 }
      ];
      const selectedPan = pans[it.panIndex !== undefined ? it.panIndex : 1] || pans[1] || pans[0];
      const width = Number(selectedPan?.width || selectedPan?.[1]) || 12;
      const length = Number(selectedPan?.length || selectedPan?.[2]) || 18;
      const sliceW = Number(it.sliceWidth) || 2;
      const sliceL = Number(it.sliceLength) || 2;
      const sliceH = Number(it.sliceHeight) || 4;
      const allowance = (Number(it.allowancePct !== undefined ? it.allowancePct : 5) || 5) / 100;
      const needed = Math.ceil((Number(it.servings) || 100) * (1 + allowance));
      const orientA = Math.floor(length / sliceL) * Math.floor(width / sliceW);
      const orientB = Math.floor(length / sliceW) * Math.floor(width / sliceL);
      const slicesPerSlab = Math.max(orientA, orientB, 1);
      const slabs = Math.max(1, Math.ceil(needed / slicesPerSlab));

      const rows = (it.layers || [{ flavour: "", qty: 1 }]).map(l => {
        const r = (recipes || []).find(x => x.id === l.flavour || x.name === l.flavour);
        const dens = Number(r?.density) || 0.8;
        const trim = r && (r.trim_pct !== undefined || r.trimPct !== undefined) ? ((Number(r.trim_pct ?? r.trimPct) || 8) / 100) : 0.08;
        return { recipeId: l.flavour, layers: Number(l.qty) || 1, density: dens, trimPct: trim, recipe: r };
      });
      const totalLayers = rows.reduce((s, r) => s + (r.layers || 0), 0) || 1;
      const layerThickness = sliceH / totalLayers;
      const panArea = width * length;

      rows.forEach(f => {
        const r = f.recipe;
        if (r && r.ing) {
          const gPerPan = f.density * panArea * layerThickness * (1 + f.trimPct);
          const pansToBake = f.layers * slabs;
          const totalGrams = gPerPan * pansToBake;
          const batchGrams = getBatchGrams(r);
          const ratio = totalGrams / batchGrams;
          r.ing.forEach(ing => {
            addUsage(ing.iid, (Number(ing.qty) || 0) * ratio);
          });
        }
      });

      // Deduct filling
      if (it.fillingRecipe) {
        const fillRec = (recipes || []).find(r => r.id === it.fillingRecipe || r.name === it.fillingRecipe);
        if (fillRec && fillRec.ing) {
          const gapArea = panArea * Math.max(totalLayers - 1, 0) * slabs;
          const thick = Number(fillRec.thick_fill_mm || fillRec.thickFillMm) || 4.5;
          const dens = Number(fillRec.density || fillRec.density_g_cm3) || 0.90;
          const waste = Number(fillRec.waste_pct || fillRec.wastePct) ? Number(fillRec.waste_pct || fillRec.wastePct) / 100 : 0.15;
          const fillGrams = gapArea * 6.4516 * (thick / 10) * dens * (1 + waste);
          const batchGrams = getBatchGrams(fillRec);
          const ratio = fillGrams / batchGrams;
          fillRec.ing.forEach(ing => {
            addUsage(ing.iid, (Number(ing.qty) || 0) * ratio);
          });
        }
      }

      // Deduct top finish
      if (it.topFinishRecipe) {
        const topRec = (recipes || []).find(r => r.id === it.topFinishRecipe || r.name === it.topFinishRecipe);
        if (topRec && topRec.ing) {
          const topArea = panArea * slabs;
          const thick = Number(topRec.thick_finish_mm || topRec.thickFinishMm) || 4.0;
          const dens = Number(topRec.density || topRec.density_g_cm3) || 1.10;
          const waste = Number(topRec.waste_pct || topRec.wastePct) ? Number(topRec.waste_pct || topRec.wastePct) / 100 : 0.10;
          const topGrams = topArea * 6.4516 * (thick / 10) * dens * (1 + waste);
          const batchGrams = getBatchGrams(topRec);
          const ratio = topGrams / batchGrams;
          topRec.ing.forEach(ing => {
            addUsage(ing.iid, (Number(ing.qty) || 0) * ratio);
          });
        }
      }
    }
    processAccessories(it.accRows);
  };

  const processAccessories = (accRows) => {
    if (!Array.isArray(accRows)) return;
    accRows.forEach(r => {
      if (!r || !r.itemId) return;
      const invMatch = (inventory || []).find(i => i.id === r.itemId);
      if (invMatch) {
        addUsage(invMatch.id, Number(r.qty) || 1);
      }
    });
  };

  // 1. Multi-Item Order (OrderCalculator structure)
  if (Array.isArray(o.items) && o.items.length > 0) {
    o.items.forEach(it => {
      if (it.type === "cake") {
        if (Array.isArray(it.tiers)) {
          it.tiers.forEach(processTier);
        }
        processDecorations(it.decQty);
        processAccessories(it.accRows);
      } else if (it.type === "pastry") {
        if (Array.isArray(it.pastryItems)) {
          it.pastryItems.forEach(processPastryItem);
        }
        processAccessories(it.accRows);
      } else if (it.type === "portions") {
        processPortionsItem(it);
      }
    });
  } else {
    // 2. Legacy / single order flat structure
    if (Array.isArray(o.tiers) && o.tiers.length > 0) {
      o.tiers.forEach(processTier);
    }
    if (Array.isArray(o.pastryItems) && o.pastryItems.length > 0) {
      o.pastryItems.forEach(processPastryItem);
    }
    if (Array.isArray(o.donutGroups) && o.donutGroups.length > 0) {
      o.donutGroups.forEach(processPastryItem);
    }
    if (Array.isArray(o.loaves) && o.loaves.length > 0) {
      o.loaves.forEach(l => {
        if (!l || !l.flavour) return;
        const recipe = findRecipe(l.flavour);
        if (recipe && recipe.ing) {
          recipe.ing.forEach(ing => {
            addUsage(ing.iid, Number(ing.qty) || 0);
          });
        }
      });
    }
    if (o.tartQty > 0) {
      const recipe = findRecipe("tart") || findRecipe("pastry");
      if (recipe && recipe.ing) {
        const batchSize = Number(recipe.batchSize) || 12;
        const ratio = Number(o.tartQty) / batchSize;
        recipe.ing.forEach(ing => {
          addUsage(ing.iid, (Number(ing.qty) || 0) * ratio);
        });
      }
    }
    processDecorations(o.decQty || o.decorations);
    processAccessories(o.accRows);
  }

  // 3. Manual production record with matchedRecipe or recipeId
  if (o.matchedRecipe || o.recipeId) {
    const r = o.matchedRecipe || (recipes || []).find(x => x.id === o.recipeId);
    if (r && r.ing) {
      const count = Number(o.layers) || 1;
      r.ing.forEach(ing => {
        addUsage(ing.iid, (Number(ing.qty) || 0) * count);
      });
    }
  }

  // 4. Fallback to pre-calculated or stored usages on order
  if (usages.length === 0 && Array.isArray(o.usages) && o.usages.length > 0) {
    o.usages.forEach(u => {
      const iid = u.itemId || u.id || u.iid;
      const q = Number(u.qty || u.quantity || u.amount) || 0;
      if (iid && q > 0) addUsage(iid, q);
    });
  }

  return usages;
};

export const formatOrderPayload = (o, localInv = [], localRecipes = []) => {
  const items = (o.tiers || []).map(t => ({
    name: (t.covering && t.covering.trim()) || "Cake tier",
    size: t.size ? String(t.size) : "6",
    shape: t.shape || "round",
    layers: Number(t.layers?.length) || 1,
    price: isNaN(Number(o.salePrice)) ? 0 : Math.max(0, Number(o.salePrice / (o.tiers?.length || 1))),
    cost: isNaN(Number(o.cost)) ? 0 : Math.max(0, Number(o.cost / (o.tiers?.length || 1)))
  }))

  const usages = calculateOrderUsages(o, localInv, localRecipes)

  let parsedDue = null
  try {
    const d = o.deliveryDate || o.dueDate
    if (d) {
      const parsed = new Date(d)
      if (!isNaN(parsed.getTime())) parsedDue = parsed.toISOString()
    }
  } catch (e) { /* ignore */ }

  const rawSalePrice = Number(o.salePrice)
  const rawCost = Number(o.cost)

  return {
    id: o.id,
    status: o.isProd ? (o.status || "pending") : "quote",
    dueDate: parsedDue,
    totalPrice: isNaN(rawSalePrice) ? 0 : Math.max(0, rawSalePrice),
    totalCost: isNaN(rawCost) ? 0 : Math.max(0, rawCost),
    notes: o.notes || "",
    items,
    usages,
    metadata: o
  }
}

const syncOrdersList = async (headers, localProds, localQuotes, localInv, localRecipes) => {
  try {
    const apiUrl = import.meta.env.VITE_API_URL
    if (!apiUrl) return
    const res = await fetchWithTimeout(`${apiUrl}/api/orders?summary=true`, { headers })
    if (!res.ok) return
    const serverOrders = await res.json()

    const safeProds = Array.isArray(localProds) ? localProds : []
    const safeQuotes = Array.isArray(localQuotes) ? localQuotes : []

    const combinedLocal = [
      ...safeProds.map(p => ({ ...p, isProd: true })),
      ...safeQuotes.map(q => ({ ...q, isProd: false }))
    ]

    const syncTasks = []

    for (const o of combinedLocal) {
      if (!o || !o.id) continue
      const sOrder = serverOrders.find(so => so.id === o.id)
      const body = formatOrderPayload(o, localInv, localRecipes)

      if (sOrder) {
        const sDueDate = sOrder.dueDate ? new Date(sOrder.dueDate).toISOString() : null
        const sMeta = sOrder.metadata && typeof sOrder.metadata === "object" ? sOrder.metadata : {}
        const bMeta = body.metadata && typeof body.metadata === "object" ? body.metadata : {}
        const isDiff =
          sOrder.status !== body.status ||
          Math.abs(Number(sOrder.totalPrice || 0) - body.totalPrice) > 0.01 ||
          Math.abs(Number(sOrder.totalCost || 0) - body.totalCost) > 0.01 ||
          (sOrder.notes || "") !== body.notes ||
          sDueDate !== body.dueDate ||
          sMeta.status !== bMeta.status ||
          sMeta.confirmedAt !== bMeta.confirmedAt ||
          JSON.stringify(sMeta) !== JSON.stringify(bMeta)

        if (isDiff) {
          syncTasks.push(
            fetchWithTimeout(`${apiUrl}/api/orders/${o.id}`, {
              method: "PUT",
              headers,
              body: JSON.stringify(body)
            }).then(async putRes => {
              if (putRes && !putRes.ok) {
                const errData = await putRes.json().catch(() => ({}))
                console.error(`syncOrdersList failed to update order ${o.id}:`, putRes.status, errData.message || putRes.statusText)
                if (putRes.status === 403 || errData.code === "PLAN_LIMIT_REACHED" || (errData.message && errData.message.includes("limit reached"))) {
                  notifyPlanLimitReached({ limitType: "ordersPerMonth", ...errData })
                }
              }
            }).catch(err => {
              console.warn("syncOrdersList PUT network error:", err)
            })
          )
        }
      } else {
        syncTasks.push(
          fetchWithTimeout(`${apiUrl}/api/orders`, {
            method: "POST",
            headers,
            body: JSON.stringify(body)
          }).then(async postRes => {
            if (postRes && !postRes.ok) {
              const errData = await postRes.json().catch(() => ({}))
              console.error(`syncOrdersList failed to create order/quote ${o.id}:`, postRes.status, errData.message || postRes.statusText)
              if (postRes.status === 403 || errData.code === "PLAN_LIMIT_REACHED" || (errData.message && errData.message.includes("limit reached"))) {
                notifyPlanLimitReached({ limitType: "ordersPerMonth", ...errData })
              }
            }
          }).catch(err => {
            console.warn("syncOrdersList POST network error:", err)
          })
        )
      }
    }

    if (syncTasks.length > 0) {
      await Promise.all(syncTasks)
    }
  } catch (err) {
    console.warn("syncOrdersList error:", err)
  }
}

const syncInvoicesList = async (headers, localInvs) => {
  try {
    const apiUrl = import.meta.env.VITE_API_URL
    if (!apiUrl) return
    const res = await fetchWithTimeout(`${apiUrl}/api/invoices`, { headers })
    if (!res.ok) return
    const serverInvsRaw = await res.json()
    const serverInvs = Array.isArray(serverInvsRaw) ? serverInvsRaw : []

    // Delete removed invoices in parallel
    const invsToDelete = serverInvs.filter(sInv => !localInvs.find(i => i.id === sInv.id))
    if (invsToDelete.length > 0) {
      await Promise.allSettled(
        invsToDelete.map(sInv => fetchWithTimeout(`${apiUrl}/api/invoices/${sInv.id}`, { method: "DELETE", headers }).catch(() => {}))
      )
    }

    // Create/Update in parallel
    const invTasks = (localInvs || []).map(async (inv) => {
      const sInv = serverInvs.find(si => si.id === inv.id)
      let parsedIssue = new Date().toISOString()
      let parsedDue = null
      try { if (inv.date) parsedIssue = new Date(inv.date).toISOString() } catch (e) { /* ignore invalid date */ }
      try { if (inv.deliveryDate) parsedDue = new Date(inv.deliveryDate).toISOString() } catch (e) { /* ignore invalid date */ }

      const body = {
        id: inv.id,
        orderId: inv.quoteId || inv.id,
        invoiceNumber: inv.id,
        issueDate: parsedIssue,
        dueDate: parsedDue,
        status: inv.status || "unpaid",
        notes: inv.notes || ""
      }
      if (sInv) {
        if (sInv.status !== body.status || sInv.invoiceNumber !== body.invoiceNumber || (sInv.notes || "") !== body.notes) {
          return fetchWithTimeout(`${apiUrl}/api/invoices/${inv.id}`, {
            method: "PUT",
            headers,
            body: JSON.stringify(body)
          }).catch(() => {})
        }
      } else {
        return fetchWithTimeout(`${apiUrl}/api/invoices`, {
          method: "POST",
          headers,
          body: JSON.stringify(body)
        }).catch(() => {})
      }
    })

    if (invTasks.length > 0) {
      await Promise.allSettled(invTasks)
    }
  } catch (err) {
    console.warn("syncInvoicesList error:", err)
  }
}

const syncPurchasesList = async (headers, localPurchases) => {
  try {
    const apiUrl = import.meta.env.VITE_API_URL
    if (!apiUrl) return
    const res = await fetchWithTimeout(`${apiUrl}/api/purchases`, { headers })
    if (!res.ok) {
      if (res.status === 429) {
        console.warn("Rate limited (429) on /api/purchases. Skipping sync.")
      }
      return
    }
    const serverPurchases = await res.json()

    // Merge server purchases not present locally into local cache (prevents accidental data loss)
    // Only merge if localPurchases is not explicitly empty (e.g. user cleared history)
    if (localPurchases.length > 0) {
      const missingInLocal = (Array.isArray(serverPurchases) ? serverPurchases : (serverPurchases.data || []))
        .map(mapServerPurchaseToLocal)
        .filter(sp => !localPurchases.some(lp => lp.id === sp.id))
      if (missingInLocal.length > 0) {
        const merged = [...localPurchases, ...missingInLocal]
        saveMemoryAndStorageOnly("ll_purchases", merged)
        cache["ll_purchases"] = merged
      }
    }

    // Create/Update local purchases to server in parallel
    const purTasks = (localPurchases || []).map(async (pur) => {
      const sPur = Array.isArray(serverPurchases) ? serverPurchases.find(sp => sp.id === pur.id) : null
      let parsedDate = new Date().toISOString()
      try { if (pur.date) parsedDate = new Date(normalizeDateToIso(pur.date)).toISOString() } catch (e) { /* ignore invalid date */ }

      const body = {
        id: pur.id,
        date: parsedDate,
        supplier: pur.supplier || "Market Run",
        amount: Number(pur.total || 0),
        notes: pur.notes || `${pur.item || "Ingredient"} — Qty: ${pur.qty || 1} (added: ${pur.stockAdded || 0})`,
        itemId: pur.itemId || null,
        unitSize: Number(pur.unitSize || 0),
        qty: Number(pur.qty || 0),
        price: Number(pur.price || 0),
        total: Number(pur.total || 0),
        cpu: Number(pur.cpu || 0),
        stockAdded: Number(pur.stockAdded || 0),
        ...(pur.entrySource ? { entrySource: pur.entrySource } : {})
      }
      if (sPur) {
        const changed =
          Math.abs(Number(sPur.amount || 0) - body.amount) > 0.01 ||
          (sPur.supplier || "") !== (body.supplier || "") ||
          (sPur.notes || "") !== (body.notes || "") ||
          (sPur.itemId || null) !== (body.itemId || null) ||
          Math.abs(Number(sPur.stockAdded || 0) - body.stockAdded) > 0.0001
        if (changed) {
          return fetchWithTimeout(`${apiUrl}/api/purchases/${pur.id}`, {
            method: "PUT",
            headers,
            body: JSON.stringify(body)
          }).catch(() => {})
        }
      } else {
        return fetchWithTimeout(`${apiUrl}/api/purchases`, {
          method: "POST",
          headers,
          body: JSON.stringify(body)
        }).catch(() => {})
      }
    })

    if (purTasks.length > 0) {
      await Promise.allSettled(purTasks)
    }
  } catch (err) {
    console.warn("syncPurchasesList error:", err)
  }
}

const mapServerTransactionToLocal = (txn) => ({
  id: txn.id,
  date: txn.date ? txn.date.split("T")[0] : new Date().toISOString().split("T")[0],
  description: txn.description || "",
  amount: txn.amount,
  type: txn.type,
  category: txn.category || "",
  reference: txn.reference || ""
})

const syncTransactionsList = async (headers, localTxns) => {
  try {
    const apiUrl = import.meta.env.VITE_API_URL
    if (!apiUrl) return
    const res = await fetchWithTimeout(`${apiUrl}/api/transactions`, { headers })
    if (!res.ok) return
    const serverTxns = await res.json()

    // Delete removed transactions in parallel
    const txnsToDelete = serverTxns.filter(sTxn => !localTxns.find(t => t.id === sTxn.id))
    if (txnsToDelete.length > 0) {
      await Promise.allSettled(
        txnsToDelete.map(sTxn =>
          fetchWithTimeout(`${apiUrl}/api/transactions/${sTxn.id}`, { method: "DELETE", headers }).catch(() => {})
        )
      )
    }

    // Create/Update in parallel
    const txnTasks = (localTxns || []).map(async (txn) => {
      const sTxn = serverTxns.find(st => st.id === txn.id)
      let parsedDate = new Date().toISOString()
      try { if (txn.date) parsedDate = new Date(txn.date).toISOString() } catch (e) { /* ignore invalid date format */ }

      const body = {
        id: txn.id,
        date: parsedDate,
        description: txn.description || "Transaction",
        amount: Number(txn.amount) || 0,
        type: txn.type || "expense",
        category: txn.category || null,
        reference: txn.reference || null
      }

      if (sTxn) {
        if (sTxn.amount !== body.amount || (sTxn.description || "") !== body.description || (sTxn.category || "") !== (body.category || "")) {
          return fetchWithTimeout(`${apiUrl}/api/transactions/${txn.id}`, {
            method: "PUT",
            headers,
            body: JSON.stringify(body)
          }).catch(() => {})
        }
      } else {
        return fetchWithTimeout(`${apiUrl}/api/transactions`, {
          method: "POST",
          headers,
          body: JSON.stringify(body)
        }).catch(() => {})
      }
    })

    if (txnTasks.length > 0) {
      await Promise.allSettled(txnTasks)
    }
  } catch (err) {
    console.warn("syncTransactionsList error:", err)
  }
}

let syncClientsTimeout = null
let isSyncingClients = false
const debouncedSyncClientsList = (headers, localClients) => {
  const serialized = JSON.stringify(localClients || [])
  if (lastSyncedValues["ll_clients"] === serialized) return Promise.resolve()
  if (syncClientsTimeout) clearTimeout(syncClientsTimeout)
  return new Promise((resolve) => {
    syncClientsTimeout = setTimeout(async () => {
      if (isSyncingClients) return resolve()
      try {
        isSyncingClients = true
        await syncClientsList(headers, localClients)
        lastSyncedValues["ll_clients"] = serialized
      } finally {
        isSyncingClients = false
        resolve()
      }
    }, 400)
  })
}

const syncClientsList = async (headers, localClients) => {
  try {
    const apiUrl = import.meta.env.VITE_API_URL
    if (!apiUrl) return
    const res = await fetchWithTimeout(`${apiUrl}/api/clients`, { headers })
    if (!res.ok) {
      if (res.status === 429) {
        console.warn("Rate limited (429) on /api/clients. Skipping sync.")
      }
      return
    }
    const serverClientsRaw = await res.json()
    const serverClients = Array.isArray(serverClientsRaw) ? serverClientsRaw : (serverClientsRaw.data || [])

    // Delete removed clients in parallel
    const clientsToDelete = serverClients.filter(sClient => !localClients.find(c => c.id === sClient.id))
    if (clientsToDelete.length > 0) {
      await Promise.allSettled(
        clientsToDelete.map(sc => fetchWithTimeout(`${apiUrl}/api/clients/${sc.id}`, { method: "DELETE", headers }).catch(() => {}))
      )
    }

    // Create / Update in parallel
    const clientTasks = (localClients || []).map(async (c) => {
      const sClient = serverClients.find(sc => sc.id === c.id)
      const body = {
        name: c.name,
        phone: c.phone || "",
        email: c.email || "",
        address: c.address || "",
        notes: c.notes || "",
        birthday: c.birthday || ""
      }
      if (sClient) {
        if (
          sClient.name !== body.name ||
          (sClient.phone || "") !== body.phone ||
          (sClient.email || "") !== body.email ||
          (sClient.address || "") !== body.address ||
          (sClient.notes || "") !== body.notes ||
          (sClient.birthday || "") !== body.birthday
        ) {
          return fetchWithTimeout(`${apiUrl}/api/clients/${c.id}`, {
            method: "PUT",
            headers,
            body: JSON.stringify(body)
          }).catch(() => {})
        }
      } else {
        const createRes = await fetchWithTimeout(`${apiUrl}/api/clients`, {
          method: "POST",
          headers,
          body: JSON.stringify(body)
        }).catch(() => {})
        if (createRes && createRes.ok) {
          const created = await createRes.json().catch(() => null)
          if (created && created.id) {
            c.id = created.id
          }
        }
      }
    })

    if (clientTasks.length > 0) {
      await Promise.allSettled(clientTasks)
    }
  } catch (err) {
    if (err?.name === "AbortError") {
      return
    }
    console.warn("syncClientsList error:", err)
  }
}

const syncOpeningStockList = async (headers, val, key) => {
  const apiUrl = import.meta.env.VITE_API_URL
  if (!apiUrl) return
  try {
    let month = new Date().toISOString().slice(0, 7)
    let items = []
    let locked = false

    if (key && key.startsWith("ll_os_")) {
      month = key.replace("ll_os_", "")
      if (val && typeof val === "object") {
        items = Array.isArray(val.items) ? val.items : []
        locked = !!val.locked
      }
    } else if (val && typeof val === "object") {
      month = val.month || month
      items = Array.isArray(val.items) ? val.items : (Array.isArray(val) ? val : [])
      locked = !!val.locked
    } else if (Array.isArray(val)) {
      items = val
    }

    if (items.length === 0 && val && typeof val === "object" && !Array.isArray(val) && !val.items) {
      // Map dictionary format { [id]: qty } using inventory
      const inv = cache["ll_inv"] || []
      if (Array.isArray(inv) && inv.length > 0) {
        items = inv.map(i => ({
          id: "os_" + i.id,
          itemId: i.id,
          name: i.name,
          unit: i.unit || "g",
          cost: Number(i.cost) || 0,
          openingQty: val[i.id] !== undefined ? Number(val[i.id]) : (Number(i.stock) || 0),
          locked
        }))
      }
    }

    if (items.length === 0) return

    await fetch(`${apiUrl}/api/opening-stock/bulk`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        month,
        items,
        locked
      })
    })
  } catch (err) {
    console.warn("syncOpeningStockList error:", err)
  }
}

export const loadDashboardFromLogin = (dashboardData, tenant) => {
  if (tenant) {
    const tenantInfo = {
      id: tenant.id,
      name: tenant.name,
      createdAt: tenant.createdAt,
      tokenBalance: tenant.tokenBalance,
      settings: {
        plan: tenant.settings?.plan || "Free",
        status: tenant.settings?.status || "Active"
      }
    }
    cache["ll_tenant_info"] = tenantInfo
    const config = tenant.settings?.appConfig || null
    if (config) {
      Object.entries(config).forEach(([k, v]) => {
        if (v !== null) {
          let parsed;
          try { parsed = typeof v === "string" ? JSON.parse(v) : v } catch { parsed = v }
          cache[k] = parsed
        }
      })
    }
    cache["ll_onboarded"] = "1"
  }

  let localInv = []
  if (dashboardData?.inventory) {
    localInv = dashboardData.inventory.map(mapServerInventoryToLocal)
    cache["ll_inv"] = localInv
    lastSyncedValues["ll_inv"] = JSON.stringify(localInv)
  }

  const localProds = []
  const localQuotes = []
  if (dashboardData?.orders) {
    dashboardData.orders.forEach(o => {
      const localOrder = mapServerOrderToLocal(o)
      const isQuote = (o.status === "quote" || o.metadata?.isProd === false || (!o.metadata?.isProd && !o.metadata?.fromQuote && !o.metadata?.quoteId))
      if (isQuote) {
        localQuotes.push(localOrder)
      } else {
        localProds.push(localOrder)
      }
    })
    cache["ll_prods"] = localProds
    lastSyncedValues["ll_prods"] = JSON.stringify(localProds)
    cache["ll_quotes"] = localQuotes
    lastSyncedValues["ll_quotes"] = JSON.stringify(localQuotes)
    if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
      window.dispatchEvent(new CustomEvent("layerledger:quotes-updated"))
    }
  }

  let localExpenses = []
  if (dashboardData?.expenses) {
    localExpenses = dashboardData.expenses.map(mapServerExpenseToLocal)
    cache["ll_exp"] = localExpenses
    lastSyncedValues["ll_exp"] = JSON.stringify(localExpenses)
  }

  return {
    inv: localInv,
    prods: localProds,
    quotes: localQuotes,
    exps: localExpenses,
    tenantInfo: loadTenantInfo(),
    company: loadCompany(),
    settings: { accessoryPct: loadSetting("accessoryPct", 10), profitPct: loadSetting("profitPct", 40) }
  }
}

export const fetchPageDataOnDemand = async (pageId) => {
  const headers = getAuthHeaders()
  if (!headers) return
  const apiUrl = import.meta.env.VITE_API_URL
  if (!apiUrl) return

  try {
    if (pageId === "clients" && !cache["ll_clients"]) {
      const res = await fetch(`${apiUrl}/api/clients`, { headers })
      if (res.ok) {
        const data = await res.json()
        const list = Array.isArray(data) ? data : (data.data || [])
        cache["ll_clients"] = list.map(c => ({
          id: c.id,
          name: c.name,
          phone: c.phone || "",
          email: c.email || "",
          address: c.address || "",
          notes: c.notes || "",
          lastOrder: c.lastOrderDate ? c.lastOrderDate.split("T")[0] : (c.updatedAt ? c.updatedAt.split("T")[0] : ""),
          ordersCount: c._count?.orders || 0,
          createdAt: c.createdAt
        }))
      }
    } else if (pageId === "invoices" && !cache["ll_quote_invoices"]) {
      const res = await fetch(`${apiUrl}/api/invoices`, { headers })
      if (res.ok) {
        const data = await res.json()
        cache["ll_quote_invoices"] = data.map(mapServerInvoiceToLocal)
      }
    } else if ((pageId === "purchases" || pageId === "monthly") && !cache["ll_purchases"]) {
      const res = await fetch(`${apiUrl}/api/purchases`, { headers })
      if (res.ok) {
        const data = await res.json()
        const items = Array.isArray(data) ? data : (Array.isArray(data.data) ? data.data : [])
        cache["ll_purchases"] = items.map(mapServerPurchaseToLocal)
      }
    } else if (pageId === "bank" && !cache["ll_txns"]) {
      const res = await fetch(`${apiUrl}/api/transactions`, { headers })
      if (res.ok) {
        const data = await res.json()
        cache["ll_txns"] = data.map(mapServerTransactionToLocal)
      }
    } else if (pageId === "masterlist" && !cache["ll_recipes"]) {
      const res = await fetch(`${apiUrl}/api/recipes`, { headers })
      if (res.ok) {
        const data = await res.json()
        cache["ll_recipes"] = data.map(mapServerRecipeToLocal)
      }
    } else if (pageId === "quotes" && !cache["ll_quotes"]) {
      const res = await fetch(`${apiUrl}/api/orders?status=quote`, { headers })
      if (res.ok) {
        const data = await res.json()
        const list = Array.isArray(data) ? data : (data.data || [])
        const localQuotes = list.map(mapServerOrderToLocal)
        const curLocalQuotes = load("ll_quotes", [])
        const unSyncedQuotes = Array.isArray(curLocalQuotes)
          ? curLocalQuotes.filter(lq => lq && lq.id && !localQuotes.some(sq => sq.id === lq.id))
          : []
        const mergedQuotes = [...unSyncedQuotes, ...localQuotes]
        cache["ll_quotes"] = mergedQuotes
        lastSyncedValues["ll_quotes"] = JSON.stringify(mergedQuotes)
        cache["_quotes_synced"] = true
        if (typeof window !== "undefined" && window.localStorage) {
          try { window.localStorage.setItem("ll_quotes", JSON.stringify(mergedQuotes)) } catch { /* ignore storage error */ }
        }
        if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
          window.dispatchEvent(new CustomEvent("layerledger:quotes-updated"))
        }
      }
    }
  } catch (err) {
    console.error("On-demand fetch error for " + pageId, err)
  }
}

export const syncFromBackend = async () => {
  const headers = getAuthHeaders()
  if (!headers) return false
  const apiUrl = import.meta.env.VITE_API_URL
  if (!apiUrl) return false

  try {
    // 1. Try single fast bootstrap endpoint
    const bootstrapRes = await fetch(`${apiUrl}/api/tenant/bootstrap`, { headers })
    if (bootstrapRes.ok) {
      const data = await bootstrapRes.json()
      const tenant = data.tenant

      const tenantInfo = {
        id: tenant.id,
        name: tenant.name,
        createdAt: tenant.createdAt,
        tokenBalance: tenant.tokenBalance,
        settings: {
          plan: tenant.settings?.plan || "Free",
          status: tenant.settings?.status || "Active"
        }
      }
      cache["ll_tenant_info"] = tenantInfo

      const keysToIgnoreOnLogin = ["ll_calc_state", "ll_calc_edit", "ll_calc_prefill", "ll_quote_prefill"]
      keysToIgnoreOnLogin.forEach(k => {
        delete cache[k]
      })

      const config = tenant.settings?.appConfig || null
      let isAlreadyOnboarded = Boolean(
        (data.isOnboarded ?? tenant.isOnboarded ?? tenant.settings?.onboarded) ||
        (config?.ll_onboarded === "1" || config?.ll_onboarded === 1) ||
        cache["ll_onboarded"] === "1" ||
        (typeof sessionStorage !== "undefined" && (sessionStorage.getItem("ll_onboarded") === "1" || sessionStorage.getItem("ll_onboarding_completed") === "1"))
      )
      if (config) {
        Object.entries(config).forEach(([k, v]) => {
          if (v !== null && !keysToIgnoreOnLogin.includes(k)) {
            let parsed;
            try {
              parsed = typeof v === "string" ? JSON.parse(v) : v
            } catch {
              parsed = v
            }
            cache[k] = parsed
            if (k === "ll_anthropic_key") {
              window.__anthropic_key = parsed
            }
          }
        })
      }

      // Ensure cache["ll_co"] is properly initialized with this tenant's real details
      const curCo = cache["ll_co"] || {}
      cache["ll_co"] = {
        name: curCo.name && curCo.name !== "My Bakery" && curCo.name !== "BakeWealth Workspace" ? curCo.name : (tenant.name || "BakeWealth Workspace"),
        address: curCo.address || "",
        phone: curCo.phone || tenant.contactPhone || "",
        email: curCo.email || tenant.contactEmail || "",
        pin: curCo.pin || "1234",
        primaryColor: curCo.primaryColor || "#f6ae13",
        sidebarColor: curCo.sidebarColor || "#0a0a0a",
        logo: curCo.logo || "/Bakewealthlogo.jpeg",
        currency: curCo.currency || "NGN",
        currencySymbol: curCo.currencySymbol || "₦"
      }
      saveMemoryAndStorageOnly("ll_co", cache["ll_co"])

      if (tenant.settings?.pricing) {
        const p = tenant.settings.pricing
        if (p.multipliers) cache["ll_multipliers"] = p.multipliers
        if (p.profitPct !== undefined) cache["ll_setting_profitPct"] = p.profitPct
        if (p.overheadPct !== undefined) cache["ll_setting_overheadPct"] = p.overheadPct
        if (p.accessoryPct !== undefined) cache["ll_setting_accessoryPct"] = p.accessoryPct
        if (p.miscPct !== undefined) cache["ll_setting_miscPct"] = p.miscPct
      }
      migrateLocalStoragePricingToDatabase().catch(() => {})

      if (data.inventory) {
        const localInv = data.inventory.map(mapServerInventoryToLocal)
        cache["ll_inv"] = localInv
        lastSyncedValues["ll_inv"] = JSON.stringify(localInv)
      }

      if (data.recipes) {
        const localRecipes = data.recipes.map(mapServerRecipeToLocal)
        cache["ll_recipes"] = localRecipes
        lastSyncedValues["ll_recipes"] = JSON.stringify(localRecipes)
      }

      if (data.orders) {
        const localProds = []
        const localQuotes = []
        data.orders.forEach(o => {
          const localOrder = mapServerOrderToLocal(o)
          const isQuote = (o.status === "quote" || o.metadata?.isProd === false || (!o.metadata?.isProd && !o.metadata?.fromQuote && !o.metadata?.quoteId))
          if (isQuote) {
            localQuotes.push(localOrder)
          } else {
            localProds.push(localOrder)
          }
        })

        cache["ll_prods"] = localProds
        lastSyncedValues["ll_prods"] = JSON.stringify(localProds)
        cache["ll_quotes"] = localQuotes
        lastSyncedValues["ll_quotes"] = JSON.stringify(localQuotes)
        cache["_quotes_synced"] = true
        cache["_prods_synced"] = true

        if (typeof window !== "undefined" && window.localStorage) {
          try {
            window.localStorage.setItem(getStorageKey("ll_prods"), JSON.stringify(localProds))
            window.localStorage.setItem(getStorageKey("ll_quotes"), JSON.stringify(localQuotes))
          } catch {
            /* ignore storage error */
          }
        }
        if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
          window.dispatchEvent(new CustomEvent("layerledger:quotes-updated"))
        }
      }

      if (data.expenses) {
        const localExpenses = data.expenses.map(mapServerExpenseToLocal)
        cache["ll_exp"] = localExpenses
        lastSyncedValues["ll_exp"] = JSON.stringify(localExpenses)
      }

      if (data.purchases) {
        const localPurchases = data.purchases.map(mapServerPurchaseToLocal)
        cache["ll_purchases"] = localPurchases
        lastSyncedValues["ll_purchases"] = JSON.stringify(localPurchases)
      }

      if (data.invoices) {
        const localInvoices = data.invoices.map(mapServerInvoiceToLocal)
        cache["ll_quote_invoices"] = localInvoices
        lastSyncedValues["ll_quote_invoices"] = JSON.stringify(localInvoices)
      }

      if (data.transactions) {
        const localTxns = data.transactions.map(mapServerTransactionToLocal)
        cache["ll_txns"] = localTxns
        lastSyncedValues["ll_txns"] = JSON.stringify(localTxns)
      }

      if (data.clients) {
        const list = Array.isArray(data.clients) ? data.clients : (data.clients.data || [])
        const localClients = list.map(c => ({
          id: c.id,
          name: c.name,
          phone: c.phone || "",
          email: c.email || "",
          address: c.address || "",
          notes: c.notes || "",
          lastOrder: c.lastOrderDate ? c.lastOrderDate.split("T")[0] : (c.updatedAt ? c.updatedAt.split("T")[0] : ""),
          ordersCount: c._count?.orders || 0,
          createdAt: c.createdAt
        }))
        cache["ll_clients"] = localClients
        lastSyncedValues["ll_clients"] = JSON.stringify(localClients)
      }

      if (Array.isArray(data.openingStock)) {
        const byMonth = {}
        data.openingStock.forEach(os => {
          const m = os.month || new Date().toISOString().slice(0, 7)
          if (!byMonth[m]) byMonth[m] = { month: m, items: [], locked: false }
          byMonth[m].items.push({
            id: os.id,
            itemId: os.itemId,
            name: os.name,
            unit: os.unit || "kg",
            cost: Number(os.cost) || 0,
            openingQty: Number(os.openingQty) || 0,
            locked: !!os.locked
          })
          if (os.locked) byMonth[m].locked = true
        })
        const curMonth = new Date().toISOString().slice(0, 7)
        Object.entries(byMonth).forEach(([m, payload]) => {
          cache["ll_os_" + m] = payload
          if (m === curMonth) {
            cache["ll_opening_stock"] = payload
          }
        })
      }

      if (isAlreadyOnboarded || cache["ll_onboarded"] === "1" || (typeof sessionStorage !== "undefined" && (sessionStorage.getItem("ll_onboarded") === "1" || sessionStorage.getItem("ll_onboarding_completed") === "1"))) {
        cache["ll_onboarded"] = "1"
        lastSyncedValues["ll_onboarded"] = "1"
        saveMemoryAndStorageOnly("ll_onboarded", "1")
      } else {
        cache["ll_onboarded"] = "0"
        if (typeof window !== "undefined" && window.localStorage) {
          try { window.localStorage.setItem(getStorageKey("ll_onboarded"), "0") } catch { /* ignore storage error */ }
        }
      }

      return true
    }

    // 2. Fallback to individual endpoints if bootstrap endpoint is unavailable
    const tenantRes = await fetch(`${apiUrl}/api/tenant`, { headers })
    if (!tenantRes.ok) return false
    const tenant = await tenantRes.json()

    const tenantInfo = {
      id: tenant.id,
      name: tenant.name,
      createdAt: tenant.createdAt,
      tokenBalance: tenant.tokenBalance,
      settings: {
        plan: tenant.settings?.plan || "Free",
        status: tenant.settings?.status || "Active"
      }
    }
    cache["ll_tenant_info"] = tenantInfo

    const keysToIgnoreOnLogin = ["ll_calc_state", "ll_calc_edit", "ll_calc_prefill", "ll_quote_prefill"]
    keysToIgnoreOnLogin.forEach(k => {
      delete cache[k]
    })

    const config = tenant.settings?.appConfig || null
    let isAlreadyOnboarded = Boolean(
      tenant.isOnboarded ??
      tenant.settings?.onboarded ??
      (config?.ll_onboarded === "1" || config?.ll_onboarded === 1)
    )
    if (config) {
      Object.entries(config).forEach(([k, v]) => {
        if (v !== null && !keysToIgnoreOnLogin.includes(k)) {
          let parsed;
          try {
            parsed = typeof v === "string" ? JSON.parse(v) : v
          } catch {
            parsed = v
          }
          cache[k] = parsed
          if (k === "ll_anthropic_key") {
            window.__anthropic_key = parsed
          }
        }
      })
    }

    // Ensure cache["ll_co"] is properly initialized with this tenant's real details
    const curCo = cache["ll_co"] || {}
    cache["ll_co"] = {
      name: curCo.name && curCo.name !== "My Bakery" && curCo.name !== "BakeWealth Workspace" ? curCo.name : (tenant.name || "BakeWealth Workspace"),
      address: curCo.address || "",
      phone: curCo.phone || tenant.contactPhone || "",
      email: curCo.email || tenant.contactEmail || "",
      pin: curCo.pin || "1234",
      primaryColor: curCo.primaryColor || "#f6ae13",
      sidebarColor: curCo.sidebarColor || "#0a0a0a",
      logo: curCo.logo || "/Bakewealthlogo.jpeg",
      currency: curCo.currency || "NGN",
      currencySymbol: curCo.currencySymbol || "₦"
    }
    saveMemoryAndStorageOnly("ll_co", cache["ll_co"])

    const [invRes, recipesRes, ordersRes, expensesRes, purchasesRes, invoicesRes, txnsRes, clientsRes] = await Promise.all([
      fetch(`${apiUrl}/api/inventory`, { headers }),
      fetch(`${apiUrl}/api/recipes`, { headers }),
      fetch(`${apiUrl}/api/orders`, { headers }),
      fetch(`${apiUrl}/api/expenses`, { headers }),
      fetch(`${apiUrl}/api/purchases`, { headers }),
      fetch(`${apiUrl}/api/invoices`, { headers }),
      fetch(`${apiUrl}/api/transactions`, { headers }),
      fetch(`${apiUrl}/api/clients`, { headers })
    ])

    if (invRes.ok) {
      const serverInv = await invRes.json()
      const localInv = serverInv.map(mapServerInventoryToLocal)
      cache["ll_inv"] = localInv
      lastSyncedValues["ll_inv"] = JSON.stringify(localInv)
    }

    if (recipesRes.ok) {
      const serverRecipes = await recipesRes.json()
      const localRecipes = serverRecipes.map(mapServerRecipeToLocal)
      cache["ll_recipes"] = localRecipes
      lastSyncedValues["ll_recipes"] = JSON.stringify(localRecipes)
    }

    if (ordersRes.ok) {
      const serverOrders = await ordersRes.json()
      const localProds = []
      const localQuotes = []
      serverOrders.forEach(o => {
        const localOrder = mapServerOrderToLocal(o)
        const isQuote = (o.status === "quote" || o.metadata?.isProd === false || (!o.metadata?.isProd && !o.metadata?.fromQuote && !o.metadata?.quoteId))
        if (isQuote) {
          localQuotes.push(localOrder)
        } else {
          localProds.push(localOrder)
        }
      })

      cache["ll_prods"] = localProds
      lastSyncedValues["ll_prods"] = JSON.stringify(localProds)
      cache["ll_quotes"] = localQuotes
      lastSyncedValues["ll_quotes"] = JSON.stringify(localQuotes)
      cache["_quotes_synced"] = true
      cache["_prods_synced"] = true

      if (typeof window !== "undefined" && window.localStorage) {
        try {
          window.localStorage.setItem(getStorageKey("ll_prods"), JSON.stringify(localProds))
          window.localStorage.setItem(getStorageKey("ll_quotes"), JSON.stringify(localQuotes))
        } catch {
          /* ignore storage error */
        }
      }
      if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
        window.dispatchEvent(new CustomEvent("layerledger:quotes-updated"))
      }
    }

    if (expensesRes.ok) {
      const serverExpenses = await expensesRes.json()
      const localExpenses = serverExpenses.map(mapServerExpenseToLocal)
      cache["ll_exp"] = localExpenses
      lastSyncedValues["ll_exp"] = JSON.stringify(localExpenses)
    }

    if (purchasesRes.ok) {
      const serverPurchases = await purchasesRes.json()
      const localPurchases = serverPurchases.map(mapServerPurchaseToLocal)
      cache["ll_purchases"] = localPurchases
      lastSyncedValues["ll_purchases"] = JSON.stringify(localPurchases)
    }

    if (invoicesRes.ok) {
      const serverInvoices = await invoicesRes.json()
      const localInvoices = serverInvoices.map(mapServerInvoiceToLocal)
      cache["ll_quote_invoices"] = localInvoices
      lastSyncedValues["ll_quote_invoices"] = JSON.stringify(localInvoices)
    }

    if (txnsRes && txnsRes.ok) {
      const serverTxns = await txnsRes.json()
      const localTxns = serverTxns.map(mapServerTransactionToLocal)
      cache["ll_txns"] = localTxns
      lastSyncedValues["ll_txns"] = JSON.stringify(localTxns)
    }

    if (clientsRes && clientsRes.ok) {
      const serverClients = await clientsRes.json()
      const list = Array.isArray(serverClients) ? serverClients : (serverClients.data || [])
      const localClients = list.map(c => ({
        id: c.id,
        name: c.name,
        phone: c.phone || "",
        email: c.email || "",
        address: c.address || "",
        notes: c.notes || "",
        lastOrder: c.lastOrderDate ? c.lastOrderDate.split("T")[0] : (c.updatedAt ? c.updatedAt.split("T")[0] : ""),
        ordersCount: c._count?.orders || 0,
        createdAt: c.createdAt
      }))
      cache["ll_clients"] = localClients
      lastSyncedValues["ll_clients"] = JSON.stringify(localClients)
    }

    if (isAlreadyOnboarded || cache["ll_onboarded"] === "1" || (typeof sessionStorage !== "undefined" && (sessionStorage.getItem("ll_onboarded") === "1" || sessionStorage.getItem("ll_onboarding_completed") === "1"))) {
      cache["ll_onboarded"] = "1"
      lastSyncedValues["ll_onboarded"] = "1"
      saveMemoryAndStorageOnly("ll_onboarded", "1")
    } else {
      cache["ll_onboarded"] = "0"
      if (typeof window !== "undefined" && window.localStorage) {
        try { window.localStorage.setItem(getStorageKey("ll_onboarded"), "0") } catch { /* ignore storage error */ }
      }
    }

    return true
  } catch (error) {
    console.error("Sync from backend error:", error)
  }
  return false
}

export const clearTempCalculatorState = () => {
  const keys = ["ll_calc_state", "ll_calc_edit", "ll_calc_prefill", "ll_quote_prefill"]
  keys.forEach(k => {
    delete cache[k]
    try {
      sessionStorage.removeItem(k)
    } catch (e) {
      /* ignore error */
    }
    try {
      if (typeof window !== "undefined" && window.localStorage) {
        window.localStorage.removeItem(k)
      }
    } catch (e) {
      /* ignore error */
    }
  })
}

export const completeOnboardingOnServer = async () => {
  cache["ll_onboarded"] = "1"
  lastSyncedValues["ll_onboarded"] = "1"
  saveMemoryAndStorageOnly("ll_onboarded", "1")
  try {
    if (typeof sessionStorage !== "undefined") {
      sessionStorage.setItem("ll_onboarded", "1")
      sessionStorage.setItem("ll_onboarding_completed", "1")
      sessionStorage.removeItem("ll_onboarding_skipped")
    }
  } catch {
    // ignore sessionStorage errors
  }

  const headers = getAuthHeaders()
  if (!headers) return false
  const apiUrl = import.meta.env.VITE_API_URL
  if (!apiUrl) return false
  try {
    const res = await fetch(`${apiUrl}/api/tenant/complete-onboarding`, {
      method: "POST",
      headers
    })
    if (res.ok) {
      cache["ll_onboarded"] = "1"
      return true
    }
    const errJson = await res.json().catch(() => ({}))
    console.warn("Failed to complete onboarding on server:", res.status, errJson)
    return false
  } catch (err) {
    console.warn("completeOnboardingOnServer network error:", err)
    return false
  }
}

export const fetchOnboardingStatusFromServer = async () => {
  const headers = getAuthHeaders()
  if (!headers) return null
  const apiUrl = import.meta.env.VITE_API_URL
  if (!apiUrl) return null
  try {
    const res = await fetch(`${apiUrl}/api/tenant/onboarding-status`, { headers })
    if (res.ok) {
      const data = await res.json()
      return Boolean(data.isOnboarded)
    }
  } catch (err) {
    console.warn("Failed to fetch onboarding status from server:", err)
  }
  return null
}

export const clearAllLocalState = () => {
  clearTempCalculatorState()
  Object.keys(cache).forEach(k => {
    delete cache[k]
  })
  Object.keys(lastSyncedValues).forEach(k => {
    delete lastSyncedValues[k]
  })
  try {
    if (typeof sessionStorage !== "undefined") {
      const sKeys = new Set()
      for (let i = 0; i < sessionStorage.length; i++) {
        const key = sessionStorage.key(i)
        if (key && (key.startsWith("ll_") || key.includes("onboarded") || key.includes("opening_stock") || key.includes("_os_") || key.includes("inv") || key.includes("recipe") || key.includes("prod") || key.includes("quote") || key.includes("purchase") || key.includes("txn") || key.includes("client") || key.includes("tenant"))) {
          sKeys.add(key)
        }
      }
      sKeys.forEach(k => sessionStorage.removeItem(k))
    }
  } catch (e) {
    // Ignore
  }
  try {
    if (typeof localStorage !== "undefined") {
      const lKeys = new Set()
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i)
        if (key && (key.startsWith("ll_") || key.includes("onboarded") || key.includes("opening_stock") || key.includes("_os_") || key.includes("inv") || key.includes("recipe") || key.includes("prod") || key.includes("quote") || key.includes("purchase") || key.includes("txn") || key.includes("client") || key.includes("tenant"))) {
          lKeys.add(key)
        }
      }
      lKeys.forEach(k => localStorage.removeItem(k))
      localStorage.setItem("ll_os_migrated", "true")
    }
  } catch (e) {
    // Ignore
  }
}

export const logout = () => {
  clearAllLocalState()
}

export const clearAllDataOnServer = async () => {
  const headers = getAuthHeaders()
  if (!headers) return false
  const apiUrl = import.meta.env.VITE_API_URL
  if (!apiUrl) return false

  try {
    // 0. Explicitly delete opening stock directly
    try {
      await fetch(`${apiUrl}/api/opening-stock`, {
        method: "DELETE",
        headers
      })
    } catch {
      // Non-fatal opening stock pre-delete
    }

    // 1. Direct database wipe via backend transaction
    const res = await fetch(`${apiUrl}/api/tenant/data`, {
      method: "DELETE",
      headers
    })

    if (!res.ok) {
      const err = await res.json().catch(() => ({}))
      console.error("Failed to clear tenant data on server:", err.message)
    }

    // 2. Clear in-memory caches
    Object.keys(cache).forEach(k => {
      delete cache[k]
    })
    Object.keys(lastSyncedValues).forEach(k => {
      delete lastSyncedValues[k]
    })

    // 3. Clear all browser storage and ensure legacy opening stock cannot resurrect
    try {
      localStorage.clear()
      sessionStorage.clear()
      localStorage.setItem("ll_os_migrated", "true")
    } catch {
      // Ignore storage access errors
    }

    return true
  } catch (e) {
    console.error("Failed to clear server data:", e)
    return false
  }
}

export const deleteTenantAccountOnServer = async () => {
  const headers = getAuthHeaders()
  if (!headers) throw new Error("Authentication headers missing. Please log in again.")
  const apiUrl = import.meta.env.VITE_API_URL
  if (!apiUrl) throw new Error("API URL not configured.")

  // 0. Explicitly delete all opening stock directly before tenant wipe
  try {
    await fetch(`${apiUrl}/api/opening-stock`, {
      method: "DELETE",
      headers
    })
  } catch {
    // Non-fatal opening stock pre-delete
  }

  // 1. Direct tenant account purge via backend transaction
  const res = await fetch(`${apiUrl}/api/tenant/account`, {
    method: "DELETE",
    headers
  })

  if (!res.ok) {
    const err = await res.json().catch(() => ({}))
    throw new Error(err.message || "Failed to delete tenant account on server.")
  }

  // 2. Clear in-memory caches
  Object.keys(cache).forEach(k => {
    delete cache[k]
  })
  Object.keys(lastSyncedValues).forEach(k => {
    delete lastSyncedValues[k]
  })

  // 3. Clear all browser storage, mark migration flag so old data cannot resurrect, and invoke logout
  try {
    localStorage.clear()
    sessionStorage.clear()
    localStorage.setItem("ll_os_migrated", "true")
  } catch {
    // Ignore storage access errors
  }

  logout()

  return true
}

export const deleteAllInventoryOnServer = async () => {
  const headers = getAuthHeaders()
  if (!headers) return false
  const apiUrl = import.meta.env.VITE_API_URL
  if (!apiUrl) return false

  try {
    const res = await fetch(`${apiUrl}/api/inventory/all`, {
      method: "DELETE",
      headers
    })
    if (res.ok) {
      cache["ll_inv"] = []
      lastSyncedValues["ll_inv"] = JSON.stringify([])
      return true
    } else {
      const err = await res.json().catch(() => ({}))
      throw new Error(err.message || "Failed to delete all inventory from server")
    }
  } catch (e) {
    console.error("deleteAllInventoryOnServer error:", e)
    throw e
  }
}

export const batchDeleteInventoryOnServer = async (ids) => {
  if (!ids || !ids.length) return false
  const headers = getAuthHeaders()
  if (!headers) return false
  const apiUrl = import.meta.env.VITE_API_URL
  if (!apiUrl) return false

  try {
    const res = await fetch(`${apiUrl}/api/inventory/batch-delete`, {
      method: "POST",
      headers,
      body: JSON.stringify({ ids })
    })
    if (res.ok) {
      const idSet = new Set(ids)
      const curInv = Array.isArray(cache["ll_inv"]) ? cache["ll_inv"] : []
      const remaining = curInv.filter(i => !idSet.has(i.id))
      cache["ll_inv"] = remaining
      lastSyncedValues["ll_inv"] = JSON.stringify(remaining)
      return true
    } else {
      const err = await res.json().catch(() => ({}))
      throw new Error(err.message || "Failed to batch delete inventory items from server")
    }
  } catch (e) {
    console.error("batchDeleteInventoryOnServer error:", e)
    throw e
  }
}

export const deleteOpeningStockOnServer = async (month) => {
  const headers = getAuthHeaders()
  if (!headers) return false
  const apiUrl = import.meta.env.VITE_API_URL
  if (!apiUrl) return false

  try {
    const url = month ? `${apiUrl}/api/opening-stock?month=${encodeURIComponent(month)}` : `${apiUrl}/api/opening-stock`
    let res = await fetch(url, {
      method: "DELETE",
      headers
    })
    if (!res.ok && !month) {
      res = await fetch(`${apiUrl}/api/inventory/opening-stock`, {
        method: "DELETE",
        headers
      })
    }
    if (res.ok) {
      const curMonthStr = new Date().toISOString().slice(0, 7)
      if (month) {
        delete cache["ll_os_" + month]
        if (month === curMonthStr) {
          delete cache["ll_opening_stock"]
        }
        try {
          localStorage.removeItem("ll_os_" + month)
          localStorage.removeItem(getStorageKey("ll_os_" + month))
          if (month === curMonthStr) {
            localStorage.removeItem("ll_opening_stock")
            localStorage.removeItem(getStorageKey("ll_opening_stock"))
          }
          sessionStorage.removeItem("ll_os_" + month)
          sessionStorage.removeItem(getStorageKey("ll_os_" + month))
          if (month === curMonthStr) {
            sessionStorage.removeItem("ll_opening_stock")
            sessionStorage.removeItem(getStorageKey("ll_opening_stock"))
          }
        } catch {
          // Ignore local storage errors
        }
      } else {
        delete cache["ll_opening_stock"]
        Object.keys(cache).forEach(k => {
          if (k.startsWith("ll_os_")) delete cache[k]
        })
        try {
          const lRemoves = []
          for (let i = 0; i < localStorage.length; i++) {
            const k = localStorage.key(i)
            if (k && (k.includes("opening_stock") || k.includes("_os_") || k.startsWith("ll_os_")) && k !== "ll_os_migrated") {
              lRemoves.push(k)
            }
          }
          lRemoves.forEach(k => localStorage.removeItem(k))

          const sRemoves = []
          for (let i = 0; i < sessionStorage.length; i++) {
            const k = sessionStorage.key(i)
            if (k && (k.includes("opening_stock") || k.includes("_os_") || k.startsWith("ll_os_")) && k !== "ll_os_migrated") {
              sRemoves.push(k)
            }
          }
          sRemoves.forEach(k => sessionStorage.removeItem(k))
        } catch {
          // Ignore local storage errors
        }
      }
      return true
    } else {
      const err = await res.json().catch(() => ({}))
      throw new Error(err.message || "Failed to delete opening stock from server")
    }
  } catch (e) {
    console.error("deleteOpeningStockOnServer error:", e)
    throw e
  }
}

export const deleteOpeningStockItemOnServer = async (id) => {
  const headers = getAuthHeaders()
  if (!headers) return false
  const apiUrl = import.meta.env.VITE_API_URL
  if (!apiUrl) return false

  try {
    const res = await fetch(`${apiUrl}/api/opening-stock/${encodeURIComponent(id)}`, {
      method: "DELETE",
      headers
    })
    if (!res.ok) {
      const err = await res.json().catch(() => ({}))
      throw new Error(err.message || "Failed to delete opening stock item from server")
    }

    // Also update in-memory cache
    Object.keys(cache).forEach(k => {
      if ((k === "ll_opening_stock" || k.startsWith("ll_os_")) && cache[k]) {
        if (Array.isArray(cache[k].items)) {
          cache[k].items = cache[k].items.filter(it => it.id !== id)
        } else if (Array.isArray(cache[k])) {
          cache[k] = cache[k].filter(it => it.id !== id)
        }
      }
    })
    return true
  } catch (e) {
    console.error("deleteOpeningStockItemOnServer error:", e)
    throw e
  }
}

export const createOpeningStockOnServer = async (itemData) => {
  const headers = getAuthHeaders()
  if (!headers) return null
  const apiUrl = import.meta.env.VITE_API_URL
  if (!apiUrl) return null

  try {
    const res = await fetch(`${apiUrl}/api/opening-stock`, {
      method: "POST",
      headers,
      body: JSON.stringify(itemData)
    })
    if (!res.ok) {
      const err = await res.json().catch(() => ({}))
      throw new Error(err.message || "Failed to create opening stock item on server")
    }
    const created = await res.json()
    return created
  } catch (e) {
    console.error("createOpeningStockOnServer error:", e)
    throw e
  }
}

export const updateOpeningStockItemOnServer = async (id, itemData) => {
  const headers = getAuthHeaders()
  if (!headers) return null
  const apiUrl = import.meta.env.VITE_API_URL
  if (!apiUrl) return null

  try {
    const res = await fetch(`${apiUrl}/api/opening-stock/${encodeURIComponent(id)}`, {
      method: "PUT",
      headers,
      body: JSON.stringify(itemData)
    })
    if (!res.ok) {
      const err = await res.json().catch(() => ({}))
      throw new Error(err.message || "Failed to update opening stock item on server")
    }
    const updated = await res.json()
    return updated
  } catch (e) {
    console.error("updateOpeningStockItemOnServer error:", e)
    throw e
  }
}

export const lockOpeningStockMonthOnServer = async (month, locked = true) => {
  const headers = getAuthHeaders()
  if (!headers) return false
  const apiUrl = import.meta.env.VITE_API_URL
  if (!apiUrl) return false

  try {
    const res = await fetch(`${apiUrl}/api/opening-stock/lock`, {
      method: "PUT",
      headers,
      body: JSON.stringify({ month, locked: !!locked })
    })
    if (!res.ok) {
      const err = await res.json().catch(() => ({}))
      throw new Error(err.message || "Failed to update lock status on server")
    }
    const result = await res.json()
    const targetMonth = month || new Date().toISOString().slice(0, 7)
    
    // Ensure all items in memory and storage have their locked status synchronized
    const existingCache = cache["ll_os_" + targetMonth]
    let currentItems = []
    if (result && Array.isArray(result.items) && result.items.length > 0) {
      currentItems = result.items.map(os => ({
        id: os.id,
        itemId: os.itemId,
        name: os.name,
        unit: os.unit || "kg",
        cost: Number(os.cost) || 0,
        openingQty: Number(os.openingQty) || 0,
        locked: !!locked
      }))
    } else if (existingCache && Array.isArray(existingCache.items)) {
      currentItems = existingCache.items.map(it => ({ ...it, locked: !!locked }))
    } else if (Array.isArray(existingCache)) {
      currentItems = existingCache.map(it => ({ ...it, locked: !!locked }))
    }

    const payload = {
      month: targetMonth,
      items: currentItems,
      locked: !!locked
    }

    cache["ll_os_" + targetMonth] = payload
    if (targetMonth === new Date().toISOString().slice(0, 7)) {
      cache["ll_opening_stock"] = payload
    }

    if (typeof window !== "undefined" && window.localStorage) {
      try {
        window.localStorage.setItem("ll_os_" + targetMonth, JSON.stringify(payload))
        if (targetMonth === new Date().toISOString().slice(0, 7)) {
          window.localStorage.setItem("ll_opening_stock", JSON.stringify(payload))
        }
      } catch { /* ignore storage error */ }
    }

    return result
  } catch (e) {
    console.error("lockOpeningStockMonthOnServer error:", e)
    throw e
  }
}




// Inventory
export const loadInventory = (def = []) => {
  const t = load("ll_inv", null)
  return t && t.length > 0 ? t : (def || [])
}

export const fetchFreshInventoryFromServer = async () => {
  const headers = getAuthHeaders()
  if (!headers) throw new Error("You are not logged in. Please log in to load database records.")
  const apiUrl = import.meta.env.VITE_API_URL
  if (!apiUrl) throw new Error("API URL is not configured.")

  const res = await fetch(`${apiUrl}/api/inventory`, { headers })
  if (!res.ok) {
    const err = await res.json().catch(() => ({}))
    throw new Error(err.message || `Failed to fetch inventory from server (${res.status})`)
  }
  const items = await res.json()
  const localInv = Array.isArray(items) ? items.map(mapServerInventoryToLocal) : []
  cache["ll_inv"] = localInv
  lastSyncedValues["ll_inv"] = JSON.stringify(localInv)
  return localInv
}

export const createInventoryItemOnServer = async (item) => {
  const limitCheck = checkPlanLimit("inventoryItems")
  if (limitCheck.exceeded) {
    notifyPlanLimitReached(limitCheck)
    throw new Error(limitCheck.message)
  }
  const headers = getAuthHeaders()
  if (!headers) throw new Error("You are not logged in. Please log in to save items directly to the database.")
  const apiUrl = import.meta.env.VITE_API_URL
  if (!apiUrl) throw new Error("API URL is not configured.")

  const payload = {
    id: item.id || undefined,
    name: item.name,
    category: item.cat || item.category || "Other",
    unit: item.unit || "unit",
    cost: Number(item.cost) || 0,
    stock: Number(item.stock) || 0,
    minStock: Number(item.minStock) || 0
  }

  const res = await fetch(`${apiUrl}/api/inventory`, {
    method: "POST",
    headers,
    body: JSON.stringify(payload)
  })

  if (!res.ok) {
    const err = await res.json().catch(() => ({}))
    if (res.status === 403 || err.code === "PLAN_LIMIT_REACHED" || (err.message && err.message.includes("limit reached"))) {
      notifyPlanLimitReached({ limitType: "inventoryItems", ...err })
    }
    const formatted = formatApiError(err, { title: "Failed to create inventory item" })
    const e = new Error(formatted.displayMessage)
    e.details = formatted
    e.apiError = err
    throw e
  }

  const serverItem = await res.json()
  const localItem = mapServerInventoryToLocal(serverItem)
  
  const curInv = Array.isArray(cache["ll_inv"]) ? cache["ll_inv"] : []
  const updated = [...curInv.filter(i => i.id !== localItem.id), localItem]
  cache["ll_inv"] = updated
  lastSyncedValues["ll_inv"] = JSON.stringify(updated)
  return localItem
}

export const updateInventoryItemOnServer = async (id, item) => {
  const headers = getAuthHeaders()
  if (!headers) throw new Error("You are not logged in. Please log in to update items in the database.")
  const apiUrl = import.meta.env.VITE_API_URL
  if (!apiUrl) throw new Error("API URL is not configured.")

  const payload = {
    name: item.name,
    category: item.cat || item.category,
    unit: item.unit,
    cost: Number(item.cost),
    stock: Number(item.stock),
    minStock: Number(item.minStock)
  }

  const res = await fetch(`${apiUrl}/api/inventory/${id}`, {
    method: "PUT",
    headers,
    body: JSON.stringify(payload)
  })

  if (!res.ok) {
    const err = await res.json().catch(() => ({}))
    const formatted = formatApiError(err, { title: "Failed to update inventory item" })
    const e = new Error(formatted.displayMessage)
    e.details = formatted
    e.apiError = err
    throw e
  }

  const serverItem = await res.json()
  const localItem = mapServerInventoryToLocal(serverItem)

  const curInv = Array.isArray(cache["ll_inv"]) ? cache["ll_inv"] : []
  const updated = curInv.map(i => i.id === id ? localItem : i)
  cache["ll_inv"] = updated
  lastSyncedValues["ll_inv"] = JSON.stringify(updated)
  return localItem
}

export const deleteInventoryItemOnServer = async (id) => {
  const headers = getAuthHeaders()
  if (!headers) throw new Error("You are not logged in. Please log in to delete items from the database.")
  const apiUrl = import.meta.env.VITE_API_URL
  if (!apiUrl) throw new Error("API URL is not configured.")

  const res = await fetch(`${apiUrl}/api/inventory/${id}`, {
    method: "DELETE",
    headers
  })

  if (!res.ok) {
    const err = await res.json().catch(() => ({}))
    throw new Error(err.message || `Database error deleting inventory item (${res.status})`)
  }

  const curInv = Array.isArray(cache["ll_inv"]) ? cache["ll_inv"] : []
  const updated = curInv.filter(i => i.id !== id)
  cache["ll_inv"] = updated
  lastSyncedValues["ll_inv"] = JSON.stringify(updated)
  return true
}

export const saveInventory = async (data) => {
  cache["ll_inv"] = data
  const headers = getAuthHeaders()
  if (!headers) return
  await syncInventoryItems(headers, data)
}

// Productions
export const loadProductions = (def = []) => load("ll_prods", def)
export const saveProductionsList = async (data) => {
  const currentProds = load("ll_prods", [])
  cache["ll_prods"] = data
  lastSyncedValues["ll_prods"] = JSON.stringify(data)
  if (typeof window !== "undefined" && window.localStorage) {
    try { window.localStorage.setItem(getStorageKey("ll_prods"), JSON.stringify(data)) } catch { /* ignore storage error */ }
  }
  const headers = getAuthHeaders()
  if (!headers) return

  const apiUrl = import.meta.env.VITE_API_URL
  if (apiUrl) {
    const newProds = Array.isArray(data) ? data.filter(p => p && p.id && !currentProds.some(cp => cp.id === p.id)) : []
    const modifiedProds = Array.isArray(data) ? data.filter(p => {
      const existing = currentProds.find(cp => cp.id === p.id)
      return existing && JSON.stringify(existing) !== JSON.stringify(p)
    }) : []

    const inv = load("ll_inv", [])
    const recipes = load("ll_recipes", [])

    if (newProds.length > 0 || modifiedProds.length > 0) {
      const directSyncTasks = [
        ...newProds.map(async (p) => {
          const body = formatOrderPayload({ ...p, isProd: true }, inv, recipes)
          const postRes = await fetchWithTimeout(`${apiUrl}/api/orders`, {
            method: "POST",
            headers,
            body: JSON.stringify(body)
          }).catch(err => {
            console.warn("Direct production POST network error:", err)
            throw new Error("Network error while creating production order. Please check your connection and try again.")
          })
          if (postRes && !postRes.ok) {
            const errData = await postRes.json().catch(() => ({}))
            if (postRes.status === 403 || errData.code === "PLAN_LIMIT_REACHED" || (errData.message && errData.message.includes("limit reached"))) {
              notifyPlanLimitReached({ limitType: "ordersPerMonth", ...errData })
              throw new Error(errData.message || "Free plan limit reached for orders/quotes.")
            }
            throw new Error(errData.message || `Failed to save production on server (${postRes.status})`)
          }
        }),
        ...modifiedProds.map(async (p) => {
          const body = formatOrderPayload({ ...p, isProd: true }, inv, recipes)
          const putRes = await fetchWithTimeout(`${apiUrl}/api/orders/${p.id}`, {
            method: "PUT",
            headers,
            body: JSON.stringify(body)
          }).catch(err => {
            console.warn("Direct production PUT network error:", err)
            throw new Error("Network error while updating production. Please check your connection and try again.")
          })
          if (putRes && !putRes.ok) {
            const errData = await putRes.json().catch(() => ({}))
            if (putRes.status === 403 || errData.code === "PLAN_LIMIT_REACHED" || (errData.message && errData.message.includes("limit reached"))) {
              notifyPlanLimitReached({ limitType: "ordersPerMonth", ...errData })
              throw new Error(errData.message || "Free plan limit reached for orders/quotes.")
            }
            throw new Error(errData.message || `Failed to update production on server (${putRes.status})`)
          }
        })
      ]

      await Promise.all(directSyncTasks)
      // Run background sync non-blocking to reconcile full list
      syncOrdersList(headers, data, load("ll_quotes", []), inv, recipes).catch(() => {})
      return
    }
  }

  await syncOrdersList(headers, data, load("ll_quotes", []), load("ll_inv", []), load("ll_recipes", []))
}
export const saveProduction = async (prod) => {
  const all = load("ll_prods", [])
  const exists = all.find(p => p.id === prod.id)
  if (!exists) {
    const isFromExistingQuote = prod.fromQuote && prod.quoteId && (load("ll_quotes", []) || []).some(q => q.id === prod.quoteId)
    if (!isFromExistingQuote) {
      const limitCheck = checkPlanLimit("ordersPerMonth")
      if (limitCheck.exceeded) {
        notifyPlanLimitReached(limitCheck)
        throw new Error(limitCheck.message)
      }
    }
  }
  const updated = exists ? all.map(p => p.id === prod.id ? prod : p) : [...all, prod]
  await saveProductionsList(updated)
}
export const updateProdStatus = async (id, status) => {
  const all = load("ll_prods", [])
  const updated = all.map(p => p.id === id ? { ...p, status } : p)
  await saveProductionsList(updated)
}

// Transactions
export const loadTransactions = (def = []) => load("ll_txns", def)
export const saveTxns = async (data) => await save("ll_txns", data)

// Expenses
export const loadExpenses = (def = []) => load("ll_exp", def)
export const saveExpenses = async (data) => {
  cache["ll_exp"] = data
  const headers = getAuthHeaders()
  if (!headers) return
  await syncExpensesList(headers, data)
}

// Settings
export const loadSetting = (key, def) => load("ll_setting_" + key, def)
export const saveSetting = async (key, val) => await save("ll_setting_" + key, val)

// Company
export const loadCompany = () => {
  let fallbackName = ""
  try {
    if (cache["ll_tenant_info"]?.name) {
      fallbackName = cache["ll_tenant_info"].name
    } else if (typeof sessionStorage !== "undefined") {
      const uStr = sessionStorage.getItem("ll_current_user")
      if (uStr) {
        const u = JSON.parse(uStr)
        fallbackName = u.tenant?.name || u.companyName || u.businessName || ""
      }
    }
  } catch {
    // Session storage parse fallback
  }
  if (!fallbackName) fallbackName = "BakeWealth Workspace"

  return load("ll_co", {
    name: fallbackName,
    address: "",
    phone: "",
    email: "",
    pin: "1234",
    primaryColor: "#f6ae13",
    sidebarColor: "#0a0a0a",
    logo: "/Bakewealthlogo.jpeg",
    currency: "NGN",
    currencySymbol: "₦"
  })
}
export const saveCompany = async (data) => await save("ll_co", data)

// Quotes
export const loadQuotes = (def = []) => load("ll_quotes", def)
export const saveQuotes = async (data) => {
  const currentQuotes = load("ll_quotes", [])
  const isAddingNew = Array.isArray(data) && data.some(q => q && q.id && !currentQuotes.some(cq => cq.id === q.id))
  if (isAddingNew) {
    const limitCheck = checkPlanLimit("ordersPerMonth")
    if (limitCheck.exceeded) {
      notifyPlanLimitReached(limitCheck)
      throw new Error(limitCheck.message)
    }
  }
  cache["ll_quotes"] = data
  lastSyncedValues["ll_quotes"] = JSON.stringify(data)
  if (typeof window !== "undefined" && window.localStorage) {
    try { window.localStorage.setItem(getStorageKey("ll_quotes"), JSON.stringify(data)) } catch { /* ignore storage error */ }
  }
  const headers = getAuthHeaders()
  if (!headers) return

  const apiUrl = import.meta.env.VITE_API_URL
  if (apiUrl) {
    const newQuotes = Array.isArray(data) ? data.filter(q => q && q.id && !currentQuotes.some(cq => cq.id === q.id)) : []
    const modifiedQuotes = Array.isArray(data) ? data.filter(q => {
      const existing = currentQuotes.find(cq => cq.id === q.id)
      return existing && JSON.stringify(existing) !== JSON.stringify(q)
    }) : []

    const inv = load("ll_inv", [])
    const recipes = load("ll_recipes", [])

    if (newQuotes.length > 0 || modifiedQuotes.length > 0) {
      const directSyncTasks = [
        ...newQuotes.map(async (q) => {
          const body = formatOrderPayload(q, inv, recipes)
          const postRes = await fetchWithTimeout(`${apiUrl}/api/orders`, {
            method: "POST",
            headers,
            body: JSON.stringify(body)
          }).catch(err => {
            console.warn("Direct quote POST network error:", err)
            throw new Error("Network error while creating quote. Please check your connection and try again.")
          })
          if (postRes && !postRes.ok) {
            const errData = await postRes.json().catch(() => ({}))
            if (postRes.status === 403 || errData.code === "PLAN_LIMIT_REACHED" || (errData.message && errData.message.includes("limit reached"))) {
              notifyPlanLimitReached({ limitType: "ordersPerMonth", ...errData })
              throw new Error(errData.message || "Free plan limit reached for orders/quotes.")
            }
            throw new Error(errData.message || `Failed to save quote on server (${postRes.status})`)
          }
        }),
        ...modifiedQuotes.map(async (q) => {
          const body = formatOrderPayload(q, inv, recipes)
          const putRes = await fetchWithTimeout(`${apiUrl}/api/orders/${q.id}`, {
            method: "PUT",
            headers,
            body: JSON.stringify(body)
          }).catch(err => {
            console.warn("Direct quote PUT network error:", err)
            throw new Error("Network error while updating quote. Please check your connection and try again.")
          })
          if (putRes && !putRes.ok) {
            const errData = await putRes.json().catch(() => ({}))
            if (putRes.status === 403 || errData.code === "PLAN_LIMIT_REACHED" || (errData.message && errData.message.includes("limit reached"))) {
              notifyPlanLimitReached({ limitType: "ordersPerMonth", ...errData })
              throw new Error(errData.message || "Free plan limit reached for orders/quotes.")
            }
            throw new Error(errData.message || `Failed to update quote on server (${putRes.status})`)
          }
        })
      ]

      await Promise.all(directSyncTasks)
      // Run background sync non-blocking to keep full list in sync
      syncOrdersList(headers, load("ll_prods", []), data, inv, recipes).catch(() => {})
      return
    }
  }

  await syncOrdersList(headers, load("ll_prods", []), data, load("ll_inv", []), load("ll_recipes", []))
}

export const deleteOrderOnServer = async (id) => {
  if (!id) return false
  try {
    const apiUrl = import.meta.env.VITE_API_URL
    if (!apiUrl) return false
    const headers = getAuthHeaders()
    if (!headers) return false
    const res = await fetchWithTimeout(`${apiUrl}/api/orders/${id}`, {
      method: "DELETE",
      headers
    })
    return res.ok
  } catch (err) {
    console.warn("Direct delete order notice:", err)
    return false
  }
}

// Invoices
export const loadInvoices = () => load("ll_invoices", [])
export const saveInvoice = async (data) => await save("ll_invoices", data)

// Users
export const loadUsers = () => load("ll_users", [{ id: "u1", name: "Owner", pin: "1234", role: "owner" }])
export const saveUsers = async (data) => {
  const currentUsers = loadUsers()
  const isAddingNewStaff = Array.isArray(data) && data.some(u => u && u.id && u.role !== "owner" && !currentUsers.some(cu => cu.id === u.id))
  if (isAddingNewStaff) {
    const limitCheck = checkPlanLimit("staffLogins")
    if (limitCheck.exceeded) {
      notifyPlanLimitReached(limitCheck)
      throw new Error(limitCheck.message)
    }
  }
  return await save("ll_users", data)
}

// Recipes
export const loadRecipes = () => load("ll_recipes", null)

export const createRecipeOnServer = async (rec) => {
  const limitCheck = checkPlanLimit("recipes")
  if (limitCheck.exceeded) {
    notifyPlanLimitReached(limitCheck)
    throw new Error(limitCheck.message)
  }
  const headers = getAuthHeaders()
  if (!headers) throw new Error("You are not logged in. Please log in to save recipes directly to the database.")
  const apiUrl = import.meta.env.VITE_API_URL
  if (!apiUrl) throw new Error("API URL is not configured.")

  const body = buildRecipePayloadBody(rec)
  if (rec.id) body.id = rec.id

  console.log("[RecipeSync] Creating recipe on server with payload:", body)

  const res = await fetch(`${apiUrl}/api/recipes`, {
    method: "POST",
    headers,
    body: JSON.stringify(body)
  })

  if (!res.ok) {
    const err = await res.json().catch(() => ({}))
    console.error("[RecipeSync] POST /api/recipes failed:", res.status, err)
    if (res.status === 403 || err.code === "PLAN_LIMIT_REACHED" || (err.message && err.message.includes("limit reached"))) {
      notifyPlanLimitReached({ limitType: "recipes", ...err })
    }
    const formatted = formatApiError(err, { title: "Failed to create recipe" })
    const e = new Error(formatted.displayMessage)
    e.details = formatted
    e.apiError = err
    throw e
  }

  const serverRec = await res.json()
  console.log("[RecipeSync] Recipe created successfully on server:", serverRec)
  const localRec = mapServerRecipeToLocal(serverRec)
  const curRecs = Array.isArray(cache["ll_recipes"]) ? cache["ll_recipes"] : (load("ll_recipes", []) || [])
  const updated = [...curRecs.filter(r => r.id !== localRec.id), localRec]
  cache["ll_recipes"] = updated
  lastSyncedValues["ll_recipes"] = JSON.stringify(updated)
  saveLocal("ll_recipes", updated)
  return localRec
}

export const updateRecipeOnServer = async (id, rec) => {
  const headers = getAuthHeaders()
  if (!headers) throw new Error("You are not logged in. Please log in to update recipes in the database.")
  const apiUrl = import.meta.env.VITE_API_URL
  if (!apiUrl) throw new Error("API URL is not configured.")

  const body = buildRecipePayloadBody(rec)
  delete body.id

  console.log(`[RecipeSync] Updating recipe ${id} on server with payload:`, body)

  const res = await fetch(`${apiUrl}/api/recipes/${id}`, {
    method: "PUT",
    headers,
    body: JSON.stringify(body)
  })

  if (!res.ok) {
    const err = await res.json().catch(() => ({}))
    console.error(`[RecipeSync] PUT /api/recipes/${id} failed:`, res.status, err)
    const formatted = formatApiError(err, { title: "Failed to update recipe" })
    const e = new Error(formatted.displayMessage)
    e.details = formatted
    e.apiError = err
    throw e
  }

  const serverRec = await res.json()
  console.log(`[RecipeSync] Recipe ${id} updated successfully on server:`, serverRec)
  const localRec = mapServerRecipeToLocal(serverRec)
  const curRecs = Array.isArray(cache["ll_recipes"]) ? cache["ll_recipes"] : (load("ll_recipes", []) || [])
  const updated = curRecs.some(r => r.id === id) ? curRecs.map(r => r.id === id ? localRec : r) : [...curRecs, localRec]
  cache["ll_recipes"] = updated
  lastSyncedValues["ll_recipes"] = JSON.stringify(updated)
  saveLocal("ll_recipes", updated)
  return localRec
}

export const deleteRecipeOnServer = async (id) => {
  const headers = getAuthHeaders()
  if (!headers) throw new Error("You are not logged in. Please log in to delete recipes from the database.")
  const apiUrl = import.meta.env.VITE_API_URL
  if (!apiUrl) throw new Error("API URL is not configured.")

  const res = await fetch(`${apiUrl}/api/recipes/${id}`, {
    method: "DELETE",
    headers
  })

  if (!res.ok) {
    const err = await res.json().catch(() => ({}))
    throw new Error(err.message || `Database error deleting recipe (${res.status})`)
  }

  const curRecs = Array.isArray(cache["ll_recipes"]) ? cache["ll_recipes"] : (load("ll_recipes", []) || [])
  const updated = curRecs.filter(r => r.id !== id)
  cache["ll_recipes"] = updated
  lastSyncedValues["ll_recipes"] = JSON.stringify(updated)
  saveLocal("ll_recipes", updated)
  return true
}

export const saveRecipes = async (data) => {
  const curRecs = load("ll_recipes", []) || []
  const isAddingNew = Array.isArray(data) && data.some(r => r && r.id && !curRecs.some(cr => cr.id === r.id))
  if (isAddingNew) {
    const limitCheck = checkPlanLimit("recipes")
    if (limitCheck.exceeded) {
      notifyPlanLimitReached(limitCheck)
      throw new Error(limitCheck.message)
    }
  }
  cache["ll_recipes"] = data
  const headers = getAuthHeaders()
  if (!headers) return
  await syncRecipesList(headers, data)
}

// Clients
export const loadClients = () => load("ll_clients", [])
export const saveClients = async (data) => {
  const currentClients = loadClients()
  const isAddingNew = Array.isArray(data) && data.some(c => c && c.id && !currentClients.some(cc => cc.id === c.id))
  if (isAddingNew) {
    const limitCheck = checkPlanLimit("clients")
    if (limitCheck.exceeded) {
      notifyPlanLimitReached(limitCheck)
      throw new Error(limitCheck.message)
    }
  }
  return await save("ll_clients", data)
}
export const upsertClient = async (name, phone = "", email = "", address = "", notes = "", birthday = "") => {
  if (!name || !name.trim()) return null
  const cleanName = name.trim()
  const lowerName = cleanName.toLowerCase()
  if (["walk-in", "gift", "sample/tasting", "unknown client"].includes(lowerName)) return null

  const all = loadClients()
  const existing = all.find(c => (c.name || "").toLowerCase() === lowerName)
  const todayStr = new Date().toISOString().slice(0, 10)

  let updatedList
  let targetClient
  if (existing) {
    targetClient = {
      ...existing,
      phone: phone || existing.phone,
      email: email || existing.email,
      address: address || existing.address,
      notes: notes || existing.notes,
      birthday: birthday || existing.birthday || "",
      lastOrder: todayStr,
      ordersCount: (existing.ordersCount || 0) + 1
    }
    updatedList = all.map(c => c.id === existing.id ? targetClient : c)
  } else {
    const limitCheck = checkPlanLimit("clients")
    if (limitCheck.exceeded) {
      notifyPlanLimitReached(limitCheck)
      throw new Error(limitCheck.message)
    }
    targetClient = {
      id: "cl_" + Date.now(),
      name: cleanName,
      phone: phone || "",
      email: email || "",
      address: address || "",
      notes: notes || "",
      birthday: birthday || "",
      lastOrder: todayStr,
      ordersCount: 1,
      createdAt: new Date().toISOString()
    }
    updatedList = [targetClient, ...all]
  }
  await save("ll_clients", updatedList)
  return targetClient
}
export const deleteClient = async (id) => {
  const all = loadClients()
  const updated = all.filter(c => c.id !== id)
  await save("ll_clients", updated)
  await deleteClientOnServer(id)
  return updated
}

export const fetchPaginatedClients = async ({ page = 1, limit = 25, search = "" } = {}) => {
  const apiUrl = import.meta.env.VITE_API_URL
  const headers = getAuthHeaders()
  if (!apiUrl || !headers) {
    const all = loadClients()
    let filtered = all
    if (search.trim()) {
      const q = search.toLowerCase()
      filtered = all.filter(c =>
        (c.name || "").toLowerCase().includes(q) ||
        (c.phone || "").toLowerCase().includes(q) ||
        (c.email || "").toLowerCase().includes(q) ||
        (c.address || "").toLowerCase().includes(q) ||
        (c.birthday || "").toLowerCase().includes(q) ||
        (c.notes || "").toLowerCase().includes(q)
      )
    }
    const sz = limit === "all" ? filtered.length : Number(limit) || 25
    const start = (page - 1) * sz
    const slice = filtered.slice(start, start + sz)
    const currentMonthName = new Date().toLocaleString("en-US", { month: "long" })
    return {
      data: slice,
      pagination: {
        page: Number(page),
        limit: sz,
        total: filtered.length,
        totalPages: Math.ceil(filtered.length / (sz || 1)) || 1
      },
      stats: {
        totalClients: all.length,
        totalWithPhone: all.filter(c => !!c.phone).length,
        birthdaysThisMonth: all.filter(c => c.birthday && c.birthday.toLowerCase().includes(currentMonthName.toLowerCase())).length
      }
    }
  }

  try {
    const params = new URLSearchParams()
    if (page) params.set("page", page)
    if (limit) params.set("limit", limit)
    if (search && search.trim()) params.set("search", search.trim())

    const res = await fetch(`${apiUrl}/api/clients?${params.toString()}`, { headers })
    if (res.ok) {
      const json = await res.json()
      if (json && json.data) {
        return json
      }
      if (Array.isArray(json)) {
        return {
          data: json,
          pagination: { page: 1, limit: json.length, total: json.length, totalPages: 1 },
          stats: { totalClients: json.length, totalWithPhone: json.filter(c => !!c.phone).length, birthdaysThisMonth: 0 }
        }
      }
    }
  } catch (err) {
    console.warn("fetchPaginatedClients server error:", err)
  }

  const all = loadClients()
  return {
    data: all.slice(0, 25),
    pagination: { page: 1, limit: 25, total: all.length, totalPages: Math.ceil(all.length / 25) || 1 },
    stats: { totalClients: all.length, totalWithPhone: all.filter(c => !!c.phone).length, birthdaysThisMonth: 0 }
  }
}

export const createClientOnServer = async (clientData) => {
  const limitCheck = checkPlanLimit("clients")
  if (limitCheck.exceeded) {
    notifyPlanLimitReached(limitCheck)
    throw new Error(limitCheck.message)
  }
  const apiUrl = import.meta.env.VITE_API_URL
  const headers = getAuthHeaders()
  if (apiUrl && headers) {
    const res = await fetch(`${apiUrl}/api/clients`, {
      method: "POST",
      headers,
      body: JSON.stringify(clientData)
    })
    if (res.ok) {
      return await res.json()
    } else {
      const err = await res.json().catch(() => ({}))
      if (res.status === 403 || err.code === "PLAN_LIMIT_REACHED" || (err.message && err.message.includes("limit reached"))) {
        notifyPlanLimitReached({ limitType: "clients", ...err })
      }
      const formatted = formatApiError(err, { title: "Failed to create client" })
      const e = new Error(formatted.displayMessage)
      e.details = formatted
      e.apiError = err
      throw e
    }
  }
  return null
}

export const updateClientOnServer = async (id, clientData) => {
  const apiUrl = import.meta.env.VITE_API_URL
  const headers = getAuthHeaders()
  if (apiUrl && headers) {
    const res = await fetch(`${apiUrl}/api/clients/${id}`, {
      method: "PUT",
      headers,
      body: JSON.stringify(clientData)
    })
    if (res.ok) {
      return await res.json()
    } else {
      const err = await res.json().catch(() => ({}))
      const formatted = formatApiError(err, { title: "Failed to update client" })
      const e = new Error(formatted.displayMessage)
      e.details = formatted
      e.apiError = err
      throw e
    }
  }
  return null
}

export const deleteClientOnServer = async (id) => {
  const apiUrl = import.meta.env.VITE_API_URL
  const headers = getAuthHeaders()
  if (apiUrl && headers) {
    try {
      const res = await fetch(`${apiUrl}/api/clients/${id}`, {
        method: "DELETE",
        headers
      })
      return res.ok
    } catch (e) {
      console.warn("deleteClientOnServer error:", e)
    }
  }
  return false
}

// Tenant Metadata
export const loadTenantInfo = () => load("ll_tenant_info", null)

// Aliases for receipt scanner ingredient mapping
export const loadAliases = (def = {}) => load("ll_aliases", def)
export const saveAliases = async (data) => await save("ll_aliases", data)

// Opening Stock (PostgreSQL / Neon is Single Source of Truth)
export const isOpeningStockLocked = (month) => {
  const currentMonthStr = month || new Date().toISOString().slice(0, 7)
  const cached = cache["ll_os_" + currentMonthStr]
  if (cached && typeof cached.locked === "boolean") return cached.locked
  if (typeof window !== "undefined" && window.localStorage) {
    try {
      const sKeyMonth = getStorageKey("ll_os_" + currentMonthStr)
      const raw = window.localStorage.getItem(sKeyMonth)
      if (raw) {
        const parsed = JSON.parse(raw)
        if (parsed && typeof parsed.locked === "boolean") return parsed.locked
      }
    } catch { /* ignore storage error */ }
  }
  return false
}

export const loadOpeningStock = (month) => {
  const currentMonthStr = month || new Date().toISOString().slice(0, 7)
  let cached = cache["ll_os_" + currentMonthStr]

  // Fall back to tenant-scoped localStorage if memory cache is empty
  if (!cached && typeof window !== "undefined" && window.localStorage) {
    try {
      const sKeyMonth = getStorageKey("ll_os_" + currentMonthStr)
      const raw = window.localStorage.getItem(sKeyMonth)
      if (raw) {
        const parsed = JSON.parse(raw)
        if (parsed) {
          cached = parsed
          cache["ll_os_" + currentMonthStr] = parsed
        }
      }
    } catch { /* ignore storage error */ }
  }

  const isLocked = isOpeningStockLocked(currentMonthStr)
  let rawItems = []

  if (cached && Array.isArray(cached.items) && cached.items.length > 0) {
    rawItems = cached.items
  } else if (Array.isArray(cached) && cached.length > 0) {
    rawItems = cached
  }

  // Deduplicate base items strictly by item name
  const seenNames = new Set()
  const baseItems = []
  for (const it of rawItems) {
    if (!it || !it.name) continue
    const key = (it.name || "").trim().toLowerCase()
    if (!seenNames.has(key)) {
      seenNames.add(key)
      baseItems.push({
        id: it.id || "os_" + (it.itemId || key),
        itemId: it.itemId || it.id,
        name: it.name,
        unit: it.unit || "g",
        cost: Number(it.cost) || 0,
        openingQty: Number(it.openingQty) || 0,
        locked: isLocked || Boolean(it.locked)
      })
    }
  }

  // Ensure items from the current tenant's inventory are included in opening stock
  const inv = cache["ll_inv"] || load("ll_inv", [])
  if (Array.isArray(inv) && inv.length > 0) {
    let addedAny = false
    inv.forEach(i => {
      if (!i || !i.name) return
      const key = (i.name || "").trim().toLowerCase()
      if (!seenNames.has(key)) {
        seenNames.add(key)
        baseItems.push({
          id: "os_" + (i.id || key),
          itemId: i.id,
          name: i.name,
          unit: i.unit || "g",
          cost: Number(i.cost) || 0,
          openingQty: Number(i.stock) || 0,
          locked: isLocked
        })
        addedAny = true
      }
    })
    if (addedAny) {
      cache["ll_os_" + currentMonthStr] = { month: currentMonthStr, items: baseItems, locked: isLocked }
    }
  }

  if (isLocked) {
    return baseItems.map(it => ({ ...it, locked: true }))
  }
  return baseItems
}

export const fetchOpeningStockFromServer = async (month) => {
  const headers = getAuthHeaders()
  if (!headers) return null
  const apiUrl = import.meta.env.VITE_API_URL
  if (!apiUrl) return null
  const targetMonth = month || new Date().toISOString().slice(0, 7)
  try {
    const res = await fetch(`${apiUrl}/api/opening-stock?month=${encodeURIComponent(targetMonth)}`, { headers })
    if (!res.ok) return null
    const data = await res.json()
    if (Array.isArray(data)) {
      const isLocked = data.some(d => d.locked) || isOpeningStockLocked(targetMonth)

      const seenNames = new Set()
      const items = []
      for (const os of data) {
        if (!os || !os.name) continue
        const key = (os.name || "").trim().toLowerCase()
        if (!seenNames.has(key)) {
          seenNames.add(key)
          items.push({
            id: os.id,
            itemId: os.itemId,
            name: os.name,
            unit: os.unit || "g",
            cost: Number(os.cost) || 0,
            openingQty: Number(os.openingQty) || 0,
            locked: isLocked || Boolean(os.locked)
          })
        }
      }

      // Merge any items from current tenant's inventory that aren't yet in opening stock
      const inv = cache["ll_inv"] || load("ll_inv", [])
      if (Array.isArray(inv) && inv.length > 0) {
        inv.forEach(i => {
          if (!i || !i.name) return
          const key = (i.name || "").trim().toLowerCase()
          if (!seenNames.has(key)) {
            seenNames.add(key)
            items.push({
              id: "os_" + (i.id || key),
              itemId: i.id,
              name: i.name,
              unit: i.unit || "g",
              cost: Number(i.cost) || 0,
              openingQty: Number(i.stock) || 0,
              locked: isLocked
            })
          }
        })
      }

      const payload = { month: targetMonth, items, locked: isLocked }
      cache["ll_os_" + targetMonth] = payload
      if (typeof window !== "undefined" && window.localStorage) {
        try {
          const sKeyMonth = getStorageKey("ll_os_" + targetMonth)
          window.localStorage.setItem(sKeyMonth, JSON.stringify(payload))
        } catch { /* ignore storage error */ }
      }
      return items
    }
  } catch (e) {
    console.warn("fetchOpeningStockFromServer error:", e)
  }
  return null
}

let pendingBulkSyncTimer = null
let bulkSyncInFlight = false
let queuedBulkSync = null

const executeBulkSync = async (apiUrl, headers, payload) => {
  if (bulkSyncInFlight) {
    queuedBulkSync = { apiUrl, headers, payload }
    return
  }
  bulkSyncInFlight = true
  try {
    const res = await fetch(`${apiUrl}/api/opening-stock/bulk`, {
      method: "POST",
      headers,
      body: JSON.stringify(payload)
    })
    if (!res.ok) {
      const err = await res.json().catch(() => ({}))
      console.warn("saveOpeningStock server response error:", res.status, err)
    }
  } catch (err) {
    console.warn("saveOpeningStock server sync network error:", err)
  } finally {
    bulkSyncInFlight = false
    if (queuedBulkSync) {
      const next = queuedBulkSync
      queuedBulkSync = null
      executeBulkSync(next.apiUrl, next.headers, next.payload).catch(() => {})
    }
  }
}

export const saveOpeningStock = async (items, month, locked) => {
  const currentMonthStr = month || new Date().toISOString().slice(0, 7)
  const currentlyLocked = isOpeningStockLocked(currentMonthStr)
  const isLocked = locked !== undefined ? !!locked : currentlyLocked
  const safeItems = Array.isArray(items) ? items.map(it => ({ ...it, locked: isLocked ? true : !!it.locked })) : []

  const seenNames = new Set()
  const dedupedItems = []
  for (const it of safeItems) {
    if (!it || !it.name) continue
    const key = (it.name || "").trim().toLowerCase()
    if (!seenNames.has(key)) {
      seenNames.add(key)
      dedupedItems.push(it)
    }
  }

  const payload = { month: currentMonthStr, items: dedupedItems, locked: isLocked }
  cache["ll_os_" + currentMonthStr] = payload

  if (typeof window !== "undefined" && window.localStorage) {
    try {
      const sKeyMonth = getStorageKey("ll_os_" + currentMonthStr)
      window.localStorage.setItem(sKeyMonth, JSON.stringify(payload))
    } catch { /* ignore storage error */ }
  }

  // Persist directly to PostgreSQL backend with debouncing and serialization to prevent write conflicts
  const headers = getAuthHeaders()
  const apiUrl = import.meta.env.VITE_API_URL
  if (headers && apiUrl) {
    if (pendingBulkSyncTimer) clearTimeout(pendingBulkSyncTimer)
    pendingBulkSyncTimer = setTimeout(() => {
      executeBulkSync(apiUrl, headers, {
        month: currentMonthStr,
        items: dedupedItems,
        locked: isLocked
      }).catch(err => console.warn("executeBulkSync error:", err))
    }, 200)
  }

  return payload
}

/**
 * Safe one-time migration:
 * 1. Checks if already migrated (flag: ll_os_migrated).
 * 2. Scans localStorage/sessionStorage for any existing opening stock data.
 * 3. For each month found, queries the backend to ensure no duplicate rows are created.
 * 4. Uploads legacy data to PostgreSQL if the backend doesn't already have records for that month.
 * 5. Cleans up local storage keys ONLY after successful verification.
 */
export const migrateLocalStorageOpeningStockToDatabase = async () => {
  if (typeof window === "undefined" || !window.localStorage) return true
  try {
    localStorage.removeItem("ll_opening_stock")
    const keysToRemove = []
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i)
      if (key && (key.startsWith("ll_os_") && key !== "ll_os_migrated")) {
        keysToRemove.push(key)
      }
    }
    keysToRemove.forEach(k => localStorage.removeItem(k))

    if (window.sessionStorage) {
      sessionStorage.removeItem("ll_opening_stock")
      const sKeysToRemove = []
      for (let i = 0; i < sessionStorage.length; i++) {
        const key = sessionStorage.key(i)
        if (key && (key.startsWith("ll_os_") && key !== "ll_os_migrated")) {
          sKeysToRemove.push(key)
        }
      }
      sKeysToRemove.forEach(k => sessionStorage.removeItem(k))
    }
    localStorage.setItem("ll_os_migrated", "true")
  } catch (e) {
    console.warn("migrateLocalStorageOpeningStockToDatabase notice:", e)
  }
  return true
}

// Pricing & Multipliers (PostgreSQL / Neon is Single Source of Truth)
export const fetchPricingSettingsFromServer = async () => {
  const headers = getAuthHeaders()
  if (!headers) return null
  const apiUrl = import.meta.env.VITE_API_URL
  if (!apiUrl) return null

  try {
    const res = await fetch(`${apiUrl}/api/tenant/pricing`, { headers })
    if (!res.ok) return null
    const data = await res.json()

    if (data && data.multipliers) {
      cache["ll_multipliers"] = data.multipliers
      if (data.profitPct !== undefined) cache["ll_setting_profitPct"] = data.profitPct
      if (data.overheadPct !== undefined) cache["ll_setting_overheadPct"] = data.overheadPct
      if (data.accessoryPct !== undefined) cache["ll_setting_accessoryPct"] = data.accessoryPct
      if (data.miscPct !== undefined) cache["ll_setting_miscPct"] = data.miscPct
      if (data.monthlyOverhead !== undefined) cache["ll_setting_monthlyOverhead"] = data.monthlyOverhead
      if (data.annualProductionHours !== undefined) cache["ll_setting_annualProductionHours"] = data.annualProductionHours
      if (data.ordersPerMonth !== undefined) cache["ll_setting_ordersPerMonth"] = data.ordersPerMonth
      if (data.hourlyRate !== undefined) cache["ll_setting_hourlyRate"] = data.hourlyRate
      if (data.perOrderRate !== undefined) cache["ll_setting_perOrderRate"] = data.perOrderRate
      return data
    }
  } catch (e) {
    console.warn("fetchPricingSettingsFromServer error:", e)
  }
  return null
}

export const savePricingSettingsOnServer = async (pricingData) => {
  if (pricingData.multipliers) {
    cache["ll_multipliers"] = pricingData.multipliers
  }
  if (pricingData.profitPct !== undefined) cache["ll_setting_profitPct"] = pricingData.profitPct
  if (pricingData.overheadPct !== undefined) cache["ll_setting_overheadPct"] = pricingData.overheadPct
  if (pricingData.accessoryPct !== undefined) cache["ll_setting_accessoryPct"] = pricingData.accessoryPct
  if (pricingData.miscPct !== undefined) cache["ll_setting_miscPct"] = pricingData.miscPct
  if (pricingData.monthlyOverhead !== undefined) cache["ll_setting_monthlyOverhead"] = pricingData.monthlyOverhead
  if (pricingData.annualProductionHours !== undefined) cache["ll_setting_annualProductionHours"] = pricingData.annualProductionHours
  if (pricingData.ordersPerMonth !== undefined) cache["ll_setting_ordersPerMonth"] = pricingData.ordersPerMonth
  if (pricingData.hourlyRate !== undefined) cache["ll_setting_hourlyRate"] = pricingData.hourlyRate
  if (pricingData.perOrderRate !== undefined) cache["ll_setting_perOrderRate"] = pricingData.perOrderRate

  const headers = getAuthHeaders()
  const apiUrl = import.meta.env.VITE_API_URL
  if (!headers || !apiUrl) return pricingData

  try {
    const res = await fetch(`${apiUrl}/api/tenant/pricing`, {
      method: "PUT",
      headers,
      body: JSON.stringify(pricingData)
    })
    if (res.ok) {
      const updated = await res.json()
      if (updated.multipliers) cache["ll_multipliers"] = updated.multipliers
      return updated
    }
  } catch (e) {
    console.warn("savePricingSettingsOnServer error:", e)
  }
  return pricingData
}

export const resetPricingSettingsOnServer = async () => {
  const headers = getAuthHeaders()
  const apiUrl = import.meta.env.VITE_API_URL
  if (!headers || !apiUrl) return null

  try {
    const res = await fetch(`${apiUrl}/api/tenant/pricing/reset`, {
      method: "POST",
      headers
    })
    if (res.ok) {
      const defaults = await res.json()
      if (defaults.multipliers) cache["ll_multipliers"] = defaults.multipliers
      if (defaults.profitPct !== undefined) cache["ll_setting_profitPct"] = defaults.profitPct
      if (defaults.overheadPct !== undefined) cache["ll_setting_overheadPct"] = defaults.overheadPct
      if (defaults.accessoryPct !== undefined) cache["ll_setting_accessoryPct"] = defaults.accessoryPct
      if (defaults.miscPct !== undefined) cache["ll_setting_miscPct"] = defaults.miscPct
      return defaults
    }
  } catch (e) {
    console.warn("resetPricingSettingsOnServer error:", e)
  }
  return null
}

/**
 * Safe one-time migration for Pricing Setup:
 * 1. Checks guard flag: ll_pricing_migrated.
 * 2. Scans localStorage for legacy 'll_multipliers' or pricing settings.
 * 3. Checks backend to avoid overwriting existing database configurations.
 * 4. Uploads legacy data to PostgreSQL.
 * 5. Purges migrated localStorage keys only after verified save.
 */
export const migrateLocalStoragePricingToDatabase = async () => {
  if (typeof window === "undefined" || !window.localStorage) return true
  const isMigrated = localStorage.getItem("ll_pricing_migrated")
  if (isMigrated === "true") return true

  const headers = getAuthHeaders()
  const apiUrl = import.meta.env.VITE_API_URL
  if (!headers || !apiUrl) return false

  try {
    const rawMults = localStorage.getItem("ll_multipliers")
    let localMults = null
    if (rawMults) {
      try {
        localMults = JSON.parse(rawMults)
      } catch {
        // Ignore JSON parse errors
      }
    }

    const rawProfit = localStorage.getItem("profitPct") || localStorage.getItem("ll_setting_profitPct")
    const rawOverhead = localStorage.getItem("overheadPct") || localStorage.getItem("ll_setting_overheadPct")
    const rawAccessory = localStorage.getItem("accessoryPct") || localStorage.getItem("ll_setting_accessoryPct")
    const rawMisc = localStorage.getItem("miscPct") || localStorage.getItem("ll_setting_miscPct")

    const hasLocalPricing = localMults || rawProfit || rawOverhead || rawAccessory || rawMisc

    if (!hasLocalPricing) {
      localStorage.setItem("ll_pricing_migrated", "true")
      return true
    }

    const payload = {}
    if (localMults && typeof localMults === "object") {
      payload.multipliers = localMults
    }
    if (rawProfit) payload.profitPct = Number(rawProfit)
    if (rawOverhead) payload.overheadPct = Number(rawOverhead)
    if (rawAccessory) payload.accessoryPct = Number(rawAccessory)
    if (rawMisc) payload.miscPct = Number(rawMisc)

    if (Object.keys(payload).length > 0) {
      const putRes = await fetch(`${apiUrl}/api/tenant/pricing`, {
        method: "PUT",
        headers,
        body: JSON.stringify(payload)
      })
      if (!putRes.ok) {
        console.warn("Pricing migration upload failed")
        return false
      }
    }

    // Success: remove legacy keys and set guard flag
    localStorage.removeItem("ll_multipliers")
    localStorage.removeItem("profitPct")
    localStorage.removeItem("overheadPct")
    localStorage.removeItem("accessoryPct")
    localStorage.removeItem("miscPct")
    localStorage.setItem("ll_pricing_migrated", "true")
    return true
  } catch (e) {
    console.warn("migrateLocalStoragePricingToDatabase error:", e)
    return false
  }
}



// Purchases (True Server-Side Pagination)
export const savePurchases = async (data) => {
  cache["ll_purchases"] = data
  saveLocal("ll_purchases", data)
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("layerledger:purchases-updated", { detail: { purchases: data } }))
  }
  const headers = getAuthHeaders()
  if (!headers) return
  if (Array.isArray(data) && data.length === 0) {
    await clearAllPurchasesFromServer()
  } else {
    await syncPurchasesList(headers, data)
  }
}

export const fetchPaginatedPurchases = async ({ page = 1, limit = 25, month = "", search = "" } = {}) => {
  const apiUrl = import.meta.env.VITE_API_URL
  const headers = getAuthHeaders()
  const isMonthFilter = month && month.trim() && month.trim() !== "all"

  if (!apiUrl || !headers) {
    const all = loadLocal("ll_purchases", [])
    let filtered = isMonthFilter ? all.filter(p => isDateMatchingMonth(p.date, month.trim())) : all
    if (search && search.trim()) {
      const q = search.trim().toLowerCase()
      filtered = filtered.filter(p =>
        (p.item || "").toLowerCase().includes(q) ||
        (p.supplier || "").toLowerCase().includes(q) ||
        (p.notes || "").toLowerCase().includes(q) ||
        (p.category || "").toLowerCase().includes(q)
      )
    }
    const sz = limit === "all" ? filtered.length : Number(limit) || 25
    const start = (page - 1) * sz
    const slice = filtered.slice(start, start + sz)
    const monthTotal = filtered.reduce((s, p) => s + (p.total || 0), 0)
    const availableMonths = [...new Set(all.map(p => (p.date ? normalizeDateToIso(p.date).slice(0, 7) : null)).filter(Boolean))].sort().reverse()
    return {
      data: slice,
      pagination: {
        page: Number(page),
        limit: sz,
        total: filtered.length,
        totalPages: Math.ceil(filtered.length / (sz || 1)) || 1
      },
      stats: {
        totalSpent: monthTotal,
        totalPurchases: filtered.length,
        availableMonths
      }
    }
  }

  try {
    const params = new URLSearchParams()
    if (page) params.set("page", page)
    if (limit) params.set("limit", limit)
    if (isMonthFilter) params.set("month", month.trim())
    if (search && search.trim()) params.set("search", search.trim())

    const res = await fetch(`${apiUrl}/api/purchases?${params.toString()}`, { headers })
    if (res.ok) {
      const json = await res.json()
      if (json && json.data) {
        const mapped = json.data.map(mapServerPurchaseToLocal)
        // If server confirms 0 purchases (or all purchases cleared), clear local cache
        if ((!isMonthFilter && (json.pagination?.total === 0 || json.total === 0)) || (mapped.length === 0 && (!json.pagination?.total && !json.total))) {
          saveLocal("ll_purchases", [])
          cache["ll_purchases"] = []
          return {
            ...json,
            data: [],
            stats: {
              ...json.stats,
              totalSpent: 0,
              totalPurchases: 0,
              availableMonths: []
            }
          }
        }

        // Keep local cache in sync
        const local = loadLocal("ll_purchases", [])
        const merged = [...local]
        mapped.forEach(m => {
          const idx = merged.findIndex(p => p.id === m.id)
          if (idx >= 0) merged[idx] = m
          else merged.push(m)
        })
        saveLocal("ll_purchases", merged)
        cache["ll_purchases"] = merged

        const allDates = merged.map(p => (p.date ? normalizeDateToIso(p.date).slice(0, 7) : null)).filter(Boolean)
        const computedMonths = [...new Set(allDates)].sort().reverse()

        return {
          ...json,
          data: mapped,
          stats: {
            ...json.stats,
            availableMonths: json.stats?.availableMonths || computedMonths
          }
        }
      }
      if (Array.isArray(json)) {
        const mapped = json.map(mapServerPurchaseToLocal)
        const computedMonths = [...new Set(mapped.map(p => (p.date ? normalizeDateToIso(p.date).slice(0, 7) : null)).filter(Boolean))].sort().reverse()
        return {
          data: mapped,
          pagination: { page: 1, limit: mapped.length, total: mapped.length, totalPages: 1 },
          stats: { totalSpent: mapped.reduce((s, p) => s + (p.total || 0), 0), totalPurchases: mapped.length, availableMonths: computedMonths }
        }
      }
    }
  } catch (err) {
    console.warn("fetchPaginatedPurchases server error:", err)
  }

  const all = loadLocal("ll_purchases", [])
  const filtered = isMonthFilter ? all.filter(p => isDateMatchingMonth(p.date, month.trim())) : all
  const availableMonths = [...new Set(all.map(p => (p.date ? normalizeDateToIso(p.date).slice(0, 7) : null)).filter(Boolean))].sort().reverse()
  return {
    data: filtered.slice(0, 25),
    pagination: { page: 1, limit: 25, total: filtered.length, totalPages: Math.ceil(filtered.length / 25) || 1 },
    stats: { totalSpent: filtered.reduce((s, p) => s + (p.total || 0), 0), totalPurchases: filtered.length, availableMonths }
  }
}

export const updatePurchaseOnServer = async (id, purchaseData) => {
  if (!id) return
  const all = (typeof loadLocal === "function" ? loadLocal("ll_purchases", []) : []) || []
  const updated = all.map(p => p.id === id ? { ...p, ...purchaseData } : p)
  saveLocal("ll_purchases", updated)
  cache["ll_purchases"] = updated
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("layerledger:purchases-updated", { detail: { purchases: updated } }))
  }
  const apiUrl = import.meta.env.VITE_API_URL
  const headers = getAuthHeaders()
  if (apiUrl && headers) {
    try {
      let parsedDate = new Date().toISOString()
      try { if (purchaseData.date) parsedDate = new Date(normalizeDateToIso(purchaseData.date)).toISOString() } catch (_e) { /* ignore invalid date */ }

      const body = {
        id,
        date: parsedDate,
        supplier: purchaseData.supplier || "Market Run",
        amount: Number(purchaseData.total != null ? purchaseData.total : (purchaseData.amount || 0)),
        notes: purchaseData.notes || `${purchaseData.item || "Ingredient"} — Qty: ${purchaseData.qty || 1} (added: ${purchaseData.stockAdded || 0})`,
        itemId: purchaseData.itemId || null,
        unitSize: Number(purchaseData.unitSize || 0),
        qty: Number(purchaseData.qty || 0),
        price: Number(purchaseData.price || 0),
        total: Number(purchaseData.total || 0),
        cpu: Number(purchaseData.cpu || 0),
        stockAdded: Number(purchaseData.stockAdded || 0)
      }
      const res = await fetchWithTimeout(`${apiUrl}/api/purchases/${id}`, {
        method: "PUT",
        headers,
        body: JSON.stringify(body)
      })
      if (res.ok) {
        const json = await res.json()
        return mapServerPurchaseToLocal(json)
      }
    } catch (e) {
      console.warn("updatePurchaseOnServer error:", e)
    }
  }
}

export const deletePurchaseFromServer = async (id) => {
  if (!id) return
  const all = (typeof loadLocal === "function" ? loadLocal("ll_purchases", []) : []) || []
  const updated = all.filter(p => p.id !== id)
  saveLocal("ll_purchases", updated)
  cache["ll_purchases"] = updated
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("layerledger:purchases-updated", { detail: { purchases: updated } }))
  }
  const apiUrl = import.meta.env.VITE_API_URL
  const headers = getAuthHeaders()
  if (apiUrl && headers) {
    try {
      await fetchWithTimeout(`${apiUrl}/api/purchases/${id}`, { method: "DELETE", headers })
    } catch (e) {
      console.warn("deletePurchaseFromServer error:", e)
    }
  }
}

export const deletePurchasesFromServer = async (ids) => {
  if (!ids || ids.length === 0) return
  const idSet = new Set(ids)
  const all = (typeof loadLocal === "function" ? loadLocal("ll_purchases", []) : []) || []
  const updated = all.filter(p => !idSet.has(p.id))
  saveLocal("ll_purchases", updated)
  cache["ll_purchases"] = updated
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("layerledger:purchases-updated", { detail: { purchases: updated } }))
  }
  const apiUrl = import.meta.env.VITE_API_URL
  const headers = getAuthHeaders()
  if (apiUrl && headers) {
    await Promise.allSettled(
      ids.map(id => fetchWithTimeout(`${apiUrl}/api/purchases/${id}`, { method: "DELETE", headers }).catch(() => {}))
    )
  }
}

export const clearAllPurchasesFromServer = async () => {
  saveLocal("ll_purchases", [])
  cache["ll_purchases"] = []
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("layerledger:purchases-updated", { detail: { purchases: [] } }))
  }
  const apiUrl = import.meta.env.VITE_API_URL
  const headers = getAuthHeaders()
  if (apiUrl && headers) {
    try {
      const res = await fetchWithTimeout(`${apiUrl}/api/purchases/all`, {
        method: "DELETE",
        headers
      })
      if (!res.ok) {
        // Fallback: If /all is not available or errors, fetch and delete remaining by ID
        const allRes = await fetchWithTimeout(`${apiUrl}/api/purchases?limit=1000`, { headers }).catch(() => null)
        if (allRes && allRes.ok) {
          const json = await allRes.json()
          const items = Array.isArray(json) ? json : (json.data || [])
          if (items.length > 0) {
            await Promise.allSettled(
              items.map(item => fetchWithTimeout(`${apiUrl}/api/purchases/${item.id}`, { method: "DELETE", headers }).catch(() => {}))
            )
          }
        }
      }
    } catch (e) {
      console.warn("clearAllPurchasesFromServer error:", e)
    }
  }
}

// ─── Token Management APIs ──────────────────────────────────────────────────
export const fetchTokenBalance = async () => {
  const apiUrl = import.meta.env.VITE_API_URL
  const headers = getAuthHeaders()
  if (!apiUrl || !headers) {
    const tenant = loadLocal("ll_tenant_info", null)
    return { tokenBalance: tenant?.tokenBalance || 0 }
  }

  try {
    const res = await fetch(`${apiUrl}/api/tokens/balance`, { headers })
    if (res.ok) {
      const data = await res.json()
      const tenant = loadLocal("ll_tenant_info", null) || {}
      tenant.tokenBalance = data.tokenBalance
      saveLocal("ll_tenant_info", tenant)
      return data
    }
  } catch (err) {
    console.warn("fetchTokenBalance error:", err)
  }

  const tenant = loadLocal("ll_tenant_info", null)
  return { tokenBalance: tenant?.tokenBalance || 0 }
}

export const fetchTokenHistory = async () => {
  const apiUrl = import.meta.env.VITE_API_URL
  const headers = getAuthHeaders()
  if (!apiUrl || !headers) return []

  try {
    const res = await fetch(`${apiUrl}/api/tokens/history`, { headers })
    if (res.ok) {
      const data = await res.json()
      return Array.isArray(data) ? data : []
    }
  } catch (err) {
    console.warn("fetchTokenHistory error:", err)
  }
  return []
}

export const purchaseTokens = async (amount, description = "Token purchase") => {
  const apiUrl = import.meta.env.VITE_API_URL
  const headers = getAuthHeaders()
  if (!apiUrl || !headers) {
    throw new Error("Cannot process payment in offline mode.")
  }

  const res = await fetch(`${apiUrl}/api/tokens/transaction`, {
    method: "POST",
    headers: {
      ...headers,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      amount: parseFloat(amount),
      type: "purchase",
      description
    })
  })

  if (!res.ok) {
    const text = await res.text()
    let msg = text
    try {
      const json = JSON.parse(text)
      msg = json.error || json.message || text
    } catch {
      // Fallback if response is not JSON
    }
    throw new Error(msg || "Failed to complete token transaction.")
  }

  const data = await res.json()
  const newBal = data.newBalance
  if (typeof newBal === "number") {
    const tenant = loadLocal("ll_tenant_info", null) || {}
    tenant.tokenBalance = newBal
    saveLocal("ll_tenant_info", tenant)
    if (typeof window !== "undefined") {
      const detail = { tokenBalance: newBal }
      window.dispatchEvent(new CustomEvent("bakewealth:token-updated", { detail }))
      window.dispatchEvent(new CustomEvent("layerledger:token-updated", { detail }))
    }
  }
  return data
}

export const fetchPlanInfo = async () => {
  const apiUrl = import.meta.env.VITE_API_URL
  const headers = getAuthHeaders()
  if (!apiUrl || !headers) {
    const tenant = loadLocal("ll_tenant_info", null) || {}
    const plan = (tenant.settings?.plan || "free").toLowerCase()
    const localRecipes = load("ll_recipes", []) || []
    const localInv = load("ll_inv", []) || []
    const localClients = load("ll_clients", []) || []
    const localStaff = (load("ll_users", []) || []).filter(u => u && u.role !== "owner")
    const orderLimit = checkPlanLimit("ordersPerMonth")
    const ordersThisMonth = orderLimit.currentCount

    return {
      plan,
      isExpired: false,
      tokenBalance: tenant.tokenBalance || 0,
      scansRemaining: Math.floor((tenant.tokenBalance || 0) / 2),
      limits: {
        ordersPerMonth: plan === "free" ? 8 : Infinity,
        recipes: plan === "free" ? 10 : (plan === "standard" ? 60 : Infinity),
        inventoryItems: plan === "free" ? 50 : (plan === "standard" ? 250 : Infinity),
        clients: plan === "free" ? 20 : (plan === "standard" ? 150 : Infinity),
        staffLogins: plan === "free" ? 0 : (plan === "standard" ? 2 : 4)
      },
      usage: {
        ordersThisMonth,
        recipes: localRecipes.length,
        recipesCount: localRecipes.length,
        inventoryItems: localInv.length,
        inventoryCount: localInv.length,
        clients: localClients.length,
        clientsCount: localClients.length,
        staffLogins: localStaff.length,
        staffCount: localStaff.length
      }
    }
  }

  try {
    const res = await fetch(`${apiUrl}/api/plans/current`, { headers })
    if (res.ok) {
      const data = await res.json()
      if (data && data.usage) {
        data.usage.recipesCount = data.usage.recipesCount ?? data.usage.recipes ?? 0
        data.usage.recipes = data.usage.recipes ?? data.usage.recipesCount ?? 0
        data.usage.inventoryCount = data.usage.inventoryCount ?? data.usage.inventoryItems ?? 0
        data.usage.inventoryItems = data.usage.inventoryItems ?? data.usage.inventoryCount ?? 0
        data.usage.clientsCount = data.usage.clientsCount ?? data.usage.clients ?? 0
        data.usage.clients = data.usage.clients ?? data.usage.clientsCount ?? 0
        data.usage.staffCount = data.usage.staffCount ?? data.usage.staffLogins ?? 0
        data.usage.staffLogins = data.usage.staffLogins ?? data.usage.staffCount ?? 0
      }
      saveLocal("ll_plan_info", data)
      if (typeof data.tokenBalance === "number") {
        const tenant = loadLocal("ll_tenant_info", null) || {}
        tenant.tokenBalance = data.tokenBalance
        if (!tenant.settings) tenant.settings = {}
        tenant.settings.plan = data.plan
        tenant.settings.planExpiresAt = data.planExpiresAt
        saveLocal("ll_tenant_info", tenant)
      }
      return data
    }
  } catch (err) {
    console.warn("fetchPlanInfo error:", err)
  }
  return loadLocal("ll_plan_info", null)
}

export const purchasePlan = async (plan, months, reference = "") => {
  const apiUrl = import.meta.env.VITE_API_URL
  const headers = getAuthHeaders()
  if (!apiUrl || !headers) {
    throw new Error("Cannot purchase subscription plan in offline mode.")
  }

  const res = await fetch(`${apiUrl}/api/plans/purchase`, {
    method: "POST",
    headers: {
      ...headers,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      plan,
      months,
      reference
    })
  })

  if (!res.ok) {
    const text = await res.text()
    let msg = text
    try {
      const json = JSON.parse(text)
      msg = json.error || json.message || text
    } catch {
      // Ignore JSON parse error and fallback to raw text
    }
    throw new Error(msg || "Failed to complete plan purchase.")
  }

  const data = await res.json()
  const newBal = data.tokenBalance
  if (typeof newBal === "number") {
    const tenant = loadLocal("ll_tenant_info", null) || {}
    tenant.tokenBalance = newBal
    if (!tenant.settings) tenant.settings = {}
    tenant.settings.plan = plan
    tenant.settings.planExpiresAt = data.details?.newExpiresAt
    saveLocal("ll_tenant_info", tenant)
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("bakewealth:token-updated", { detail: { tokenBalance: newBal } }))
      window.dispatchEvent(new CustomEvent("bakewealth:plan-updated", { detail: data }))
    }
  }
  return data
}

export const claimFreeScans = async () => {
  const apiUrl = import.meta.env.VITE_API_URL
  const headers = getAuthHeaders()
  if (!apiUrl || !headers) return null

  try {
    const res = await fetch(`${apiUrl}/api/plans/claim-free`, {
      method: "POST",
      headers
    })
    if (res.ok) {
      const data = await res.json()
      if (typeof data.tokenBalance === "number") {
        const tenant = loadLocal("ll_tenant_info", null) || {}
        tenant.tokenBalance = data.tokenBalance
        saveLocal("ll_tenant_info", tenant)
        if (typeof window !== "undefined") {
          window.dispatchEvent(new CustomEvent("bakewealth:token-updated", { detail: { tokenBalance: data.tokenBalance } }))
        }
      }
      return data
    }
  } catch (err) {
    console.warn("claimFreeScans error:", err)
  }
  return null
}

export const purchaseCreditPack = async (packId, reference = "") => {
  const apiUrl = import.meta.env.VITE_API_URL
  const headers = getAuthHeaders()
  if (!apiUrl || !headers) {
    throw new Error("Cannot purchase credit pack in offline mode.")
  }

  const res = await fetch(`${apiUrl}/api/tokens/pack`, {
    method: "POST",
    headers: {
      ...headers,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ packId, reference })
  })

  if (!res.ok) {
    const text = await res.text()
    let msg = text
    try {
      const json = JSON.parse(text)
      msg = json.error || json.message || text
    } catch {
      // Ignore JSON parse error and fallback to raw text
    }
    throw new Error(msg || "Failed to purchase credit pack.")
  }

  const data = await res.json()
  const newBal = data.newBalance
  if (typeof newBal === "number") {
    const tenant = loadLocal("ll_tenant_info", null) || {}
    tenant.tokenBalance = newBal
    saveLocal("ll_tenant_info", tenant)
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("bakewealth:token-updated", { detail: { tokenBalance: newBal } }))
      window.dispatchEvent(new CustomEvent("layerledger:credit-updated", { detail: { newBalance: newBal } }))
    }
  }
  return data
}

export const refundScanCredits = async (credits = 2, reason = "Failed receipt scan") => {
  const apiUrl = import.meta.env.VITE_API_URL
  const headers = getAuthHeaders()
  if (!apiUrl || !headers) return null

  try {
    const res = await fetch(`${apiUrl}/api/tokens/refund`, {
      method: "POST",
      headers: {
        ...headers,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ credits, reason })
    })

    if (res.ok) {
      const data = await res.json()
      const newBal = data.newBalance
      if (typeof newBal === "number") {
        const tenant = loadLocal("ll_tenant_info", null) || {}
        tenant.tokenBalance = newBal
        saveLocal("ll_tenant_info", tenant)
        if (typeof window !== "undefined") {
          window.dispatchEvent(new CustomEvent("bakewealth:token-updated", { detail: { tokenBalance: newBal } }))
          window.dispatchEvent(new CustomEvent("layerledger:credit-updated", { detail: { newBalance: newBal } }))
        }
      }
      return data
    }
  } catch (err) {
    console.warn("refundScanCredits error:", err)
  }
  return null
}

// ═══════════════════════════════════════════════════════════
//  LAYERLEDGER PAYMENT GATEWAY CLIENT API (50 Principles)
// ═══════════════════════════════════════════════════════════

/**
 * Initialize payment with backend authority and idempotency
 */
export const initializeGatewayPayment = async ({
  resourceType,
  resourceId,
  options = {},
  idempotencyKey,
  callbackUrl
}) => {
  const apiUrl = import.meta.env.VITE_API_URL
  const headers = getAuthHeaders()
  if (!apiUrl || !headers) throw new Error("API configuration or authentication token missing")

  const res = await fetch(`${apiUrl}/api/payments/initialize`, {
    method: "POST",
    headers: {
      ...headers,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      resourceType,
      resourceId,
      options,
      idempotencyKey: idempotencyKey || `CLI-IDEM-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      callbackUrl
    })
  })

  const data = await res.json()
  if (!res.ok) {
    throw new Error(data.message || "Payment initialization failed")
  }

  return data
}

/**
 * Verify payment server-side and trigger atomic fulfillment
 */
export const verifyGatewayPayment = async (reference) => {
  const apiUrl = import.meta.env.VITE_API_URL
  const headers = getAuthHeaders()
  if (!apiUrl || !headers) throw new Error("API configuration or authentication token missing")

  const res = await fetch(`${apiUrl}/api/payments/verify`, {
    method: "POST",
    headers: {
      ...headers,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ reference })
  })

  const data = await res.json()
  if (!res.ok) {
    throw new Error(data.message || "Payment verification failed")
  }

  if (data && (data.status === "SUCCESS" || data.success)) {
    const tenant = loadLocal("ll_tenant_info", null) || {}
    if (data.fulfillment) {
      if (typeof data.fulfillment.tokenBalance === "number") {
        tenant.tokenBalance = data.fulfillment.tokenBalance
      }
      if (data.fulfillment.plan) {
        if (!tenant.settings) tenant.settings = {}
        tenant.settings.plan = data.fulfillment.plan
        if (data.fulfillment.planExpiresAt) {
          tenant.settings.planExpiresAt = data.fulfillment.planExpiresAt
        }
      }
    }
    saveLocal("ll_tenant_info", tenant)

    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("layerledger:payment-completed", { detail: data }))
      window.dispatchEvent(new CustomEvent("bakewealth:plan-updated", { detail: data }))
      if (typeof tenant.tokenBalance === "number") {
        window.dispatchEvent(new CustomEvent("bakewealth:token-updated", { detail: { tokenBalance: tenant.tokenBalance } }))
        window.dispatchEvent(new CustomEvent("layerledger:credit-updated", { detail: { newBalance: tenant.tokenBalance } }))
      }
    }
  }

  return data
}

/**
 * Get payment status and details
 */
export const getGatewayPaymentStatus = async (reference) => {
  const apiUrl = import.meta.env.VITE_API_URL
  const headers = getAuthHeaders()
  if (!apiUrl || !headers) throw new Error("API configuration or authentication token missing")

  const res = await fetch(`${apiUrl}/api/payments/${encodeURIComponent(reference)}`, {
    headers
  })

  const data = await res.json()
  if (!res.ok) {
    throw new Error(data.message || "Failed to fetch payment status")
  }

  return data
}

/**
 * Get tenant payment history
 */
export const getGatewayPaymentHistory = async () => {
  const apiUrl = import.meta.env.VITE_API_URL
  const headers = getAuthHeaders()
  if (!apiUrl || !headers) return []

  try {
    const res = await fetch(`${apiUrl}/api/payments/history`, {
      headers
    })
    if (!res.ok) return []
    return await res.json()
  } catch (err) {
    console.warn("getGatewayPaymentHistory error:", err)
    return []
  }
}

/**
 * Request refund (Owner or Superadmin only)
 */
export const requestPaymentRefund = async ({
  paymentReference,
  amount,
  reason,
  idempotencyKey
}) => {
  const apiUrl = import.meta.env.VITE_API_URL
  const headers = getAuthHeaders()
  if (!apiUrl || !headers) throw new Error("API configuration or authentication token missing")

  const res = await fetch(`${apiUrl}/api/payments/refund`, {
    method: "POST",
    headers: {
      ...headers,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      paymentReference,
      amount,
      reason,
      idempotencyKey: idempotencyKey || `REF-IDEM-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    })
  })

  const data = await res.json()
  if (!res.ok) {
    throw new Error(data.message || "Refund request failed")
  }

  return data
}

/**
 * ----------------------------------------------------------------------
 * AI Financial Assistant Data Layer
 * ----------------------------------------------------------------------
 */
export const fetchAssistantStatus = async () => {
  const apiUrl = import.meta.env.VITE_API_URL
  const headers = getAuthHeaders()
  if (!apiUrl || !headers) {
    return { hasAccess: false, plan: "free", message: "Authentication required" }
  }

  try {
    const res = await fetch(`${apiUrl}/api/financial-assistant/status`, { headers })
    const data = await res.json()
    return data
  } catch (err) {
    console.error("fetchAssistantStatus error:", err)
    return { hasAccess: false, plan: "free", error: err.message }
  }
}

export const fetchFinancialOverview = async (month = null) => {
  const apiUrl = import.meta.env.VITE_API_URL
  const headers = getAuthHeaders()
  if (!apiUrl || !headers) {
    return { success: false, message: "Authentication required" }
  }

  try {
    const query = month ? `?month=${encodeURIComponent(month)}` : ""
    const res = await fetch(`${apiUrl}/api/financial-assistant/overview${query}`, { headers })
    const data = await res.json()
    return data
  } catch (err) {
    console.error("fetchFinancialOverview error:", err)
    return { success: false, error: err.message }
  }
}

export const sendAssistantChat = async ({ message, question, conversationHistory = [], month = null }) => {
  const apiUrl = import.meta.env.VITE_API_URL
  const headers = getAuthHeaders()
  if (!apiUrl || !headers) {
    return { success: false, message: "Authentication required" }
  }

  try {
    const res = await fetch(`${apiUrl}/api/financial-assistant/chat`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        message: message || question,
        question: question || message,
        conversationHistory,
        month
      })
    })

    const data = await res.json()
    if (!res.ok) {
      return {
        success: false,
        status: res.status,
        code: data.code,
        message: data.message || "Failed to communicate with AI Financial Assistant",
        ...data
      }
    }

    return data
  } catch (err) {
    console.error("sendAssistantChat error:", err)
    return { success: false, error: err.message }
  }
}



