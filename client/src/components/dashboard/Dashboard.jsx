/**
 * Dashboard.jsx
 * ----------------------------------------------------------------------------
 * Home dashboard.
 * Shows the weekly metrics, pending orders list, low stock alerts, monthly revenue,
 * and quick actions.
 * ----------------------------------------------------------------------------
 */
import React, { useState, useEffect } from "react"
import { Btn, Card, Badge } from "../common/ui.jsx"
import { fmt } from "../../lib/helpers.js"
import { loadLocal, saveLocal } from "../../lib/data.js"
import { fetchDashboardMetrics } from "../../lib/accountingApi.js"
import { AlertTriangle, Coins, Truck, Calendar, ClipboardList, Zap, Calculator, ShoppingCart, Banknote, Cake, Sparkles, Check, ArrowRight } from "lucide-react"

export function Dashboard({ productions, inventory, expenses, setView, user, tenantInfo, onboarded, onboardingSkipped }) {
  const today = new Date()
  const todayStr = today.toISOString().slice(0, 10)
  const currentMonthStr = today.toISOString().slice(0, 7)

  // Onboarding status: strictly check if user has completed onboarding
  const isUserOnboarded = Boolean(
    onboarded === true ||
    user?.isOnboarded === true ||
    tenantInfo?.settings?.onboarded === true ||
    loadLocal("ll_onboarded", "0") === "1" ||
    (typeof sessionStorage !== "undefined" && (sessionStorage.getItem("ll_onboarded") === "1" || sessionStorage.getItem("ll_onboarding_completed") === "1"))
  )

  const isSetupPending = !isUserOnboarded && Boolean(
    (typeof onboarded === "boolean" && !onboarded) ||
    onboardingSkipped ||
    loadLocal("ll_onboarding_skipped", "0") === "1" ||
    (tenantInfo?.settings && tenantInfo.settings.onboarded === false)
  )

  const [showSkippedModal, setShowSkippedModal] = useState(() => {
    if (isUserOnboarded || !isSetupPending) return false
    try {
      if (sessionStorage.getItem("ll_dismiss_onboarding_prompt") === "1") return false
    } catch {}
    return true
  })

  const dismissSkippedModal = () => {
    setShowSkippedModal(false)
    try {
      sessionStorage.setItem("ll_dismiss_onboarding_prompt", "1")
    } catch {}
  }

  // Complimentary Premium Trial banner state & calculations
  const trialInfo = tenantInfo?.settings?.grantedTrial || null
  const planExpiresAt = tenantInfo?.settings?.planExpiresAt || null
  const isPremiumTrialActive = Boolean(
    trialInfo &&
    planExpiresAt &&
    new Date(planExpiresAt).getTime() > Date.now()
  )

  const trialDaysRemaining = planExpiresAt
    ? Math.max(0, Math.ceil((new Date(planExpiresAt).getTime() - Date.now()) / (1000 * 60 * 60 * 24)))
    : null

  const formattedTrialExpiry = planExpiresAt
    ? new Date(planExpiresAt).toLocaleDateString('en-US', {
        weekday: 'short',
        month: 'short',
        day: 'numeric'
      })
    : 'Soon'

  const [trialBannerDismissed, setTrialBannerDismissed] = useState(() => {
    const key = `ll_dismiss_trial_${trialInfo?.grantedAt || planExpiresAt || 'active'}`
    return loadLocal(key, false)
  })

  const dismissTrialBanner = () => {
    const key = `ll_dismiss_trial_${trialInfo?.grantedAt || planExpiresAt || 'active'}`
    setTrialBannerDismissed(true)
    saveLocal(key, true)
  }

  // 1. This week at a glance calculations
  const next7Days = new Date()
  next7Days.setDate(today.getDate() + 7)
  const next7DaysStr = next7Days.toISOString().slice(0, 10)

  const thisWeekOrders = productions.filter(p => {
    if (!p.deliveryDate) return false
    return p.deliveryDate >= todayStr && p.deliveryDate <= next7DaysStr && !["delivered", "cancelled"].includes((p.status || "").toLowerCase())
  })
  const numThisWeek = thisWeekOrders.length

  const sortedThisWeek = [...thisWeekOrders].sort((a, b) => (a.deliveryDate || "").localeCompare(b.deliveryDate || ""))
  const nextDeliveryDate = sortedThisWeek.length > 0 ? sortedThisWeek[0].deliveryDate : "None scheduled"

  const pendingThisWeek = thisWeekOrders.filter(p => (p.status || "").toLowerCase() === "pending").length
  const readyThisWeek = thisWeekOrders.filter(p => (p.status || "").toLowerCase() === "ready").length

  // 2. Next 3 orders due calculations
  const upcomingOrders = productions
    .filter(p => !["delivered", "cancelled"].includes((p.status || "").toLowerCase()))
    .sort((a, b) => (a.deliveryDate || "9999").localeCompare(b.deliveryDate || "9999"))
  const next3Orders = upcomingOrders.slice(0, 3)

  // 3. Month-end Lock Banner calculations
  const lastDayOfMonth = new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate()
  const currentDay = today.getDate()
  const daysLeft = lastDayOfMonth - currentDay
  const isFirstOfMonth = currentDay === 1

  const currentMonthName = today.toLocaleString('default', { month: 'long' })
  const prevMonthDate = new Date(today.getFullYear(), today.getMonth() - 1, 1)
  const prevMonthName = prevMonthDate.toLocaleString('default', { month: 'long' })
  const prevMonth = prevMonthName

  // Check if previous month is locked
  const lockKey = `ll_lock_${prevMonthDate.toISOString().slice(0, 7)}`
  const isPrevMonthLocked = loadLocal(lockKey, false)

  const [bannerDismissed, setBannerDismissed] = useState(() => {
    return loadLocal(`ll_dismiss_banner_${currentMonthStr}_${currentDay}`, false)
  })
  const dismissBanner = () => {
    setBannerDismissed(true)
    saveLocal(`ll_dismiss_banner_${currentMonthStr}_${currentDay}`, true)
  }

  const showBanner = !bannerDismissed && (daysLeft <= 2 || (isFirstOfMonth && !isPrevMonthLocked))

  // 4. Financial Calculations for Current Month (Confirmed Orders Only)
  const currentMonthProds = productions.filter(p => {
    const isDelivered = (p.status || "").toLowerCase() === "delivered"
    const matchesMonth = p.deliveryDate ? p.deliveryDate.startsWith(currentMonthStr) : (p.orderDate && p.orderDate.startsWith(currentMonthStr))
    return isDelivered && matchesMonth
  })

  const currentMonthExpenses = expenses.filter(e => e.date && e.date.startsWith(currentMonthStr))

  const rev = currentMonthProds.reduce((s, p) => s + (p.salePrice || 0), 0)
  const cost = currentMonthProds.reduce((s, p) => s + (p.cost || 0) + (p.deliveryCost || 0), 0)
  const expTotal = currentMonthExpenses.reduce((s, e) => s + (e.amount || 0), 0)
  const profit = rev - cost - expTotal
  const margin = rev > 0 ? Math.round((profit / rev) * 100) : 0
  const monthLabel = today.toLocaleString('default', { month: 'short', year: 'numeric' })

  // 4b. BakeWealth 3 Foundation Metrics from Double-Entry General Ledger (Rule 3)
  const [glYear, setGlYear] = useState(today.getFullYear())
  const [glMonth, setGlMonth] = useState(today.getMonth() + 1)
  const [glMetrics, setGlMetrics] = useState(null)
  const [loadingGl, setLoadingGl] = useState(false)
  const [glError, setGlError] = useState("")
  const [glReloadKey, setGlReloadKey] = useState(0)

  const glMonthLabel = new Date(glYear, glMonth - 1, 1).toLocaleString('default', { month: 'short', year: 'numeric' })
  const openBreakdown = (metricKey) => setView(`metric_breakdown:${metricKey}:${glYear}:${glMonth}`)

  useEffect(() => {
    let isMounted = true
    if (user?.role === "owner" || !user) {
      setLoadingGl(true)
      setGlError("")
      fetchDashboardMetrics({ year: glYear, month: glMonth })
        .then(data => {
          if (isMounted) setGlMetrics(data)
        })
        .catch(err => {
          console.warn("Unable to fetch GL dashboard foundation metrics:", err)
          if (isMounted) setGlError(err?.message || "Unable to load General Ledger metrics")
        })
        .finally(() => {
          if (isMounted) setLoadingGl(false)
        })
    }
    return () => { isMounted = false }
  }, [user?.role, glYear, glMonth, glReloadKey])

  const cashReceivedGL = glMetrics?.foundationMetrics?.cashReceivedThisMonth != null
    ? glMetrics.foundationMetrics.cashReceivedThisMonth
    : 0
  const revenueGL = glMetrics?.foundationMetrics?.revenueThisMonth != null
    ? glMetrics.foundationMetrics.revenueThisMonth
    : rev
  const paidAndNotDeliveredGL = glMetrics?.foundationMetrics?.paidForAndNotDelivered != null
    ? glMetrics.foundationMetrics.paidForAndNotDelivered
    : 0
  const depositOutstandingCount = glMetrics?.foundationMetrics?.depositAndOutstandingCount || 0
  const depositOutstandingPaid = glMetrics?.foundationMetrics?.depositAndOutstandingDepositPaid || 0
  const depositOutstandingBalance = glMetrics?.foundationMetrics?.depositAndOutstandingBalance || 0
  const cogsGL = glMetrics?.operationalMetrics?.cogsThisMonth != null
    ? glMetrics.operationalMetrics.cogsThisMonth
    : cost
  const opexGL = glMetrics?.operationalMetrics?.operatingExpensesThisMonth != null
    ? glMetrics.operationalMetrics.operatingExpensesThisMonth
    : expTotal
  const netProfitGL = glMetrics?.operationalMetrics?.netProfitThisMonth != null
    ? glMetrics.operationalMetrics.netProfitThisMonth
    : profit
  const cashSpentGL = glMetrics?.operationalMetrics?.cashSpentThisMonth || 0
  const netCashAndBankGL = glMetrics?.operationalMetrics?.netCashAndBankThisMonth != null
    ? glMetrics.operationalMetrics.netCashAndBankThisMonth
    : (cashReceivedGL - cashSpentGL)
  const closingCashAndBankGL = glMetrics?.operationalMetrics?.totalCashAndBank || 0
  const glMargin = revenueGL > 0 ? Math.round((netProfitGL / revenueGL) * 100) : margin

  // Greeting logic
  const hour = today.getHours()
  const greetWord = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening"
  const firstName = user?.name ? user.name.split(" ")[0] : "Baker"
  const quotes = [
    "Every great cake begins with precise numbers.",
    "Bake with passion, account with precision.",
    "Small savings in ingredients build big profits.",
    "Your recipes are your trade secrets — cost them well.",
    "Consistency in measurements creates consistency in success."
  ]
  const quote = quotes[today.getDate() % quotes.length]

  // 5. Smart Notifications / Action Triggers
  const notifications = []
  
  const lowStockItems = inventory.filter(i => (Number(i.stock) || 0) <= (i.minStock !== undefined && i.minStock !== null && i.minStock !== "" && !isNaN(Number(i.minStock)) ? Number(i.minStock) : 5))
  if (lowStockItems.length > 0) {
    notifications.push({
      id: "low_stock",
      type: "warning",
      icon: <AlertTriangle size={20} color="#BA7517" />,
      title: "Low Stock Alert",
      message: `${lowStockItems.length} ingredient${lowStockItems.length !== 1 ? 's are' : ' is'} below minimum stock level.`,
      action: () => setView("shopping"),
      actionLabel: "View Shopping List"
    })
  }

  // - Token balance warning
  if (tenantInfo && tenantInfo.tokenBalance <= 2) {
    notifications.push({
      id: "low_tokens",
      type: "danger",
      icon: <Coins size={20} color="#A32D2D" />,
      title: "Low Token Balance",
      message: `You have ${tenantInfo.tokenBalance} token${tenantInfo.tokenBalance !== 1 ? 's' : ''} remaining. Top up soon to avoid interruption.`,
      action: () => setView("settings"),
      actionLabel: "Top Up Now"
    })
  }

  // - Order due today
  const ordersDueToday = productions.filter(p => p.deliveryDate === todayStr && !["delivered", "cancelled"].includes((p.status || "").toLowerCase()))
  if (ordersDueToday.length > 0) {
    notifications.push({
      id: "orders_due",
      type: "info",
      icon: <Truck size={20} color="#2D5AA3" />,
      title: "Orders Due Today",
      message: `You have ${ordersDueToday.length} order${ordersDueToday.length !== 1 ? 's' : ''} due for delivery today.`,
      action: () => setView("prodlist"),
      actionLabel: "View Orders"
    })
  }

  // - Onboarding / Setup Incomplete smart notification
  if (!isUserOnboarded && isSetupPending) {
    notifications.unshift({
      id: "setup_incomplete",
      type: "warning",
      icon: <Sparkles size={20} color="#BA7517" />,
      title: "Bakery Setup Incomplete",
      message: "You skipped the onboarding wizard. Complete your bakery profile, starting stock, and base recipes anytime.",
      action: () => setView("onboarding"),
      actionLabel: "Complete Setup"
    })
  }

  return (
    <div>
      {/* Onboarding Skipped Popup Modal */}
      {!isUserOnboarded && showSkippedModal && isSetupPending && (
        <div style={{
          position: "fixed",
          inset: 0,
          background: "rgba(30, 20, 10, 0.65)",
          backdropFilter: "blur(4px)",
          zIndex: 99999,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: 16
        }}>
          <div style={{
            background: "#FDFAF4",
            borderRadius: 16,
            maxWidth: 480,
            width: "100%",
            border: "1px solid var(--border)",
            boxShadow: "0 20px 40px rgba(0,0,0,0.25)",
            padding: "26px 24px",
            position: "relative"
          }}>
            <button 
              onClick={dismissSkippedModal}
              style={{
                position: "absolute",
                top: 14,
                right: 14,
                background: "none",
                border: "none",
                fontSize: 22,
                lineHeight: 1,
                color: "var(--muted)",
                cursor: "pointer",
                padding: "4px 8px"
              }}
            >×</button>

            <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 14 }}>
              <div style={{ width: 44, height: 44, borderRadius: "50%", background: "#FAF1DC", border: "1px solid var(--gold)", display: "flex", alignItems: "center", justifyContent: "center", color: "var(--gold)", flexShrink: 0 }}>
                <Sparkles size={22} />
              </div>
              <div>
                <div style={{ fontFamily: "'Playfair Display', serif", fontSize: 18, fontWeight: 700, color: "var(--text)" }}>
                  Complete Bakery Setup
                </div>
                <div style={{ fontSize: 12, color: "var(--gold)", fontWeight: 600 }}>
                  Setup Incomplete (Takes 2 mins)
                </div>
              </div>
            </div>

            <div style={{ fontSize: 13, color: "var(--muted)", lineHeight: 1.6, marginBottom: 16 }}>
              You skipped the onboarding wizard. Completing it takes only 2 minutes and helps BakeWealth automatically calculate cake recipe costs, track ingredient levels, and generate branded invoices.
            </div>

            <div style={{ background: "#FAF7F0", borderRadius: 10, border: "1px solid var(--border)", padding: "12px 14px", marginBottom: 20 }}>
              <div style={{ fontSize: 11, textTransform: "uppercase", letterSpacing: 0.8, color: "var(--muted)", fontWeight: 600, marginBottom: 8 }}>
                What you'll set up:
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: 8, fontSize: 12, color: "var(--text)" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  <Check size={14} color="#357A52" /> <span>Bakery Branding & Logo</span>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  <Check size={14} color="#357A52" /> <span>Starting Stock</span>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  <Check size={14} color="#357A52" /> <span>Base Cake Recipes</span>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  <Check size={14} color="#357A52" /> <span>Target Margins</span>
                </div>
              </div>
            </div>

            <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
              <Btn 
                full 
                onClick={() => {
                  dismissSkippedModal()
                  setView("onboarding")
                }}
                style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 6, fontWeight: 600 }}
              >
                <span>Launch Setup Wizard</span> →
              </Btn>
              <Btn variant="ghost" onClick={dismissSkippedModal}>
                Remind Me Later
              </Btn>
            </div>
          </div>
        </div>
      )}

      {/* Greeting Header */}
      <div style={{ marginBottom: 20 }}>
        <div style={{ fontFamily: "'Playfair Display', serif", fontSize: 24, fontWeight: 600, color: "var(--text)", display: "flex", alignItems: "center", gap: 8 }}>
          {greetWord}, {firstName}! <Cake size={22} color="var(--gold)" />
        </div>
        <div style={{ fontSize: 13, color: "var(--muted)", marginTop: 4, fontStyle: "italic" }}>"{quote}"</div>
      </div>

      {/* Complimentary Premium Plan Trial Active Banner */}
      {isPremiumTrialActive && !trialBannerDismissed && (
        <div style={{
          marginBottom: 16,
          background: "linear-gradient(135deg, #FFFDF8, #FAF2E3)",
          border: "2px solid var(--gold)",
          borderRadius: 12,
          padding: "16px 20px",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 14,
          flexWrap: "wrap",
          boxShadow: "0 4px 18px rgba(200,145,42,0.15)"
        }}>
          <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
            <div style={{
              width: 44,
              height: 44,
              borderRadius: "50%",
              background: "linear-gradient(135deg, #c8912a, #7B5A3A)",
              color: "#fff",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              flexShrink: 0,
              boxShadow: "0 2px 8px rgba(0,0,0,0.1)"
            }}>
              <Sparkles size={22} />
            </div>
            <div>
              <div style={{ fontSize: 14.5, fontWeight: 700, color: "#291608", display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <span>Complimentary Premium Plan Active!</span>
                <Badge color="gold">
                  {trialDaysRemaining !== null ? `${trialDaysRemaining} Day${trialDaysRemaining === 1 ? '' : 's'} Left` : `${trialInfo?.days || 2} Days Granted`}
                </Badge>
              </div>
              <div style={{ fontSize: 12.5, color: "#7B5A3A", marginTop: 3, lineHeight: 1.5 }}>
                You have full access to the <strong>AI Financial Assistant & Complete Margin Analysis</strong>, unlimited recipes, and team logins until <strong>{formattedTrialExpiry}</strong>.
              </div>
            </div>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <Btn
              small
              onClick={() => {
                window.dispatchEvent(new CustomEvent("ll:open-financial-assistant"))
              }}
              style={{
                background: "linear-gradient(135deg, #c8912a, #7B5A3A)",
                color: "#fff",
                fontWeight: 600,
                display: "inline-flex",
                alignItems: "center",
                gap: 5
              }}
            >
              <Sparkles size={13} />
              <span>Ask AI Financial Assistant</span>
            </Btn>
            <span
              onClick={dismissTrialBanner}
              style={{ fontSize: 11.5, color: "var(--muted)", cursor: "pointer", textDecoration: "underline", marginLeft: 4 }}
              title="Dismiss banner"
            >
              Dismiss
            </span>
          </div>
        </div>
      )}

      {/* Onboarding Incomplete Banner for Skipped Users */}
      {!isUserOnboarded && isSetupPending && (
        <div style={{
          marginBottom: 16,
          background: "linear-gradient(135deg, #FFF9EE, #FAF1DC)",
          border: "1px solid var(--gold)",
          borderRadius: 12,
          padding: "14px 18px",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 12,
          flexWrap: "wrap",
          boxShadow: "0 2px 8px rgba(200,145,42,0.08)"
        }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <div style={{ width: 38, height: 38, borderRadius: "50%", background: "var(--gold)", color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
              <Sparkles size={18} />
            </div>
            <div>
              <div style={{ fontSize: 13.5, fontWeight: 700, color: "#7B5A3A", display: "flex", alignItems: "center", gap: 6 }}>
                Bakery Setup Incomplete <Badge color="gold">2 mins</Badge>
              </div>
              <div style={{ fontSize: 12, color: "#8C6E52", marginTop: 2 }}>
                You skipped onboarding. Finish configuring your brand identity, opening stock, and base recipes.
              </div>
            </div>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <Btn small onClick={() => setView("onboarding")} style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
              <span>Resume Onboarding</span> →
            </Btn>
          </div>
        </div>
      )}

      {/* Month-end Lock Banner */}
      {showBanner && (
        <div style={{ marginBottom: 14, borderRadius: 10, overflow: "hidden", border: `1px solid ${isFirstOfMonth ? "#5DCAA5" : daysLeft === 0 ? "#F09595" : "#FAC775"}` }}>
          <div style={{ background: isFirstOfMonth ? "#E1F5EE" : daysLeft === 0 ? "#FCEBEB" : "#FFF9EE", padding: "12px 16px", display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, flexWrap: "wrap" }}>
            <div style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
              <div style={{ width: 14, height: 14, borderRadius: "50%", background: isFirstOfMonth ? "#0F6E56" : daysLeft === 0 ? "#A32D2D" : "#BA7517", flexShrink: 0, marginTop: 3 }} />
              <div>
                <div style={{ fontSize: 13, fontWeight: 600, color: isFirstOfMonth ? "#085041" : daysLeft === 0 ? "#501313" : "#633806" }}>
                  {isFirstOfMonth ? `New month started — ${monthLabel}` : daysLeft === 0 ? "Today is the last day of the month" : `Month closing in ${daysLeft} day${daysLeft !== 1 ? "s" : ""}`}
                </div>
                <div style={{ fontSize: 12, color: isFirstOfMonth ? "#0F6E56" : daysLeft === 0 ? "#791F1F" : "#854F0B", marginTop: 3, lineHeight: 1.6 }}>
                  {isFirstOfMonth ? "Starting inventory set automatically from last month. Your " + prevMonth + " overview is ready." : daysLeft === 0 ? "Lock your closing stock today — midnight auto-sets next month's starting inventory." : "Review your monthly overview and lock closing stock before the 1st."}
                </div>
              </div>
            </div>
            <div style={{ display: "flex", gap: 8, alignItems: "center", flexShrink: 0, flexWrap: "wrap" }}>
              {isFirstOfMonth ? (
                <Btn small onClick={() => setView("monthly")}>Download {prevMonth} overview</Btn>
              ) : (
                <>
                  <Btn small onClick={() => setView("monthly")}>View monthly overview</Btn>
                  <Btn small variant="ghost" onClick={() => setView("settings")}>Lock closing stock</Btn>
                </>
              )}
              <span onClick={dismissBanner} style={{ fontSize: 11, color: "var(--muted)", cursor: "pointer", textDecoration: "underline" }}>Dismiss</span>
            </div>
          </div>
        </div>
      )}

      {/* Week At A Glance */}
      <div style={{ display: "grid", gridTemplateColumns: "1fr", gap: 14, marginBottom: 14 }}>
        <Card style={{ padding: "16px 20px", borderLeft: "4px solid var(--gold)" }}>
          <div style={{ fontSize: 11, color: "var(--muted)", textTransform: "uppercase", letterSpacing: 1, fontWeight: 600, marginBottom: 10, display: "flex", alignItems: "center", gap: 6 }}>
            <Calendar size={14} /> This Week At A Glance
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))", gap: 16 }}>
            <div>
              <div style={{ fontSize: 24, fontWeight: 700, color: "var(--text)" }}>{numThisWeek}</div>
              <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 2 }}>Orders due this week</div>
            </div>
            <div>
              <div style={{ fontSize: 15, fontWeight: 700, color: "var(--text)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", paddingTop: 4 }}>{nextDeliveryDate}</div>
              <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 4 }}>Next delivery date</div>
            </div>
            <div>
              <div style={{ display: "flex", gap: 10, alignItems: "center", paddingTop: 2 }}>
                <Badge color="gold">{pendingThisWeek} pending</Badge>
                <Badge color="green">{readyThisWeek} ready</Badge>
              </div>
              <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 6 }}>Current weekly status</div>
            </div>
          </div>
        </Card>
      </div>

      {/* Dynamic Notifications Feed */}
      {notifications.length > 0 && (
        <div style={{ marginBottom: 14, display: "flex", flexDirection: "column", gap: 10 }}>
          {notifications.map(n => (
            <div key={n.id} onClick={n.action} style={{ 
                cursor: "pointer", 
                background: n.type === "danger" ? "#FFF1F1" : n.type === "warning" ? "#FFF9EE" : "#F4F8FF", 
                border: `1px solid ${n.type === "danger" ? "#FFCDCD" : n.type === "warning" ? "var(--gold)" : "#CDE2FF"}`, 
                borderRadius: 12, 
                padding: "14px 18px", 
                display: "flex", 
                justifyContent: "space-between", 
                alignItems: "center", 
                transition: "background 0.2s" 
              }} 
              onMouseEnter={e => e.currentTarget.style.background = n.type === "danger" ? "#FCEBEB" : n.type === "warning" ? "#FDF2DC" : "#EBF2FF"} 
              onMouseLeave={e => e.currentTarget.style.background = n.type === "danger" ? "#FFF1F1" : n.type === "warning" ? "#FFF9EE" : "#F4F8FF"}>
              
              <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
                <span style={{ display: "flex", alignItems: "center" }}>{n.icon}</span>
                <div>
                  <div style={{ fontSize: 13.5, fontWeight: 600, color: n.type === "danger" ? "#A32D2D" : n.type === "warning" ? "#7B5A3A" : "#2D5AA3" }}>{n.title}</div>
                  <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 2 }}>{n.message}</div>
                </div>
              </div>
              <span style={{ color: n.type === "danger" ? "#A32D2D" : n.type === "warning" ? "var(--gold)" : "#2D5AA3", fontWeight: 600, fontSize: 13, whiteSpace: "nowrap" }}>{n.actionLabel} →</span>
            </div>
          ))}
        </div>
      )}

      {/* BakeWealth General Ledger Foundation Metrics (Owner Only - Rule 3 & Rulings 1, 2) */}
      {user?.role === "owner" && (
        <div style={{ marginBottom: 16 }}>
          {/* Top Row: The Core Foundation Metrics */}
          <div style={{ marginBottom: 10, display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <span style={{ fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.8, color: "var(--gold)" }}>
                BakeWealth Foundation Metrics — General Ledger
              </span>
              <div style={{ display: "inline-flex", alignItems: "center", gap: 4, background: "var(--panel)", border: "1px solid var(--border)", borderRadius: 6, padding: "2px 6px" }}>
                <select
                  aria-label="Accounting Month"
                  value={glMonth}
                  onChange={e => setGlMonth(Number(e.target.value))}
                  style={{ border: "none", background: "transparent", color: "var(--text)", fontSize: 11.5, fontWeight: 600, outline: "none", cursor: "pointer" }}
                >
                  {["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"].map((m, idx) => (
                    <option key={m} value={idx + 1}>{m}</option>
                  ))}
                </select>
                <select
                  aria-label="Accounting Year"
                  value={glYear}
                  onChange={e => setGlYear(Number(e.target.value))}
                  style={{ border: "none", background: "transparent", color: "var(--text)", fontSize: 11.5, fontWeight: 600, outline: "none", cursor: "pointer" }}
                >
                  {[today.getFullYear() - 2, today.getFullYear() - 1, today.getFullYear(), today.getFullYear() + 1].map(y => (
                    <option key={y} value={y}>{y}</option>
                  ))}
                </select>
              </div>
              {loadingGl && (
                <span style={{ fontSize: 11, color: "var(--muted)", fontWeight: 600 }}>Loading…</span>
              )}
              {!loadingGl && glError && (
                <button
                  type="button"
                  onClick={() => setGlReloadKey(k => k + 1)}
                  style={{ fontSize: 11, color: "#B03A2E", background: "#FDEBE9", border: "1px solid #E5B8B4", borderRadius: 6, padding: "2px 8px", cursor: "pointer", fontWeight: 600 }}
                >
                  Failed to load · Retry
                </button>
              )}
              {!loadingGl && !glError && glMetrics?.latestEntryPeriod && (glMetrics.latestEntryPeriod.year !== glYear || glMetrics.latestEntryPeriod.month !== glMonth) && (
                <button
                  type="button"
                  onClick={() => {
                    setGlYear(glMetrics.latestEntryPeriod.year)
                    setGlMonth(glMetrics.latestEntryPeriod.month)
                  }}
                  style={{ fontSize: 11, color: "var(--gold)", background: "rgba(200,145,42,0.1)", border: "1px solid rgba(200,145,42,0.3)", borderRadius: 6, padding: "2px 8px", cursor: "pointer", fontWeight: 600 }}
                >
                  Jump to {new Date(glMetrics.latestEntryPeriod.year, glMetrics.latestEntryPeriod.month - 1, 1).toLocaleString("default", { month: "short", year: "numeric" })} →
                </button>
              )}
            </div>
            <div style={{ display: "flex", gap: 6, fontSize: 11.5, flexWrap: "wrap" }}>
              {[
                { label: "P&L Statement →", view: "pandl" },
                { label: "Balance Sheet →", view: "balance" },
                { label: "General Ledger →", view: "ledger" },
              ].map(link => (
                <span
                  key={link.view}
                  onClick={() => setView(link.view)}
                  style={{
                    color: "var(--gold)",
                    cursor: "pointer",
                    fontWeight: 600,
                    background: "rgba(200,145,42,0.08)",
                    border: "1px solid rgba(200,145,42,0.28)",
                    borderRadius: 6,
                    padding: "4px 9px",
                    whiteSpace: "nowrap"
                  }}
                >
                  {link.label}
                </span>
              ))}
            </div>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 12, marginBottom: 10 }}>
            {/* Metric 1: Cash Received This Month */}
            <Card
              onClick={() => openBreakdown("cash_received")}
              style={{ cursor: "pointer", borderTop: "3px solid #2D7A50", borderRadius: "0 0 12px 12px", padding: "14px 16px", background: "linear-gradient(180deg, #F9FDF9 0%, var(--panel) 100%)", transition: "transform 0.15s ease" }}
              onMouseEnter={e => e.currentTarget.style.transform = "translateY(-2px)"}
              onMouseLeave={e => e.currentTarget.style.transform = "none"}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 5 }}>
                <span style={{ fontSize: 9.5, color: "#2D7A50", textTransform: "uppercase", letterSpacing: 0.8, fontWeight: 700 }}>
                  Cash Received ({glMonthLabel})
                </span>
                <span style={{ fontSize: 9.5, background: "#E8F5EE", color: "#1D6B40", padding: "1px 6px", borderRadius: 4, fontWeight: 600 }}>
                  Cash In
                </span>
              </div>
              <div style={{ fontFamily: "'Playfair Display', serif", fontSize: 22, fontWeight: 700, color: "#1D6B40" }}>
                {fmt(cashReceivedGL)}
              </div>
              <div style={{ fontSize: 11, color: "var(--muted)", marginTop: 4, display: "flex", justifyContent: "space-between", gap: 6 }}>
                <span>Money in (Bank & Cash)</span>
                <span style={{ color: "#2D7A50", fontWeight: 600 }}>Details →</span>
              </div>
            </Card>

            {/* Metric 2: Revenue This Month (Delivered Only) */}
            <Card
              onClick={() => openBreakdown("revenue")}
              style={{ cursor: "pointer", borderTop: "3px solid var(--gold)", borderRadius: "0 0 12px 12px", padding: "14px 16px", background: "linear-gradient(180deg, #FFFDF8 0%, var(--panel) 100%)", transition: "transform 0.15s ease" }}
              onMouseEnter={e => e.currentTarget.style.transform = "translateY(-2px)"}
              onMouseLeave={e => e.currentTarget.style.transform = "none"}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 5 }}>
                <span style={{ fontSize: 9.5, color: "var(--gold)", textTransform: "uppercase", letterSpacing: 0.8, fontWeight: 700 }}>
                  Revenue ({glMonthLabel})
                </span>
                <span style={{ fontSize: 9.5, background: "#FFF4DD", color: "#8C6E52", padding: "1px 6px", borderRadius: 4, fontWeight: 600 }}>
                  Delivered
                </span>
              </div>
              <div style={{ fontFamily: "'Playfair Display', serif", fontSize: 22, fontWeight: 700, color: "var(--text)" }}>
                {fmt(revenueGL)}
              </div>
              <div style={{ fontSize: 11, color: "var(--muted)", marginTop: 4, display: "flex", justifyContent: "space-between", gap: 6 }}>
                <span>Delivered orders only</span>
                <span style={{ color: "var(--gold)", fontWeight: 600 }}>Details →</span>
              </div>
            </Card>

            {/* Metric 3: Paid for and Not Delivered */}
            <Card
              onClick={() => openBreakdown("paid_not_delivered")}
              style={{ cursor: "pointer", borderTop: "3px solid #378ADD", borderRadius: "0 0 12px 12px", padding: "14px 16px", background: "linear-gradient(180deg, #F4F8FD 0%, var(--panel) 100%)", transition: "transform 0.15s ease" }}
              onMouseEnter={e => e.currentTarget.style.transform = "translateY(-2px)"}
              onMouseLeave={e => e.currentTarget.style.transform = "none"}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 5 }}>
                <span style={{ fontSize: 9.5, color: "#378ADD", textTransform: "uppercase", letterSpacing: 0.8, fontWeight: 700 }}>
                  Paid & Not Delivered
                </span>
                <span style={{ fontSize: 9.5, background: "#E8EFFC", color: "#2A5F9A", padding: "1px 6px", borderRadius: 4, fontWeight: 600 }}>
                  Deposits Held
                </span>
              </div>
              <div style={{ fontFamily: "'Playfair Display', serif", fontSize: 22, fontWeight: 700, color: "#2A5F9A" }}>
                {fmt(paidAndNotDeliveredGL)}
              </div>
              <div style={{ fontSize: 11, color: "var(--muted)", marginTop: 4, display: "flex", justifyContent: "space-between", gap: 6 }}>
                <span>Held as liability until delivery</span>
                <span style={{ color: "#378ADD", fontWeight: 600 }}>Details →</span>
              </div>
            </Card>

            {/* Metric 4: Deposit & Outstanding (Clients who made deposit but not fully paid) */}
            <Card
              onClick={() => openBreakdown("deposit_outstanding")}
              style={{ cursor: "pointer", borderTop: "3px solid #B03A2E", borderRadius: "0 0 12px 12px", padding: "14px 16px", background: "linear-gradient(180deg, #FDF6F5 0%, var(--panel) 100%)", transition: "transform 0.15s ease" }}
              onMouseEnter={e => e.currentTarget.style.transform = "translateY(-2px)"}
              onMouseLeave={e => e.currentTarget.style.transform = "none"}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 5 }}>
                <span style={{ fontSize: 9.5, color: "#B03A2E", textTransform: "uppercase", letterSpacing: 0.8, fontWeight: 700 }}>
                  Deposit & Outstanding
                </span>
                <span style={{ fontSize: 9.5, background: "#FDEBE9", color: "#912622", padding: "1px 6px", borderRadius: 4, fontWeight: 600 }}>
                  {depositOutstandingCount} {depositOutstandingCount === 1 ? "Order" : "Orders"}
                </span>
              </div>
              <div style={{ fontFamily: "'Playfair Display', serif", fontSize: 22, fontWeight: 700, color: "#B03A2E" }}>
                {fmt(depositOutstandingBalance)}
              </div>
              <div style={{ fontSize: 11, color: "var(--muted)", marginTop: 4, display: "flex", justifyContent: "space-between", gap: 6 }}>
                <span>Paid: {fmt(depositOutstandingPaid)}</span>
                <span style={{ color: "#B03A2E", fontWeight: 600 }}>Details →</span>
              </div>
            </Card>
          </div>

          {/* Secondary Row: Profitability & Monthly Cash/Bank */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(155px, 1fr))", gap: 10 }}>
            {[
              { key: "cogs", label: "Cost of Goods Sold", val: fmt(cogsGL), sub: "Ingredients & packaging", c: "#8C6E52" },
              { key: "operating_expenses", label: "Operating Expenses", val: fmt(opexGL), sub: "Salaries, rent, utilities", c: "#888780" },
              { key: "net_profit", label: "Net Profit (Accrual)", val: fmt(netProfitGL), sub: `${glMargin}% net margin`, c: netProfitGL >= 0 ? "#357A52" : "#B03A2E" },
              { key: "cash_and_bank", label: `Cash & Bank (${glMonthLabel})`, val: `${netCashAndBankGL < 0 ? "−" : ""}${fmt(Math.abs(netCashAndBankGL))}`, sub: `In: ${fmt(cashReceivedGL)} · Bal: ${fmt(closingCashAndBankGL)}`, c: netCashAndBankGL >= 0 ? "#2D7A50" : "#B03A2E" },
            ].map(s => (
              <Card
                key={s.key}
                onClick={() => openBreakdown(s.key)}
                style={{ cursor: "pointer", borderTop: `2px solid ${s.c}`, borderRadius: "0 0 8px 8px", padding: "11px 14px", transition: "transform 0.15s ease" }}
                onMouseEnter={e => e.currentTarget.style.transform = "translateY(-2px)"}
                onMouseLeave={e => e.currentTarget.style.transform = "none"}
              >
                <div style={{ fontSize: 9, color: "var(--muted)", textTransform: "uppercase", letterSpacing: 0.7, fontWeight: 600, marginBottom: 4 }}>{s.label}</div>
                <div style={{ fontFamily: "'Playfair Display', serif", fontSize: 17, fontWeight: 700, color: (s.key === "net_profit" || s.key === "cash_and_bank") ? s.c : "var(--text)" }}>{s.val}</div>
                <div style={{ fontSize: 10.5, color: "var(--muted)", marginTop: 2, display: "flex", justifyContent: "space-between", gap: 4 }}>
                  <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{s.sub}</span>
                  <span style={{ color: "var(--gold)", fontWeight: 600, flexShrink: 0 }}>→</span>
                </div>
              </Card>
            ))}
          </div>
        </div>
      )}

      {/* AI Financial Intelligence Advisor Banner (Owner Only) */}
      {user?.role === "owner" && (
        <Card
          id="dashboard-ai-financial-advisor-card"
          style={{
            marginBottom: 14,
            background: "linear-gradient(135deg, #1E1712 0%, #2A1D14 50%, #1C130D 100%)",
            borderRadius: 14,
            padding: "16px 20px",
            color: "#FFF",
            border: "1px solid rgba(200, 145, 42, 0.35)",
            boxShadow: "0 4px 18px rgba(0, 0, 0, 0.08)",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: 14
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 14, minWidth: "min(240px, 100%)", flex: 1 }}>
            <div
              style={{
                width: 42,
                height: 42,
                borderRadius: "50%",
                background: "linear-gradient(135deg, #C8912A, #8C6E52)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                color: "#FFF",
                boxShadow: "0 2px 10px rgba(200, 145, 42, 0.4)",
                flexShrink: 0
              }}
            >
              <Sparkles size={20} />
            </div>
            <div>
              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <span style={{ fontFamily: "'Playfair Display', serif", fontSize: 16, fontWeight: 700, color: "#FFF" }}>
                  AI Financial Intelligence & Profit Advisor
                </span>
                <span
                  style={{
                    background: "rgba(200, 145, 42, 0.25)",
                    border: "1px solid rgba(200, 145, 42, 0.5)",
                    color: "var(--gold)",
                    fontSize: 10,
                    fontWeight: 700,
                    padding: "2px 8px",
                    borderRadius: 12,
                    letterSpacing: 0.8
                  }}
                >
                  PREMIUM
                </span>
              </div>
              <div style={{ fontSize: 12.5, color: "#E0D3BB", marginTop: 3, lineHeight: 1.5 }}>
                Get an instant estimate of how much you’ve earned and a full margin analysis without hopping between dashboards.
              </div>
            </div>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 10, flexShrink: 0 }}>
            <button
              onClick={() => setView("assistant")}
              style={{
                background: "linear-gradient(135deg, #C8912A, #A6751E)",
                border: "none",
                borderRadius: 8,
                padding: "9px 18px",
                color: "#FFF",
                fontSize: 13,
                fontWeight: 600,
                cursor: "pointer",
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                boxShadow: "0 3px 12px rgba(200, 145, 42, 0.35)",
                transition: "all 0.15s"
              }}
              onMouseEnter={(e) => (e.currentTarget.style.transform = "translateY(-1px)")}
              onMouseLeave={(e) => (e.currentTarget.style.transform = "translateY(0)")}
            >
              <span>Ask AI Advisor</span>
              <span>→</span>
            </button>
          </div>
        </Card>
      )}

      {/* Next 3 Orders Due & Quick Actions Grid */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: 14 }}>
        
        {/* Next 3 Orders Card */}
        <Card>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 6, fontFamily: "'Playfair Display', serif", fontSize: 15, fontWeight: 600 }}>
              <ClipboardList size={16} /> Next 3 Orders Due
            </div>
            <span style={{ fontSize: 11, color: "var(--muted)", cursor: "pointer", textDecoration: "underline" }} onClick={() => setView("records")}>View all</span>
          </div>

          {next3Orders.length === 0 ? (
            <div style={{ fontSize: 13, color: "var(--muted)", padding: "20px 0", textAlign: "center" }}>No upcoming orders.</div>
          ) : (
            <div>
              {next3Orders.map((o, idx) => (
                <div key={o.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "10px 0", borderBottom: idx < next3Orders.length - 1 ? "1px solid var(--border)" : "none" }}>
                  <div>
                    <div style={{ fontSize: 13.5, fontWeight: 600, color: "var(--text)" }}>{o.client || "Client Name"}</div>
                    <div style={{ fontSize: 11.5, color: "var(--muted)", marginTop: 2 }}>
                      {o.tierSummary || o.size || "Cake"} • Due {o.deliveryDate}
                    </div>
                  </div>
                  <Badge color={{ pending: "gold", "in progress": "blue", ready: "green", delivered: "purple" }[(o.status || "pending").toLowerCase()] || "gray"}>
                    {o.status || "pending"}
                  </Badge>
                </div>
              ))}
            </div>
          )}
        </Card>

        {/* Quick Actions Grid */}
        <Card>
          <div style={{ display: "flex", alignItems: "center", gap: 6, fontFamily: "'Playfair Display', serif", fontSize: 15, fontWeight: 600, marginBottom: 14 }}>
            <Zap size={16} color="var(--gold)" /> Quick Actions
          </div>
          
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {/* Primary Action - Order Calculator */}
            <div onClick={() => setView("calculator")} style={{ cursor: "pointer", background: "linear-gradient(135deg, #FAF1DC, #F5E3BD)", border: "1px solid var(--gold)", borderRadius: 10, padding: "14px 16px", display: "flex", alignItems: "center", gap: 14, transition: "transform 0.15s ease", boxShadow: "0 2px 8px rgba(200,145,42,0.06)" }} onMouseEnter={e => e.currentTarget.style.transform = "translateY(-1px)"} onMouseLeave={e => e.currentTarget.style.transform = "none"}>
              <div style={{ width: 42, height: 42, borderRadius: "50%", background: "var(--gold)", display: "flex", alignItems: "center", justifyItems: "center", justifyContent: "center", color: "#fff", flexShrink: 0 }}>
                <Calculator size={20} />
              </div>
              <div>
                <div style={{ fontSize: 14, fontWeight: 700, color: "#7B5A3A" }}>Order Calculator</div>
                <div style={{ fontSize: 11.5, color: "#8C6E52", marginTop: 2 }}>Build custom multi-tier pricing quotes instantly</div>
              </div>
            </div>

            {/* Setup Wizard Action Button - only shown if user has not completed onboarding */}
            {!isUserOnboarded && (
              <div
                onClick={() => setView("onboarding")}
                style={{
                  cursor: "pointer",
                  background: isSetupPending ? "#FFF9EE" : "#F8F3EA",
                  border: isSetupPending ? "1px solid var(--gold)" : "1px solid var(--border)",
                  borderRadius: 10,
                  padding: "12px 14px",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  transition: "transform 0.15s ease"
                }}
                onMouseEnter={e => e.currentTarget.style.transform = "translateY(-1px)"}
                onMouseLeave={e => e.currentTarget.style.transform = "none"}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <Sparkles size={16} color="var(--gold)" style={{ flexShrink: 0 }} />
                  <span style={{ fontSize: 12.5, fontWeight: 500, color: "var(--text)" }}>Setup Wizard (Onboarding)</span>
                </div>
                {isSetupPending ? <Badge color="gold">Incomplete</Badge> : <span style={{ fontSize: 11, color: "var(--muted)" }}>Launch →</span>}
              </div>
            )}

            {/* Grid of secondary actions */}
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: 10 }}>
              {[
                { label: "Production List", view: "prodlist", icon: Calendar, bg: "#F8F3EA", border: "1px solid var(--border)" },
                { label: "Shopping List", view: "shopping", icon: ShoppingCart, bg: "#F8F3EA", border: "1px solid var(--border)" },
                { label: "View Quotes", view: "quotes", icon: ClipboardList, bg: "#F8F3EA", border: "1px solid var(--border)" },
                { label: "Log Expense", view: "expenses", icon: Banknote, bg: "#F8F3EA", border: "1px solid var(--border)", roles: ["owner"] },
              ].filter(a => !a.roles || a.roles.includes(user?.role)).map(a => (
                <div key={a.view} onClick={() => setView(a.view)} style={{ cursor: "pointer", background: a.bg, border: a.border, borderRadius: 10, padding: "12px 14px", display: "flex", alignItems: "center", gap: 10, transition: "transform 0.15s ease" }} onMouseEnter={e => e.currentTarget.style.transform = "translateY(-1px)"} onMouseLeave={e => e.currentTarget.style.transform = "none"}>
                  <a.icon size={16} color="var(--gold)" style={{ flexShrink: 0 }} />
                  <span style={{ fontSize: 12.5, fontWeight: 500, color: "var(--text)" }}>{a.label}</span>
                </div>
              ))}
            </div>
          </div>
        </Card>

      </div>
    </div>
  )
}
