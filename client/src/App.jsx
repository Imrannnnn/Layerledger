/**
 * App.jsx — BakeWealth root component
 * ============================================================================
 * Bakery management + accounting app.

 *
 * This file now contains only the application ROOT:
 *   - ErrorBoundary : catches render errors and shows a friendly message.
 *   - App           : holds global state (inventory, productions, expenses,
 *                     transactions, company, users, recipes), loads it from
 *                     the browser on startup, handles login, renders the
 *                     sidebar navigation, and routes between screens via the
 *                     `view` state.
 *
 * Everything else lives in dedicated modules:
 *   constants.js              seed data & fixed option lists
 *   lib/helpers.js            money formatting, ids, costing, AI, CSV
 *   lib/costing.jsx            revenue/report helpers + P&L row components
 *   lib/data.js               PostgreSQL database client & data layer
 *   components/common/ui.jsx  shared UI building blocks
 *   components/<domain>/...   one screen (or group) per file
 *
 * DATA STORAGE: All data is stored and persisted in Neon PostgreSQL.
 * ============================================================================
 */
import React, { useState, useRef, useEffect, useCallback, Suspense, lazy } from "react"

// ─── Data access layer (PostgreSQL database API) ────────────────────────────
import {
  loadInventory, saveInventory, loadProductions, saveProduction, updateProdStatus,
  loadTransactions, saveTxns, loadExpenses, saveExpenses, loadSetting, saveSetting,
  loadCompany, saveCompany, loadInvoices, saveInvoice, loadUsers, saveUsers,
  loadRecipes, saveRecipes, syncToBackend, syncFromBackend, loadTenantInfo, logout, loadLocal, saveLocal, clearTempCalculatorState,
  loadDashboardFromLogin, fetchPageDataOnDemand, completeOnboardingOnServer, clearAllLocalState, saveMemoryAndStorageOnly
} from "./lib/data.js"

// ─── Seed data & helpers ────────────────────────────────────────────────────
import { DEFAULT_INV, DEFAULT_RECIPES } from "./constants.js"
import { Spinner, FullPageLoader } from "./components/common/ui.jsx"
import {
  LayoutDashboard,
  Layers,
  Calculator,
  Users,
  Receipt,
  ShoppingCart,
  MessageSquare,
  History,
  Calendar,
  FileText,
  ShoppingBag,
  CreditCard,
  Banknote,
  FileSpreadsheet,
  BarChart3,
  TrendingUp,
  Scale,
  Settings as SettingsIcon,
  PackageCheck,
  Menu,
  LogOut,
  Coins,
  Home as HomeIcon,
  Sparkles,
  BookOpen,
  ClipboardCheck
} from "lucide-react"
import { TokenPurchaseModal } from "./components/common/TokenPurchaseModal.jsx"
import { PlanLimitModal } from "./components/common/PlanLimitModal.jsx"
import { HelpAssistantModal } from "./components/common/HelpAssistantModal.jsx"
import { CurrencyConverterModal } from "./components/common/CurrencyConverterModal.jsx"

// Helper to automatically retry dynamic imports on network/chunk load failures (common during new deployments)
const lazyRetry = (importFn) => {
  return lazy(() =>
    importFn().catch(err => {
      console.error("Failed to fetch module, reloading page...", err)
      window.location.reload()
      return new Promise(() => { }) // keep in pending state
    })
  )
}

// ─── Screen components (one import per screen) ──────────────────────────────
const HomePage = lazyRetry(() => import("./components/home/HomePage.jsx").then(m => ({ default: m.HomePage })))
const Login = lazyRetry(() => import("./components/auth/Login.jsx").then(m => ({ default: m.Login })))
const Dashboard = lazyRetry(() => import("./components/dashboard/Dashboard.jsx").then(m => ({ default: m.Dashboard })))
const MasterList = lazyRetry(() => import("./components/inventory/MasterList.jsx").then(m => ({ default: m.MasterList })))
const StockAdjustment = lazyRetry(() => import("./components/inventory/StockAdjustment.jsx").then(m => ({ default: m.StockAdjustment })))
const ProductionEntry = lazyRetry(() => import("./components/orders/ProductionEntry.jsx").then(m => ({ default: m.ProductionEntry })))
const Records = lazyRetry(() => import("./components/orders/Records.jsx").then(m => ({ default: m.Records })))
const OrderCalculator = lazyRetry(() => import("./components/orders/OrderCalculator.jsx").then(m => ({ default: m.OrderCalculator })))
const QuotesPage = lazyRetry(() => import("./components/orders/QuotesPage.jsx").then(m => ({ default: m.QuotesPage })))
const Clients = lazyRetry(() => import("./components/clients/Clients.jsx").then(m => ({ default: m.Clients })))
const ProductionList = lazyRetry(() => import("./components/orders/ProductionList.jsx").then(m => ({ default: m.ProductionList })))
const Invoices = lazyRetry(() => import("./components/orders/Invoices.jsx").then(m => ({ default: m.Invoices })))
const ReceiptScanner = lazyRetry(() => import("./components/money/ReceiptScanner.jsx").then(m => ({ default: m.ReceiptScanner })))
const Expenses = lazyRetry(() => import("./components/money/Expenses.jsx").then(m => ({ default: m.Expenses })))
const BankImport = lazyRetry(() => import("./components/money/BankImport.jsx").then(m => ({ default: m.BankImport })))
const Purchases = lazyRetry(() => import("./components/money/Purchases.jsx").then(m => ({ default: m.Purchases })))
const Payables = lazyRetry(() => import("./components/money/Payables.jsx").then(m => ({ default: m.Payables })))
const Reports = lazyRetry(() => import("./components/reports/Reports.jsx").then(m => ({ default: m.Reports })))
const PandL = lazyRetry(() => import("./components/reports/PandL.jsx").then(m => ({ default: m.PandL })))
const BalanceSheet = lazyRetry(() => import("./components/reports/BalanceSheet.jsx").then(m => ({ default: m.BalanceSheet })))
const MonthlyOverview = lazyRetry(() => import("./components/reports/MonthlyOverview.jsx").then(m => ({ default: m.MonthlyOverview })))
const CashFlow = lazyRetry(() => import("./components/reports/CashFlow.jsx").then(m => ({ default: m.CashFlow })))
const GeneralLedgerView = lazyRetry(() => import("./components/reports/GeneralLedgerView.jsx").then(m => ({ default: m.GeneralLedgerView })))
const MetricBreakdown = lazyRetry(() => import("./components/reports/MetricBreakdown.jsx").then(m => ({ default: m.MetricBreakdown })))
const ShoppingList = lazyRetry(() => import("./components/reports/ShoppingList.jsx").then(m => ({ default: m.ShoppingList })))
const StockStatement = lazyRetry(() => import("./components/reports/StockStatement.jsx").then(m => ({ default: m.StockStatement })))
const OpeningStock = lazyRetry(() => import("./components/inventory/OpeningStock.jsx").then(m => ({ default: m.OpeningStock })))
const Settings = lazyRetry(() => import("./components/settings/Settings.jsx").then(m => ({ default: m.Settings })))
const Onboarding = lazyRetry(() => import("./components/settings/Onboarding.jsx").then(m => ({ default: m.Onboarding })))
const SuperAdminDashboard = lazyRetry(() => import("./components/superadmin/SuperAdminDashboard.jsx").then(m => ({ default: m.SuperAdminDashboard })))
const PrivacyPolicy = lazyRetry(() => import("./components/legal/PrivacyPolicy.jsx").then(m => ({ default: m.PrivacyPolicy })))
const TermsOfService = lazyRetry(() => import("./components/legal/TermsOfService.jsx").then(m => ({ default: m.TermsOfService })))
const FinancialAssistant = lazyRetry(() => import("./components/assistant/FinancialAssistant.jsx").then(m => ({ default: m.FinancialAssistant })))
const FreePackPage = lazyRetry(() => import("./components/landing/FreePackPage.jsx").then(m => ({ default: m.FreePackPage })))

// ═══════════════════════════════════════════════════════════
export class ErrorBoundary extends React.Component {
  constructor(props) { super(props); this.state = { error: null, stack: null } }
  static getDerivedStateFromError(error) { return { error: error?.toString(), stack: error?.stack || "" } }
  render() {
    if (this.state.error) {
      return (
        <div style={{
          minHeight: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "#F4EEE4",
          padding: 24,
          fontFamily: "'DM Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif"
        }}>
          <div style={{
            maxWidth: 580,
            width: "100%",
            background: "#FDFAF4",
            border: "1px solid #E0D3BB",
            borderRadius: 16,
            padding: "32px 28px",
            boxShadow: "0 10px 30px rgba(41, 22, 8, 0.08)",
            textAlign: "center"
          }}>
            <div style={{
              width: 56,
              height: 56,
              borderRadius: "50%",
              background: "#FBEAE5",
              color: "#C0392B",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: 26,
              margin: "0 auto 16px"
            }}>
              ⚠️
            </div>
            <h2 style={{
              fontFamily: "'Playfair Display', Georgia, serif",
              fontSize: 22,
              fontWeight: 700,
              color: "#291608",
              margin: "0 0 10px"
            }}>
              Something Went Wrong
            </h2>
            <p style={{
              fontSize: 14.5,
              color: "#6B5B4C",
              lineHeight: 1.6,
              margin: "0 0 24px"
            }}>
              An unexpected issue occurred. The programmer will investigate and fix this bug. You can try refreshing the page or restarting your session.
            </p>
            <div style={{ display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap", marginBottom: 20 }}>
              <button
                onClick={() => window.location.reload()}
                style={{
                  background: "#C8912A",
                  color: "#FFF",
                  border: "none",
                  borderRadius: 10,
                  padding: "11px 22px",
                  fontSize: 14,
                  fontWeight: 600,
                  cursor: "pointer",
                  boxShadow: "0 4px 12px rgba(200, 145, 42, 0.25)"
                }}
              >
                Reload Page
              </button>
              <button
                onClick={() => {
                  try {
                    sessionStorage.removeItem("ll_active_view");
                  } catch {}
                  window.location.href = "/";
                }}
                style={{
                  background: "#EFE8DA",
                  color: "#291608",
                  border: "1px solid #E0D3BB",
                  borderRadius: 10,
                  padding: "11px 22px",
                  fontSize: 14,
                  fontWeight: 600,
                  cursor: "pointer"
                }}
              >
                Go to Home
              </button>
            </div>
            <details style={{ textAlign: "left", marginTop: 18, borderTop: "1px solid #E0D3BB", paddingTop: 14 }}>
              <summary style={{ cursor: "pointer", fontSize: 12, color: "#8C6E52", fontWeight: 600 }}>
                Technical Details
              </summary>
              <pre style={{
                background: "#F4EEE4",
                padding: 12,
                borderRadius: 8,
                overflow: "auto",
                fontSize: 11.5,
                color: "#78281F",
                marginTop: 8,
                whiteSpace: "pre-wrap",
                wordBreak: "break-all"
              }}>
                {this.state.error}
                {"\n"}
                {this.state.stack}
              </pre>
            </details>
          </div>
        </div>
      );
    }
    return this.props.children
  }
}


export default function App() {
  const isSuperAdminRoute = window.location.pathname.startsWith("/superadmin") || window.location.search.includes("superadmin")
  const isFreePackPath = window.location.pathname === "/free-pack" ||
    window.location.pathname === "/free-pack/" ||
    window.location.pathname === "/bakers-free-pack" ||
    window.location.pathname === "/bakers-free-pack/" ||
    window.location.pathname === "/the-bakers-free-pack" ||
    window.location.pathname === "/the-bakers-free-pack/" ||
    window.location.search.includes("free-pack") ||
    window.location.search.includes("freepack")
  const [hasOnboardingParam, setHasOnboardingParam] = useState(() => {
    try {
      return new URLSearchParams(window.location.search).get("onboarding") === "1";
    } catch {
      return false;
    }
  });

  const [activationToken, setActivationToken] = useState(() => {
    try {
      return new URLSearchParams(window.location.search).get("activate") || null;
    } catch {
      return null;
    }
  });
  const [activating, setActivating] = useState(false);
  const [activationError, setActivationError] = useState("");

  const [authMode, setAuthMode] = useState(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.get("login") === "1" || params.get("auth") === "1" || window.location.pathname === "/login") return "login";
      if (params.get("register") === "1" || window.location.pathname === "/register") return "register";
    } catch {
      return null;
    }
    return null;
  });

  const [currentUser, setCurrentUser] = useState(() => {
    try {
      const saved = sessionStorage.getItem("ll_current_user");
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  })
  const [view, setView] = useState(() => {
    try {
      const saved = sessionStorage.getItem("ll_active_view")
      if (saved && saved !== "login") return saved
    } catch {}
    return "dashboard"
  })
  const [viewHistory, setViewHistory] = useState(() => {
    try {
      const saved = sessionStorage.getItem("ll_active_view")
      if (saved && saved !== "login") return ["dashboard", saved]
    } catch {}
    return ["dashboard"]
  })
  const goTo = (v) => {
    const targetView = typeof v === "string" ? v : "dashboard";
    try { sessionStorage.setItem("ll_active_view", targetView) } catch {}
    setViewHistory(h => { if (h[h.length - 1] === targetView) return h; return [...h.slice(-9), targetView] });
    setView(targetView);
  }
  const goBack = () => {
    setViewHistory(h => {
      if (h.length <= 1) return h;
      const prev = h[h.length - 2];
      try { sessionStorage.setItem("ll_active_view", prev) } catch {}
      setView(prev);
      return h.slice(0, -1)
    });
  }
  const [onboarded, setOnboarded] = useState(() => {
    try {
      const u = JSON.parse(sessionStorage.getItem("ll_current_user") || "null")
      if (u) {
        if (typeof u.isOnboarded === "boolean") return u.isOnboarded
        if (typeof u.tenant?.settings?.onboarded === "boolean") return u.tenant.settings.onboarded
      }
    } catch {}
    return loadLocal("ll_onboarded", "0") === "1"
  })
  const [onboardingSkipped, setOnboardingSkipped] = useState(() => {
    try {
      if (sessionStorage.getItem("ll_onboarding_skipped") === "1") return true
    } catch {}
    return loadLocal("ll_onboarding_skipped", "0") === "1"
  })
  const [inventory, setInventory] = useState(DEFAULT_INV)
  const [recipes, setRecipes] = useState(() => { const saved = loadRecipes(); return saved && saved.length > 0 ? saved : DEFAULT_RECIPES })
  const [productions, setProductions] = useState([])
  const [transactions, setTransactions] = useState([])
  const [expenses, setExpenses] = useState([])
  const [company, setCompany] = useState(loadCompany())
  const [settings, setSettings] = useState({ accessoryPct: loadSetting("accessoryPct", 10), profitPct: loadSetting("profitPct", 40) })
  const [users, setUsers] = useState(loadUsers())
  const [prefillProd, setPrefillProd] = useState(null)
  const [loading, setLoading] = useState(false)
  const [initialSyncing, setInitialSyncing] = useState(false)
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [isMobile, setIsMobile] = useState(window.innerWidth < 768)
  const [tenantInfo, setTenantInfo] = useState(loadTenantInfo())
  const [tokenModalOpen, setTokenModalOpen] = useState(false)
  const [tokenModalData, setTokenModalData] = useState({ isInsufficient: false, requiredTokens: 2, requiredCredits: 2, currentBalance: 0 })
  const [planLimitModalOpen, setPlanLimitModalOpen] = useState(false)
  const [planLimitData, setPlanLimitData] = useState({})
  const [settingsTab, setSettingsTab] = useState("company")
  const [helpModalOpen, setHelpModalOpen] = useState(false)
  const [helpTopic, setHelpTopic] = useState("calculator")
  const [currencyModalOpen, setCurrencyModalOpen] = useState(false)
  const lastSyncedUserIdRef = useRef(null)

  useEffect(() => {
    const handleCurrencyChange = (e) => {
      const newCurr = e.detail
      if (newCurr) {
        setCompany(prev => ({
          ...prev,
          currency: newCurr.code,
          currencySymbol: newCurr.symbol
        }))
      }
    }
    if (typeof window !== "undefined") {
      window.addEventListener("ll_currency_changed", handleCurrencyChange)
      return () => window.removeEventListener("ll_currency_changed", handleCurrencyChange)
    }
  }, [])

  const resolveHelpTopicForView = useCallback((currentView) => {
    if (!currentView || typeof currentView !== "string") return "calculator"
    if (currentView === "calculator" || currentView === "quotes") return "calculator"
    if (currentView === "masterlist") return "calibration"
    if (currentView === "stockadjust") return "stockadjust"
    if (currentView === "prodlist" || currentView === "prodentry" || currentView === "records") return "prodsheet"
    if (["reports", "banking", "chartofaccounts", "reconciliation", "purchases", "payables", "expenses"].includes(currentView)) return "accounting"
    if (currentView === "onboarding") return "setup"
    if (currentView === "glossary") return "glossary"
    return "calculator"
  }, [])

  useEffect(() => {
    const onInsufficient = (e) => {
      const detail = e.detail || {}
      const req = detail.requiredCredits !== undefined ? detail.requiredCredits : (detail.requiredTokens || 2)
      setTokenModalData({
        isInsufficient: true,
        requiredTokens: req,
        requiredCredits: req,
        currentBalance: detail.currentBalance ?? (tenantInfo?.tokenBalance || 0)
      })
      setTokenModalOpen(true)
    }

    const onTokenUpdated = (e) => {
      const newBal = e.detail?.creditsDeducted !== undefined
        ? (e.detail?.newBalance ?? e.detail?.tokenBalance)
        : (e.detail?.creditBalance ?? e.detail?.tokenBalance)
      if (typeof newBal === "number") {
        setTenantInfo(prev => prev ? { ...prev, tokenBalance: newBal } : { tokenBalance: newBal })
      }
    }

    const onPlanLimit = (e) => {
      const detail = e.detail || {}
      setPlanLimitData(detail)
      setPlanLimitModalOpen(true)
    }

    window.addEventListener("bakewealth:insufficient-tokens", onInsufficient)
    window.addEventListener("layerledger:insufficient-tokens", onInsufficient)
    window.addEventListener("layerledger:insufficient-credits", onInsufficient)
    window.addEventListener("bakewealth:token-updated", onTokenUpdated)
    window.addEventListener("layerledger:token-updated", onTokenUpdated)
    window.addEventListener("layerledger:credit-updated", onTokenUpdated)
    window.addEventListener("layerledger:plan-limit-reached", onPlanLimit)
    window.addEventListener("bakewealth:plan-limit-reached", onPlanLimit)
    return () => {
      window.removeEventListener("bakewealth:insufficient-tokens", onInsufficient)
      window.removeEventListener("layerledger:insufficient-tokens", onInsufficient)
      window.removeEventListener("layerledger:insufficient-credits", onInsufficient)
      window.removeEventListener("bakewealth:token-updated", onTokenUpdated)
      window.removeEventListener("layerledger:token-updated", onTokenUpdated)
      window.removeEventListener("layerledger:credit-updated", onTokenUpdated)
      window.removeEventListener("layerledger:plan-limit-reached", onPlanLimit)
      window.removeEventListener("bakewealth:plan-limit-reached", onPlanLimit)
    }
  }, [tenantInfo])

  useEffect(() => {
    const onOpenHelp = (e) => {
      const requestedTopic = e?.detail?.topic
      if (requestedTopic) {
        setHelpTopic(requestedTopic)
      } else {
        setHelpTopic(resolveHelpTopicForView(view))
      }
      setHelpModalOpen(true)
    }

    window.addEventListener("layerledger:open-help", onOpenHelp)
    window.addEventListener("bakewealth:open-help", onOpenHelp)
    return () => {
      window.removeEventListener("layerledger:open-help", onOpenHelp)
      window.removeEventListener("bakewealth:open-help", onOpenHelp)
    }
  }, [view, resolveHelpTopicForView])

  useEffect(() => {
    const handler = () => setIsMobile(window.innerWidth < 768)
    window.addEventListener("resize", handler); return () => window.removeEventListener("resize", handler)
  }, [])

  useEffect(() => {
    let isMounted = true
    async function init() {
      if (!currentUser) return
      // Hydrate immediate local state for instant rendering
      const inv = loadInventory(DEFAULT_INV)
      const prods = loadProductions([])
      const txns = loadTransactions([])
      const exps = loadExpenses([])
      const recs = loadRecipes()

      setInventory(inv); setProductions(prods); setTransactions(txns); setExpenses(exps)
      if (recs) setRecipes(recs)
      setUsers(loadUsers()); setCompany(loadCompany())
      setSettings({ accessoryPct: loadSetting("accessoryPct", 10), profitPct: loadSetting("profitPct", 40) })

      const isLocallyOnboarded = (
        loadLocal("ll_onboarded", "0") === "1" ||
        (typeof sessionStorage !== "undefined" && (sessionStorage.getItem("ll_onboarded") === "1" || sessionStorage.getItem("ll_onboarding_completed") === "1")) ||
        Boolean(currentUser?.isOnboarded)
      )
      setOnboarded(isLocallyOnboarded)
      setOnboardingSkipped(loadLocal("ll_onboarding_skipped", "0") === "1")

      const userId = currentUser.id || currentUser.email || "auth"
      if (lastSyncedUserIdRef.current === userId && isLocallyOnboarded) {
        return
      }
      lastSyncedUserIdRef.current = userId

      // Silently pull fresh database records on startup in background without blocking UI
      syncFromBackend().then(() => {
        if (!isMounted) return
        setTenantInfo(loadTenantInfo())
        setInventory(loadInventory(DEFAULT_INV))
        setProductions(loadProductions([]))
        setTransactions(loadTransactions([]))
        setExpenses(loadExpenses([]))
        const freshRecs = loadRecipes()
        if (freshRecs) setRecipes(freshRecs)
        setUsers(loadUsers())
        setCompany(loadCompany())
        setSettings({ accessoryPct: loadSetting("accessoryPct", 10), profitPct: loadSetting("profitPct", 40) })

        const isStillOnboarded = (
          loadLocal("ll_onboarded", "0") === "1" ||
          (typeof sessionStorage !== "undefined" && (sessionStorage.getItem("ll_onboarded") === "1" || sessionStorage.getItem("ll_onboarding_completed") === "1")) ||
          Boolean(currentUser?.isOnboarded)
        )
        setOnboarded(isStillOnboarded)
        setOnboardingSkipped(loadLocal("ll_onboarding_skipped", "0") === "1")
      }).catch(err => {
        console.warn("Silent background startup sync notice:", err)
      })
    }
    init()
    return () => { isMounted = false }
  }, [currentUser?.id, currentUser?.email])

  // Handle Paystack redirect after hosted checkout
  useEffect(() => {
    if (typeof window === "undefined") return
    const params = new URLSearchParams(window.location.search)
    const ref = params.get("reference") || params.get("trxref")
    if (ref) {
      import("./lib/data.js").then(({ verifyGatewayPayment, syncFromBackend, loadTenantInfo }) => {
        verifyGatewayPayment(ref)
          .then(async (res) => {
            const cleanUrl = window.location.origin + window.location.pathname
            window.history.replaceState({}, document.title, cleanUrl)
            await syncFromBackend()
            setTenantInfo(loadTenantInfo())
            alert("Payment verified successfully with Paystack! Your plan or credits have been updated.")
          })
          .catch(err => {
            console.warn("Paystack redirect verify notice:", err)
          })
      })
    }
  }, [])

  // Handle email activation link (?activate=<token>)
  useEffect(() => {
    if (!activationToken) return
    let isMounted = true

    async function handleActivation() {
      setActivating(true)
      setActivationError("")
      const apiUrl = import.meta.env.VITE_API_URL || ""
      try {
        const res = await fetch(`${apiUrl}/api/auth/activate`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token: activationToken })
        })
        const data = await res.json()
        if (!res.ok) throw new Error(data.message || "Failed to activate account")

        // Clean up URL parameter cleanly
        try {
          if (window.history.replaceState) {
            const url = new URL(window.location.href)
            url.searchParams.delete("activate")
            url.searchParams.delete("token")
            window.history.replaceState({}, document.title, url.pathname + (url.search || ""))
          }
        } catch {
          // Safe fallback
        }

        // Clear all previous local/session state from any other account
        clearAllLocalState()

        // Store user and lead directly into interactive onboarding
        const activatedUser = { ...data, isNewRegistration: true, isOnboarded: false }
        sessionStorage.setItem("ll_current_user", JSON.stringify(activatedUser))
        await saveLocal("ll_onboarded", "0")
        setOnboarded(false)
        setOnboardingSkipped(false)
        try { sessionStorage.removeItem("ll_onboarding_skipped") } catch {}
        await saveLocal("ll_onboarding_skipped", "0")

        setInventory([])
        setRecipes([])
        setProductions([])
        setTransactions([])
        setExpenses([])

        try {
          await syncFromBackend()
          setTenantInfo(loadTenantInfo())
          setInventory(loadInventory([]))
          setProductions(loadProductions([]))
          setTransactions(loadTransactions([]))
          setExpenses(loadExpenses([]))
          const freshRecs = loadRecipes()
          if (freshRecs) setRecipes(freshRecs)
          setUsers(loadUsers())
          setCompany(loadCompany())
          setSettings({ accessoryPct: loadSetting("accessoryPct", 10), profitPct: loadSetting("profitPct", 40) })
          setOnboarded(false)
        } catch (syncErr) {
          console.error("Activation sync notice:", syncErr)
        }

        if (isMounted) {
          setCurrentUser(activatedUser)
          setActivationToken(null)
        }
      } catch (err) {
        if (isMounted) {
          setActivationError(err.message)
          setActivationToken(null)
        }
      } finally {
        if (isMounted) setActivating(false)
      }
    }

    handleActivation()
    return () => { isMounted = false }
  }, [activationToken])

  const setViewWithSync = (v) => {
    const targetView = typeof v === "string" ? v : "dashboard";
    goTo(targetView);
    if (targetView === "monthly" || targetView === "pandl" || targetView === "balance" || targetView === "expenses" || targetView === "records") {
      setExpenses(loadExpenses([]));
      setProductions(loadProductions([]));
    }

    // Fetch data on-demand specifically for the requested screen quietly in background
    fetchPageDataOnDemand(targetView).then(() => {
      if (targetView === "bank") setTransactions(loadTransactions([]));
      if (targetView === "expenses" || targetView === "monthly" || targetView === "pandl" || targetView === "balance") setExpenses(loadExpenses([]));
      if (targetView === "masterlist") {
        const recs = loadRecipes();
        if (recs) setRecipes(recs);
      }
    }).catch(err => {
      console.warn("Page data fetch notice:", err)
    })
  }

  const handleLogout = useCallback(() => {
    try {
      clearTempCalculatorState()
      // Non-blocking background sync attempt - will never stall logout
      syncToBackend().catch(err => console.warn("Background sync on logout notice:", err))
    } catch (e) {
      console.warn("Logout cleanup warning:", e)
    } finally {
      logout()
      try { sessionStorage.removeItem("ll_active_view") } catch {}
      setCurrentUser(null)
      setAuthMode(null)
      setSidebarOpen(false)
      setView("dashboard")
      setViewHistory(["dashboard"])
      setCompany(loadCompany())
      setTenantInfo(null)
      setOnboarded(false)
      setOnboardingSkipped(false)
      try { sessionStorage.removeItem("ll_onboarding_skipped") } catch {}
      saveLocal("ll_onboarding_skipped", "0").catch(() => {})
    }
  }, [])

  const handleExitOnboarding = useCallback((targetView) => {
    const dest = targetView === "calculator" ? "calculator" : "dashboard";

    // 1. Immediately update storage and memory flags
    saveMemoryAndStorageOnly("ll_onboarded", "1");
    saveMemoryAndStorageOnly("ll_onboarding_skipped", "0");
    try {
      sessionStorage.setItem("ll_onboarded", "1");
      sessionStorage.setItem("ll_onboarding_completed", "1");
      sessionStorage.setItem("ll_dismiss_onboarding_prompt", "1");
      sessionStorage.removeItem("ll_onboarding_skipped");
      sessionStorage.setItem("ll_active_view", dest);
    } catch {}

    // 2. Immediately update state so Onboarding unmounts and target screen displays
    setOnboarded(true);
    setOnboardingSkipped(false);
    setHasOnboardingParam(false);
    goTo(dest);
    setViewWithSync(dest);

    // 3. Update current user
    if (currentUser) {
      const normalizedUser = { ...currentUser, isNewRegistration: false, isOnboarded: true };
      try {
        sessionStorage.setItem("ll_current_user", JSON.stringify(normalizedUser));
      } catch {}
      setCurrentUser(normalizedUser);
    }

    // 4. Clean up URL
    try {
      if (window.history.replaceState) {
        const url = new URL(window.location.href);
        url.searchParams.delete("onboarding");
        window.history.replaceState({}, document.title, url.pathname + (url.search || ""));
      }
    } catch {
      // Safe URL history fallback
    }

    // 5. Asynchronously persist to backend without blocking the user
    Promise.all([
      saveLocal("ll_onboarded", "1").catch(() => {}),
      completeOnboardingOnServer().catch(err => console.warn("completeOnboardingOnServer notice:", err)),
      syncToBackend().catch(err => console.warn("syncToBackend notice:", err))
    ]).catch(() => {});
  }, [currentUser, setViewWithSync]);

  const handleSkipOnboarding = useCallback(async () => {
    try {
      sessionStorage.setItem("ll_onboarding_skipped", "1");
    } catch {}
    await saveLocal("ll_onboarding_skipped", "1");
    setOnboardingSkipped(true);
    setHasOnboardingParam(false);
    try {
      if (window.history.replaceState) {
        const url = new URL(window.location.href);
        url.searchParams.delete("onboarding");
        window.history.replaceState({}, document.title, url.pathname + (url.search || ""));
      }
    } catch {}
    setViewWithSync("dashboard");
  }, [setViewWithSync]);

  const gold = company.primaryColor || "var(--gold)"
  const sidebar = company.sidebarColor || "var(--sidebar)"

  // Apply brand colour globally — must be before any conditional returns
  useEffect(() => {
    document.documentElement.style.setProperty("--gold", gold)
    document.documentElement.style.setProperty("--sidebar", sidebar)
  }, [gold, sidebar])

  const role = currentUser?.role || "owner"
  const nav = [
    { id: "home", label: "BakeWealth Home", icon: HomeIcon, roles: ["owner", "production", "customer_service"] },
    { id: "dashboard", label: "Dashboard", icon: LayoutDashboard, roles: ["owner", "production", "customer_service"] },
    { id: "_ops", label: "Operations", icon: null, roles: ["owner", "production", "customer_service"], divider: true },
    { id: "masterlist", label: "Master List", icon: Layers, roles: ["owner", "production"] },
    { id: "stockadjust", label: "Stock Adjustment", icon: ClipboardCheck, roles: ["owner", "production"] },
    { id: "calculator", label: "Order Calculator", icon: Calculator, roles: ["owner", "production"] },
    { id: "clients", label: "Clients", icon: Users, roles: ["owner", "customer_service", "production"] },

    { id: "receipts", label: "Receipt Scanner", icon: Receipt, roles: ["owner", "production"] },
    { id: "shopping", label: "Shopping List", icon: ShoppingCart, roles: ["owner", "production"] },
    { id: "quotes", label: "Quotes", icon: MessageSquare, roles: ["owner", "customer_service"] },
    { id: "records", label: "Order History", icon: History, roles: ["owner", "customer_service"] },
    { id: "prodlist", label: "Production List", icon: Calendar, roles: ["owner", "production"] },
    { id: "invoices", label: "Invoices", icon: FileText, roles: ["owner", "customer_service"] },
    { id: "_accounts", label: "Accounts", icon: null, roles: ["owner"], divider: true },
    { id: "purchases", label: "Purchases", icon: ShoppingBag, roles: ["owner"] },
    { id: "payables", label: "Credit Purchases", icon: CreditCard, roles: ["owner"] },
    { id: "expenses", label: "Expenses", icon: Banknote, roles: ["owner"] },
    { id: "bank", label: "Bank Statement", icon: FileSpreadsheet, roles: ["owner"] },
    { id: "_reports", label: "Reports & Intelligence", icon: null, roles: ["owner"], divider: true },
    { id: "assistant", label: "AI Financial Advisor", icon: Sparkles, roles: ["owner"], badge: "PRO" },
    { id: "monthly", label: "Monthly Overview", icon: BarChart3, roles: ["owner"] },
    { id: "pandl", label: "P&L Statement", icon: TrendingUp, roles: ["owner"] },
    { id: "balance", label: "Balance Sheet", icon: Scale, roles: ["owner"] },
    { id: "cashflow", label: "Cash Flow", icon: FileSpreadsheet, roles: ["owner"] },
    { id: "ledger", label: "General Ledger", icon: BookOpen, roles: ["owner"] },
    { id: "_system", label: "System", icon: null, roles: ["owner", "production", "customer_service"], divider: true },
    { id: "settings", label: "Settings", icon: SettingsIcon, roles: ["owner"] },
  ].filter(n => n.roles.includes(role))

  const goTo2 = (id) => { goTo(id); setSidebarOpen(false) }

  if (isFreePackPath || view === "free-pack") {
    return (
      <Suspense fallback={<FullPageLoader message="Loading your free baker's pack..." />}>
        <FreePackPage />
      </Suspense>
    )
  }

  if (isSuperAdminRoute) {
    return (
      <>
        <style>{`@import url('https://fonts.googleapis.com/css2?family=Playfair+Display:wght@400;600;700&family=DM+Sans:opsz,wght@9..40,400;9..40,500&display=swap');*{box-sizing:border-box}body{margin:0;font-family:'DM Sans',sans-serif}:root{--gold:#C8912A;--bg:#F4EEE4;--panel:#FDFAF4;--text:#291608;--muted:#8C6E52;--border:#E0D3BB;--accent:#C8912A}`}</style>
        <Suspense fallback={<Spinner />}>
          <SuperAdminDashboard />
        </Suspense>
      </>
    )
  }

  if (activating) {
    return <>
      <style>{`@import url('https://fonts.googleapis.com/css2?family=Playfair+Display:wght@400;600;700&family=DM+Sans:opsz,wght@9..40,400;9..40,500&display=swap');*{box-sizing:border-box}body{margin:0}:root{--gold:${gold};--sidebar:${sidebar};--bg:#F4EEE4;--panel:#FDFAF4;--text:#291608;--muted:#8C6E52;--border:#E0D3BB;--accent:${gold}}`}</style>
      <FullPageLoader message="Activating your Bakewealth account and launching your onboarding session..." />
    </>
  }

  if (initialSyncing) {
    return <>
      <style>{`@import url('https://fonts.googleapis.com/css2?family=Playfair+Display:wght@400;600;700&family=DM+Sans:opsz,wght@9..40,400;9..40,500&display=swap');*{box-sizing:border-box}body{margin:0}:root{--gold:${gold};--sidebar:${sidebar};--bg:#F4EEE4;--panel:#FDFAF4;--text:#291608;--muted:#8C6E52;--border:#E0D3BB;--accent:${gold}}`}</style>
      <FullPageLoader message="Loading your bakery records from the database..." />
    </>
  }

  if (!currentUser) {
    if (view === "privacy") {
      return (
        <Suspense fallback={<FullPageLoader message="Loading Privacy Policy..." />}>
          <PrivacyPolicy onBack={() => setView("home")} />
        </Suspense>
      )
    }

    if (view === "terms") {
      return (
        <Suspense fallback={<FullPageLoader message="Loading Terms of Service..." />}>
          <TermsOfService onBack={() => setView("home")} />
        </Suspense>
      )
    }

    if (authMode) {
      return <>
        <style>{`@import url('https://fonts.googleapis.com/css2?family=Playfair+Display:wght@400;600;700&family=DM+Sans:opsz,wght@9..40,400;9..40,500&display=swap');*{box-sizing:border-box}body{margin:0}:root{--gold:${gold};--sidebar:${sidebar};--bg:#F4EEE4;--panel:#FDFAF4;--text:#291608;--muted:#8C6E52;--border:#E0D3BB;--accent:${gold}}
.main-content{color:var(--text)}
.main-content h1,.main-content h2,.main-content h3{color:var(--text)}@keyframes spin{to{transform:rotate(360deg)}}`}</style>
        <Suspense fallback={<FullPageLoader message="Loading application..." />}>
          <Login
            initialTab={authMode}
            initialError={activationError}
            onBackToHome={() => setAuthMode(null)}
            onOpenPrivacy={() => setView("privacy")}
            onOpenTerms={() => setView("terms")}
            onLogin={async (u) => {
              setInitialSyncing(true);
              clearAllLocalState();
              sessionStorage.setItem("ll_current_user", JSON.stringify(u));
              const isUserOnboarded = Boolean(u?.isOnboarded ?? u?.tenant?.settings?.onboarded ?? false);
              await saveLocal("ll_onboarded", isUserOnboarded ? "1" : "0");
              setOnboarded(isUserOnboarded);
              setOnboardingSkipped(false);
              try { sessionStorage.removeItem("ll_onboarding_skipped") } catch {}
              await saveLocal("ll_onboarding_skipped", "0");

              setInventory([]);
              setRecipes([]);
              setProductions([]);
              setTransactions([]);
              setExpenses([]);

              try {
                await syncFromBackend();
                setTenantInfo(loadTenantInfo());
                setInventory(loadInventory([]));
                setProductions(loadProductions([]));
                setTransactions(loadTransactions([]));
                setExpenses(loadExpenses([]));
                const freshRecs = loadRecipes();
                if (freshRecs) setRecipes(freshRecs);
                setUsers(loadUsers());
                setCompany(loadCompany());
                setSettings({ accessoryPct: loadSetting("accessoryPct", 10), profitPct: loadSetting("profitPct", 40) });
                setOnboarded(loadLocal("ll_onboarded", "0") === "1");
              } catch (err) {
                console.error("Login sync notice:", err);
              } finally {
                setCurrentUser(u);
                setAuthMode(null);
                setInitialSyncing(false);
              }
            }}
          />
        </Suspense>
      </>
    }

    return (
      <Suspense fallback={<FullPageLoader message="Loading BakeWealth..." />}>
        <HomePage
          onLoginClick={() => setAuthMode("login")}
          onRegisterClick={() => setAuthMode("register")}
          currentUser={null}
          onOpenPrivacy={() => setView("privacy")}
          onOpenTerms={() => setView("terms")}
        />
      </Suspense>
    )
  }

  if (currentUser && view === "home") {
    return (
      <Suspense fallback={<FullPageLoader message="Loading BakeWealth Home..." />}>
        <HomePage
          onGoToDashboard={(target) => {
            const dest = typeof target === "string" ? target : "dashboard";
            if (dest === "credits" || dest === "tokens" || dest === "settings") {
              setSettingsTab("tokens");
              goTo("settings");
            } else {
              goTo(dest);
            }
          }}
          currentUser={currentUser}
          onLogout={handleLogout}
          onOpenPrivacy={() => goTo("privacy")}
          onOpenTerms={() => goTo("terms")}
        />
      </Suspense>
    )
  }

  // Show onboarding whenever the authenticated user has not completed onboarding and hasn't skipped yet
  const shouldShowOnboarding = Boolean(
    currentUser && !onboarded && !onboardingSkipped
  )

  if (shouldShowOnboarding) {
    return (
      <Suspense fallback={<Spinner />}>
        <Onboarding
          gold={gold}
          company={company}
          setCompany={setCompany}
          inventory={inventory}
          setInventory={setInventory}
          recipes={recipes}
          setRecipes={setRecipes}
          settings={settings}
          setSettings={setSettings}
          onComplete={target => handleExitOnboarding(target || "calculator")}
          onSkip={() => handleSkipOnboarding()}
          onBack={() => handleSkipOnboarding()}
          setView={v => {
            if (v === "calculator") handleExitOnboarding("calculator");
            else if (v === "dashboard") handleExitOnboarding("dashboard");
            else setViewWithSync(v);
          }}
        />
      </Suspense>
    )
  }

  const sidebarContent = <>
    <div style={{ padding: "18px 16px 14px", borderBottom: "1px solid rgba(200,145,42,0.2)", display: "flex", alignItems: "center", gap: 10 }}>
      <img src={company.logo || "/Bakewealthlogo.jpeg"} alt="logo" style={{ width: 32, height: 32, borderRadius: 6, objectFit: "cover", flexShrink: 0, border: "1px solid rgba(200,145,42,0.3)", background: "#fff" }} />
      <div><div style={{ fontFamily: "'Playfair Display',serif", fontSize: 16, color: gold, fontWeight: 700, lineHeight: 1.2 }}>{company.name || "BakeWealth"}</div><div style={{ fontSize: 9, color: "#7B5A3A", textTransform: "uppercase", letterSpacing: 2, marginTop: 1 }}>Bakery Books</div></div>
    </div>
    <div style={{ flex: 1, paddingTop: 8, overflowY: "auto" }}>
      {nav.map(n => n.divider
        ? <div key={n.id} style={{ padding: "10px 16px 4px", fontSize: 9.5, color: "#5A3D20", textTransform: "uppercase", letterSpacing: 1.5, fontWeight: 600, marginTop: 4 }}>{n.label}</div>
        : <div key={n.id} onClick={() => goTo2(n.id)} style={{ display: "flex", alignItems: "center", gap: 10, padding: "9px 16px", cursor: "pointer", fontSize: 13, fontWeight: view === n.id ? 500 : 400, color: view === n.id ? gold : "#8B6B4A", background: view === n.id ? "rgba(200,145,42,0.1)" : "transparent", borderLeft: `2px solid ${view === n.id ? gold : "transparent"}`, transition: "all 0.15s" }}>
            {n.icon && <n.icon size={16} style={{ flexShrink: 0, color: view === n.id ? gold : "#8B6B4A" }} />}
            <span>{n.label}</span>
            {n.badge && (
              <span style={{ marginLeft: "auto", fontSize: 9.5, fontWeight: 700, padding: "1px 5px", borderRadius: 4, background: "rgba(200,145,42,0.18)", color: gold, border: "1px solid rgba(200,145,42,0.3)" }}>
                {n.badge}
              </span>
            )}
          </div>
      )}
    </div>
    <div style={{ padding: "12px 16px", borderTop: "1px solid rgba(200,145,42,0.15)", flexShrink: 0 }}>
      <div style={{ fontSize: 11.5, color: "#8B6B4A", fontWeight: 500, marginBottom: 6, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
        {currentUser?.name || "User"}
      </div>
      <button
        onClick={handleLogout}
        style={{
          width: "100%",
          padding: "7px 10px",
          background: "rgba(200,145,42,0.1)",
          border: "1px solid rgba(200,145,42,0.25)",
          borderRadius: 6,
          color: gold,
          fontSize: 12,
          fontWeight: 500,
          cursor: "pointer",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          gap: 6,
          transition: "all 0.15s"
        }}
        onMouseEnter={e => e.currentTarget.style.background = "rgba(200,145,42,0.2)"}
        onMouseLeave={e => e.currentTarget.style.background = "rgba(200,145,42,0.1)"}
      >
        <LogOut size={13} />
        <span>Log Out</span>
      </button>
    </div>
  </>

  let trialExpiryText = null
  if (tenantInfo && tenantInfo.createdAt && tenantInfo.settings?.plan !== "pro") {
    const trialLengthMs = 30 * 24 * 60 * 60 * 1000
    const expires = new Date(tenantInfo.createdAt).getTime() + trialLengthMs
    const diffDays = Math.ceil((expires - new Date().getTime()) / (1000 * 60 * 60 * 24))
    if (diffDays <= 3 && diffDays >= 0) {
      trialExpiryText = `Trial ends in ${diffDays} day${diffDays !== 1 ? 's' : ''}`
    }
  }

  return <>
    <style>{`
      @import url('https://fonts.googleapis.com/css2?family=Playfair+Display:wght@400;600;700&family=DM+Sans:opsz,wght@9..40,400;9..40,500&display=swap');
      *{box-sizing:border-box}body{margin:0;padding:0}
      :root{--gold:${gold};--sidebar:${sidebar};--bg:#F4EEE4;--panel:#FDFAF4;--text:#291608;--muted:#8C6E52;--border:#E0D3BB;--accent:${gold}}
      @keyframes spin{to{transform:rotate(360deg)}}
    `}</style>

    <div style={{ display: "flex", height: "100dvh", minHeight: "100vh", fontFamily: "'DM Sans',sans-serif", background: "var(--bg)", overflow: "hidden", maxWidth: "100vw" }}>

      {/* Desktop sidebar */}
      {!isMobile && <div style={{ width: 200, background: "var(--sidebar)", display: "flex", flexDirection: "column", flexShrink: 0, height: "100dvh" }}>{sidebarContent}</div>}

      {/* Mobile sidebar overlay */}
      {isMobile && sidebarOpen && <div style={{ position: "fixed", inset: 0, zIndex: 200, display: "flex" }}>
        <div style={{ width: "min(260px, 80vw)", background: "var(--sidebar)", display: "flex", flexDirection: "column", height: "100%", boxShadow: "4px 0 24px rgba(0,0,0,0.35)" }}>{sidebarContent}</div>
        <div style={{ flex: 1, background: "rgba(0,0,0,0.5)", backdropFilter: "blur(2px)" }} onClick={() => setSidebarOpen(false)} />
      </div>}

      {/* Main */}
      <div style={{ flex: 1, overflowY: "auto", overflowX: "hidden", display: "flex", flexDirection: "column", minWidth: 0 }}>
        {/* Top Header Bar */}
        <div className="bw-topbar" style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: isMobile ? "10px 12px" : "14px 24px",
          background: "var(--sidebar)",
          borderBottom: "1px solid rgba(200,145,42,0.15)",
          position: "sticky",
          top: 0,
          zIndex: 50,
          flexShrink: 0,
          gap: 8,
          minWidth: 0
        }}>
          <div className="bw-topbar-brand" style={{ display: "flex", alignItems: "center", gap: isMobile ? 8 : 12, minWidth: 0, flex: "1 1 auto" }}>
            {isMobile && (
              <button onClick={() => setSidebarOpen(!sidebarOpen)} aria-label="Open navigation menu" style={{ background: "none", border: "none", cursor: "pointer", padding: 6, marginLeft: -4, color: gold, display: "flex", alignItems: "center", flexShrink: 0 }}>
                <Menu size={22} />
              </button>
            )}
            <img src={company.logo || "/Bakewealthlogo.jpeg"} alt="logo" style={{ width: 28, height: 28, borderRadius: 6, objectFit: "cover", border: "1px solid rgba(200,145,42,0.3)", background: "#fff", flexShrink: 0 }} />
            <div className="bw-topbar-title" style={{ fontFamily: "'Playfair Display',serif", fontSize: isMobile ? 14.5 : 16, color: gold, fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{company.name || "BakeWealth"}</div>
            {!isMobile && <div style={{ fontSize: 12, color: "#8B6B4A", marginLeft: 10, background: "rgba(200,145,42,0.1)", padding: "2px 8px", borderRadius: 4, whiteSpace: "nowrap" }}>{nav.find(n => n.id === view)?.label || (view === "onboarding" ? "Setup Wizard" : (typeof view === "string" ? view : ""))}</div>}
          </div>

          <div className="bw-topbar-actions" style={{ display: "flex", alignItems: "center", gap: isMobile ? 6 : 10, flexShrink: 0 }}>
            <button
              type="button"
              className="bw-topbar-btn"
              onClick={() => {
                setHelpTopic(resolveHelpTopicForView(view))
                setHelpModalOpen(true)
              }}
              title="Need Help? Ask AI Assistant"
              style={{
                background: "rgba(200,145,42,0.14)",
                border: "1px solid rgba(200,145,42,0.4)",
                borderRadius: 6,
                padding: isMobile ? "6px 8px" : "6px 12px",
                color: gold,
                fontSize: 12,
                fontWeight: 600,
                cursor: "pointer",
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                transition: "all 0.15s",
                flexShrink: 0
              }}
              onMouseEnter={e => e.currentTarget.style.background = "rgba(200,145,42,0.22)"}
              onMouseLeave={e => e.currentTarget.style.background = "rgba(200,145,42,0.14)"}
            >
              <Sparkles size={14} color={gold} />
              {!isMobile && <span>Need Help? Ask AI</span>}
            </button>
            <button
              type="button"
              className="bw-topbar-btn"
              onClick={() => setCurrencyModalOpen(true)}
              title="Change Business Currency or Convert"
              style={{
                background: "rgba(200,145,42,0.14)",
                border: "1px solid rgba(200,145,42,0.4)",
                borderRadius: 6,
                padding: isMobile ? "6px 8px" : "6px 12px",
                color: gold,
                fontSize: 12,
                fontWeight: 600,
                cursor: "pointer",
                display: "inline-flex",
                alignItems: "center",
                gap: isMobile ? 4 : 6,
                transition: "all 0.15s",
                flexShrink: 0,
                whiteSpace: "nowrap"
              }}
              onMouseEnter={e => e.currentTarget.style.background = "rgba(200,145,42,0.22)"}
              onMouseLeave={e => e.currentTarget.style.background = "rgba(200,145,42,0.14)"}
            >
              <span style={{ fontSize: 13 }}>💱</span>
              <span>{isMobile ? (company.currency || "NGN") : `${company.currencySymbol || "₦"} ${company.currency || "NGN"}`}</span>
              {!isMobile && <span style={{ fontSize: 10.5, opacity: 0.8, marginLeft: 2 }}>· Convert</span>}
            </button>
            {trialExpiryText && !isMobile && (
              <div style={{
                background: "#FFF1F1",
                border: "1px solid #FFCDCD",
                color: "#B03A2E",
                fontSize: 12,
                fontWeight: 600,
                padding: "4px 12px",
                borderRadius: 20,
                display: "flex",
                alignItems: "center",
                gap: 6,
                boxShadow: "0 2px 4px rgba(176,58,46,0.05)",
                whiteSpace: "nowrap"
              }}>
                <span>⏳</span>
                <span>{trialExpiryText}</span>
              </div>
            )}
            <button
              onClick={handleLogout}
              title="Log Out"
              className="bw-topbar-btn"
              style={{
                background: "rgba(200,145,42,0.08)",
                border: "1px solid rgba(200,145,42,0.25)",
                borderRadius: 6,
                padding: isMobile ? "6px 8px" : "6px 12px",
                color: gold,
                fontSize: 12,
                fontWeight: 500,
                cursor: "pointer",
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                transition: "all 0.15s",
                flexShrink: 0
              }}
              onMouseEnter={e => e.currentTarget.style.background = "rgba(200,145,42,0.18)"}
              onMouseLeave={e => e.currentTarget.style.background = "rgba(200,145,42,0.08)"}
            >
              <LogOut size={14} />
              {!isMobile && <span>Log Out</span>}
            </button>
          </div>
        </div>

        <div className="main-content" style={{ padding: isMobile ? "12px" : "24px 26px", flex: 1, overflowY: "auto", overflowX: "hidden", color: "var(--text)" }}>
          {loading ? <Spinner /> :
            <Suspense fallback={<Spinner />}>
              {view === "dashboard" && (
                <Dashboard
                  productions={productions}
                  inventory={inventory}
                  expenses={expenses}
                  setView={setViewWithSync}
                  user={currentUser}
                  tenantInfo={tenantInfo}
                  onboarded={onboarded}
                  onboardingSkipped={onboardingSkipped}
                />
              )}
              {view === "onboarding" && (
                <Onboarding
                  gold={gold}
                  company={company}
                  setCompany={setCompany}
                  inventory={inventory}
                  setInventory={setInventory}
                  recipes={recipes}
                  setRecipes={setRecipes}
                  settings={settings}
                  setSettings={setSettings}
                  onComplete={target => handleExitOnboarding(target || "calculator")}
                  onSkip={() => handleSkipOnboarding()}
                  onBack={() => setViewWithSync("dashboard")}
                  setView={v => {
                    if (v === "calculator") handleExitOnboarding("calculator");
                    else if (v === "dashboard") handleExitOnboarding("dashboard");
                    else setViewWithSync(v);
                  }}
                />
              )}
              {view === "masterlist" && <MasterList inventory={inventory} setInventory={setInventory} recipes={recipes} setRecipes={setRecipes} productions={productions} user={currentUser} setView={setViewWithSync} company={company} />}
              {view === "stockadjust" && <StockAdjustment inventory={inventory} setInventory={setInventory} setView={setViewWithSync} />}
              {(view === "openingstock" || view === "stock") && <Settings company={company} setCompany={setCompany} settings={settings} setSettings={setSettings} users={users} setUsers={setUsers} inventory={inventory} setInventory={setInventory} user={currentUser} setView={setViewWithSync} initialTab="stock" />}
              {view === "calculator" && <OrderCalculator inventory={inventory} setInventory={setInventory} recipes={recipes} setRecipes={setRecipes} settings={settings} setView={setViewWithSync} company={company} />}
              {view === "clients" && <Clients setView={setViewWithSync} company={company} />}
              {view === "production" && <ProductionEntry inventory={inventory} setInventory={setInventory} recipes={recipes} productions={productions} setProductions={setProductions} settings={settings} setView={setViewWithSync} user={currentUser} />}
              {view === "receipts" && <ReceiptScanner inventory={inventory} setInventory={setInventory} expenses={expenses} setExpenses={setExpenses} setView={setViewWithSync} />}
              {view === "purchases" && <Purchases inventory={inventory} setInventory={setInventory} expenses={expenses} setExpenses={setExpenses} setView={setViewWithSync} isOwner={!currentUser || currentUser?.role === "owner"} company={company} />}
              {view === "expenses" && <Expenses expenses={expenses} setExpenses={setExpenses} isOwner={!currentUser || currentUser?.role === "owner"} company={company} />}
              {view === "quotes" && <QuotesPage inventory={inventory} setInventory={setInventory} recipes={recipes} setView={setViewWithSync} productions={productions} setProductions={setProductions} />}
              {view === "records" && <Records productions={productions} setProductions={setProductions} setView={setViewWithSync} setPrefillProd={setPrefillProd} user={currentUser} company={company} />}
              {view === "prodlist" && <ProductionList productions={productions} setProductions={setProductions} company={company} setView={setViewWithSync} inventory={inventory} setInventory={setInventory} recipes={recipes} />}
              {view === "bank" && <BankImport transactions={transactions} setTransactions={setTransactions} productions={productions} setProductions={setProductions} expenses={expenses} setExpenses={setExpenses} />}
              {view === "assistant" && (
                <FinancialAssistant
                  setView={setViewWithSync}
                  user={currentUser}
                  tenantInfo={tenantInfo}
                  company={company}
                  onUpgradePlan={() => {
                    setSettingsTab("tokens")
                    setViewWithSync("settings")
                  }}
                />
              )}
              {view === "monthly" && <MonthlyOverview inventory={inventory} recipes={recipes} productions={productions} setProductions={setProductions} expenses={expenses} setExpenses={setExpenses} company={company} isOwner={!currentUser || currentUser?.role === "owner"} />}
              {view === "pandl" && <PandL productions={productions} expenses={expenses} company={company} />}
              {view === "payables" && <Payables inventory={inventory} setInventory={setInventory} />}
              {view === "balance" && <BalanceSheet productions={productions} expenses={expenses} inventory={inventory} transactions={transactions} company={company} />}
              {view === "cashflow" && <CashFlow productions={productions} expenses={expenses} transactions={transactions} company={company} />}
              {view === "ledger" && <GeneralLedgerView company={company} />}
              {typeof view === "string" && view.startsWith("metric_breakdown") && (() => {
                const [, mKey, mYear, mMonth] = view.split(":")
                return (
                  <MetricBreakdown
                    initialMetric={mKey || "cash_received"}
                    initialYear={mYear ? Number(mYear) : undefined}
                    initialMonth={mMonth ? Number(mMonth) : undefined}
                    setView={setViewWithSync}
                    company={company}
                  />
                )
              })()}
              {view === "shopping" && <ShoppingList inventory={inventory} setInventory={setInventory} company={company} />}
              {view === "invoices" && <Invoices productions={productions} company={company} prefillProd={prefillProd} setPrefillProd={setPrefillProd} isOwner={!currentUser || currentUser?.role === "owner"} />}
              {view === "settings" && <Settings company={company} setCompany={setCompany} settings={settings} setSettings={setSettings} users={users} setUsers={setUsers} inventory={inventory} setInventory={setInventory} user={currentUser} setView={setViewWithSync} initialTab={settingsTab} />}
              {view === "privacy" && <PrivacyPolicy onBack={() => goBack()} />}
              {view === "terms" && <TermsOfService onBack={() => goBack()} />}
              {view === "free-pack" && <FreePackPage />}
            </Suspense>
          }
        </div>
        {viewHistory.length > 1 && (
          <button
            onClick={goBack}
            style={{
              position: "fixed",
              bottom: 24,
              right: 24,
              zIndex: 9999,
              background: "var(--gold)",
              color: "#fff",
              border: "none",
              borderRadius: "50px",
              padding: "12px 22px",
              fontSize: "14px",
              fontWeight: "600",
              cursor: "pointer",
              boxShadow: "0 4px 16px rgba(200, 145, 42, 0.45)",
              display: "flex",
              alignItems: "center",
              gap: 6,
              transition: "transform 0.15s ease, background 0.15s ease",
            }}
            onMouseEnter={e => {
              e.currentTarget.style.transform = "scale(1.05)";
              e.currentTarget.style.background = "#b8832a";
            }}
            onMouseLeave={e => {
              e.currentTarget.style.transform = "scale(1)";
              e.currentTarget.style.background = "var(--gold)";
            }}
          >
            ← Back
          </button>
        )}
      </div>
    </div>

    <TokenPurchaseModal
      isOpen={tokenModalOpen}
      onClose={() => setTokenModalOpen(false)}
      currentBalance={tenantInfo?.tokenBalance || 0}
      isInsufficient={tokenModalData.isInsufficient}
      requiredTokens={tokenModalData.requiredTokens || 2}
      requiredCredits={tokenModalData.requiredCredits || 2}
      company={company}
      onOpenSettings={() => {
        setSettingsTab("tokens")
        setViewWithSync("settings")
      }}
    />

    <PlanLimitModal
      isOpen={planLimitModalOpen}
      onClose={() => setPlanLimitModalOpen(false)}
      limitData={planLimitData}
      onUpgradePlan={() => {
        setSettingsTab("tokens")
        setViewWithSync("settings")
      }}
      onOpenSettings={() => {
        setSettingsTab("tokens")
        setViewWithSync("settings")
      }}
    />

    <HelpAssistantModal
      isOpen={helpModalOpen}
      onClose={() => setHelpModalOpen(false)}
      initialTopic={helpTopic}
      user={currentUser}
      company={company}
    />

    <CurrencyConverterModal
      isOpen={currencyModalOpen}
      onClose={() => setCurrencyModalOpen(false)}
      company={company}
      setCompany={setCompany}
    />
  </>
}
