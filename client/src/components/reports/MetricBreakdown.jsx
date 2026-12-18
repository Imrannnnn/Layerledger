/**
 * MetricBreakdown.jsx
 * ----------------------------------------------------------------------------
 * Full itemized breakdown page for all Dashboard Accounting Metrics:
 *   - Cash Received
 *   - Revenue
 *   - Paid & Not Delivered
 *   - Deposit & Outstanding
 *   - Cost of Goods Sold
 *   - Operating Expenses
 *   - Net Profit (Accrual)
 *   - Cash & Bank Balance (Monthly + Month-End Closing)
 * ----------------------------------------------------------------------------
 */
import React, { useState, useEffect } from "react"
import { ArrowLeft, Calendar, Coins, TrendingUp, Package, Receipt, Landmark, Wallet, Clock, Trash2 } from "lucide-react"
import { Card, Btn, Badge, SHead, Spinner } from "../common/ui.jsx"
import { fmt } from "../../lib/helpers.js"
import { fetchDashboardBreakdown, deleteJournalEntry } from "../../lib/accountingApi.js"

const METRIC_DEFS = [
  { key: "cash_received", label: "Cash Received", desc: "All cash & bank inflows received from customers in the selected month.", color: "#2D7A50", icon: Coins },
  { key: "revenue", label: "Revenue", desc: "Earned sales from delivered orders in the selected month.", color: "#C8912A", icon: TrendingUp },
  { key: "paid_not_delivered", label: "Paid & Not Delivered", desc: "Customer deposits held as liability for orders not yet delivered.", color: "#378ADD", icon: Clock },
  { key: "deposit_outstanding", label: "Deposit & Outstanding", desc: "Orders where the client has paid a deposit but still has a balance remaining.", color: "#B03A2E", icon: Receipt },
  { key: "cogs", label: "Cost of Goods Sold", desc: "Direct ingredient and packaging costs for orders delivered this month.", color: "#8C6E52", icon: Package },
  { key: "operating_expenses", label: "Operating Expenses", desc: "Shop & business running expenses recorded this month.", color: "#6E6D66", icon: Wallet },
  { key: "net_profit", label: "Net Profit (Accrual)", desc: "Delivered Revenue minus COGS minus Operating Expenses for the month.", color: "#357A52", icon: TrendingUp },
  { key: "cash_and_bank", label: "Cash & Bank Balance", desc: "Monthly Cash & Bank inflows, outflows, net monthly movement, and month-end balance.", color: "#2D7A50", icon: Landmark }
]

const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]

export function MetricBreakdown({ initialMetric = "cash_received", initialYear, initialMonth, setView }) {
  const now = new Date()
  const [metric, setMetric] = useState(initialMetric || "cash_received")
  const [year, setYear] = useState(initialYear || now.getFullYear())
  const [month, setMonth] = useState(initialMonth || (now.getMonth() + 1))
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [cashScope, setCashScope] = useState("cumulative") // "monthly" | "cumulative"
  const [reloadKey, setReloadKey] = useState(0)
  const [clearingId, setClearingId] = useState("")

  useEffect(() => {
    if (initialMetric) setMetric(initialMetric)
  }, [initialMetric])

  useEffect(() => {
    let active = true
    setLoading(true)
    setError("")
    fetchDashboardBreakdown({ metric, year, month })
      .then(res => {
        if (active) setData(res)
      })
      .catch(err => {
        if (active) setError(err?.message || "Failed to load breakdown")
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => { active = false }
  }, [metric, year, month, reloadKey])

  const handleClearEntry = async (row) => {
    if (!row?.entryId || clearingId) return
    const ok = window.confirm(
      `Permanently clear ${row.entryNumber || "this entry"} (${row.memo || ""})?\n\nThis removes the erroneous record (and any linked reversal pair) completely off the ledger while keeping your books balanced.`
    )
    if (!ok) return
    setClearingId(row.entryId)
    setError("")
    try {
      await deleteJournalEntry(row.entryId)
      setReloadKey(k => k + 1)
    } catch (err) {
      setError(err?.message || "Failed to clear journal entry")
    } finally {
      setClearingId("")
    }
  }

  const activeDef = METRIC_DEFS.find(m => m.key === metric) || METRIC_DEFS[0]
  const summary = data?.summary || {}
  const items = data?.items || []
  const cumulativeItems = data?.cumulativeItems || []
  const displayedItems = (metric === "cash_and_bank" && cashScope === "cumulative") ? cumulativeItems : items
  const sourceBreakdown = (metric === "cash_and_bank" && cashScope === "monthly")
    ? (summary?.monthlySourceBreakdown || [])
    : (summary?.sourceBreakdown || [])
  const monthTitle = `${MONTH_NAMES[(month - 1) % 12]} ${year}`
  const years = [now.getFullYear() - 2, now.getFullYear() - 1, now.getFullYear(), now.getFullYear() + 1]

  return (
    <main>
      <div className="bw-page-header" style={{ marginBottom: 14 }}>
        <div>
          <button
            type="button"
            onClick={() => setView("dashboard")}
            style={{
              background: "none",
              border: "none",
              color: "var(--gold)",
              fontSize: 13,
              fontWeight: 600,
              cursor: "pointer",
              padding: "0 0 6px 0",
              display: "inline-flex",
              alignItems: "center",
              gap: 6
            }}
          >
            <ArrowLeft size={15} /> Back to Dashboard
          </button>
          <SHead
            title={`${activeDef.label} — Full Breakdown`}
            sub={activeDef.desc}
          />
        </div>

        {/* Monthly Filter Controls */}
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <div style={{ display: "inline-flex", alignItems: "center", gap: 6, background: "var(--panel)", border: "1px solid var(--border)", borderRadius: 8, padding: "6px 10px" }}>
            <Calendar size={14} color="var(--gold)" />
            <select
              value={month}
              onChange={e => { setMonth(Number(e.target.value)); if (metric === "cash_and_bank") setCashScope("monthly") }}
              style={{ border: "none", background: "transparent", color: "var(--text)", fontSize: 13, fontWeight: 600, outline: "none", cursor: "pointer" }}
            >
              {MONTH_NAMES.map((mName, idx) => (
                <option key={mName} value={idx + 1}>{mName}</option>
              ))}
            </select>
            <select
              value={year}
              onChange={e => { setYear(Number(e.target.value)); if (metric === "cash_and_bank") setCashScope("monthly") }}
              style={{ border: "none", background: "transparent", color: "var(--text)", fontSize: 13, fontWeight: 600, outline: "none", cursor: "pointer" }}
            >
              {years.map(y => (
                <option key={y} value={y}>{y}</option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Metric Switcher Pills */}
      <div className="bw-tabs" style={{ display: "flex", gap: 6, marginBottom: 16, flexWrap: "wrap" }}>
        {METRIC_DEFS.map(def => {
          const isActive = def.key === metric
          return (
            <button
              key={def.key}
              type="button"
              onClick={() => setMetric(def.key)}
              style={{
                padding: "7px 12px",
                borderRadius: 8,
                border: isActive ? `1.5px solid ${def.color}` : "1px solid var(--border)",
                background: isActive ? "#FFF9EE" : "var(--panel)",
                color: isActive ? def.color : "var(--muted)",
                fontSize: 12,
                fontWeight: isActive ? 700 : 500,
                cursor: "pointer",
                whiteSpace: "nowrap"
              }}
            >
              {def.label}
            </button>
          )
        })}
      </div>

      {loading ? (
        <Card><Spinner /></Card>
      ) : error ? (
        <Card style={{ borderColor: "#E6B0AA", background: "#FDEBE9", color: "#912622" }}>
          <div style={{ fontWeight: 600, marginBottom: 4 }}>Unable to load breakdown</div>
          <div style={{ fontSize: 13 }}>{error}</div>
        </Card>
      ) : (
        <>
          {/* Summary KPI Strip */}
          <div className="bw-kpi-grid" style={{ marginBottom: 16 }}>
            <Card style={{ borderTop: `3px solid ${activeDef.color}`, padding: "14px 16px" }}>
              <div style={{ fontSize: 10, color: "var(--muted)", textTransform: "uppercase", letterSpacing: 0.8, fontWeight: 700, marginBottom: 4 }}>
                {metric === "cash_and_bank" ? `Net Cash Flow (${monthTitle})` : metric === "deposit_outstanding" ? "Total Balance Remaining" : `Total (${monthTitle})`}
              </div>
              <div style={{ fontFamily: "'Playfair Display', serif", fontSize: 22, fontWeight: 700, color: activeDef.color }}>
                {fmt(summary.totalAmount || 0)}
              </div>
            </Card>

            {metric === "cash_and_bank" && (
              <>
                <Card style={{ padding: "14px 16px" }}>
                  <div style={{ fontSize: 10, color: "#2D7A50", textTransform: "uppercase", letterSpacing: 0.8, fontWeight: 700, marginBottom: 4 }}>Money In ({monthTitle})</div>
                  <div style={{ fontFamily: "'Playfair Display', serif", fontSize: 20, fontWeight: 700, color: "#2D7A50" }}>{fmt(summary.cashInThisMonth || 0)}</div>
                </Card>
                <Card style={{ padding: "14px 16px" }}>
                  <div style={{ fontSize: 10, color: "#B03A2E", textTransform: "uppercase", letterSpacing: 0.8, fontWeight: 700, marginBottom: 4 }}>Money Out ({monthTitle})</div>
                  <div style={{ fontFamily: "'Playfair Display', serif", fontSize: 20, fontWeight: 700, color: "#B03A2E" }}>{fmt(summary.cashOutThisMonth || 0)}</div>
                </Card>
                <Card style={{ padding: "14px 16px", background: "#FFF9EE", borderColor: "var(--gold)" }}>
                  <div style={{ fontSize: 10, color: "var(--gold)", textTransform: "uppercase", letterSpacing: 0.8, fontWeight: 700, marginBottom: 4 }}>Closing Balance (as of Month-End)</div>
                  <div style={{ fontFamily: "'Playfair Display', serif", fontSize: 20, fontWeight: 700, color: "var(--text)" }}>{fmt(summary.closingBalance || 0)}</div>
                  <div style={{ fontSize: 11, color: "var(--muted)", marginTop: 2 }}>
                    Cash: {fmt(summary.cashOnHandClosing || 0)} · Bank: {fmt(summary.bankClosing || 0)}
                  </div>
                  <div style={{ fontSize: 11, color: "var(--muted)", marginTop: 2 }}>
                    Prior Months Carried Forward: {fmt(summary.openingBalanceBeforeMonth || 0)}
                  </div>
                </Card>
              </>
            )}

            {metric === "deposit_outstanding" && (
              <>
                <Card style={{ padding: "14px 16px" }}>
                  <div style={{ fontSize: 10, color: "var(--muted)", textTransform: "uppercase", letterSpacing: 0.8, fontWeight: 700, marginBottom: 4 }}>Total Order Value</div>
                  <div style={{ fontFamily: "'Playfair Display', serif", fontSize: 20, fontWeight: 700 }}>{fmt(summary.totalOrderValue || 0)}</div>
                </Card>
                <Card style={{ padding: "14px 16px" }}>
                  <div style={{ fontSize: 10, color: "#2D7A50", textTransform: "uppercase", letterSpacing: 0.8, fontWeight: 700, marginBottom: 4 }}>Deposits Already Paid</div>
                  <div style={{ fontFamily: "'Playfair Display', serif", fontSize: 20, fontWeight: 700, color: "#2D7A50" }}>{fmt(summary.totalDepositPaid || 0)}</div>
                </Card>
              </>
            )}

            {metric === "net_profit" && (
              <>
                <Card style={{ padding: "14px 16px" }}>
                  <div style={{ fontSize: 10, color: "var(--gold)", textTransform: "uppercase", letterSpacing: 0.8, fontWeight: 700, marginBottom: 4 }}>Delivered Revenue</div>
                  <div style={{ fontFamily: "'Playfair Display', serif", fontSize: 20, fontWeight: 700 }}>{fmt(summary.revenue || 0)}</div>
                </Card>
                <Card style={{ padding: "14px 16px" }}>
                  <div style={{ fontSize: 10, color: "#8C6E52", textTransform: "uppercase", letterSpacing: 0.8, fontWeight: 700, marginBottom: 4 }}>COGS</div>
                  <div style={{ fontFamily: "'Playfair Display', serif", fontSize: 20, fontWeight: 700, color: "#8C6E52" }}>{fmt(summary.cogs || 0)}</div>
                </Card>
                <Card style={{ padding: "14px 16px" }}>
                  <div style={{ fontSize: 10, color: "#6E6D66", textTransform: "uppercase", letterSpacing: 0.8, fontWeight: 700, marginBottom: 4 }}>Operating Expenses</div>
                  <div style={{ fontFamily: "'Playfair Display', serif", fontSize: 20, fontWeight: 700, color: "#6E6D66" }}>{fmt(summary.operatingExpenses || 0)}</div>
                </Card>
              </>
            )}

            <Card style={{ padding: "14px 16px" }}>
              <div style={{ fontSize: 10, color: "var(--muted)", textTransform: "uppercase", letterSpacing: 0.8, fontWeight: 700, marginBottom: 4 }}>
                {metric === "deposit_outstanding" ? "Orders With Partial Payment" : "Recorded Entries"}
              </div>
              <div style={{ fontFamily: "'Playfair Display', serif", fontSize: 22, fontWeight: 700 }}>
                {metric === "cash_and_bank" ? displayedItems.length : (summary.count || 0)}
              </div>
            </Card>
          </div>

          {/* Source Breakdown for Cash & Bank Closing Balance */}
          {metric === "cash_and_bank" && sourceBreakdown.length > 0 && (
            <Card style={{ marginBottom: 16 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, marginBottom: 10 }}>
                <div>
                  <div style={{ fontFamily: "'Playfair Display', serif", fontSize: 15, fontWeight: 600 }}>
                    {cashScope === "monthly"
                      ? `What Built ${monthTitle} Cash & Bank (${fmt(summary.netMonthlyFlow || 0)})`
                      : `What Built Your Closing Balance (${fmt(summary.closingBalance || 0)})`}
                  </div>
                  <div style={{ fontSize: 12, color: "var(--muted)" }}>
                    {cashScope === "monthly"
                      ? `Grouped by transaction source for ${monthTitle} only.`
                      : `Grouped by transaction source up to the end of ${monthTitle}. Large unexpected amounts here show exactly where a miscalculation or duplicate entry came from.`}
                  </div>
                </div>
              </div>
              <div className="bw-table-wrap">
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5 }}>
                  <thead>
                    <tr style={{ background: "#EDE5D6", textAlign: "left" }}>
                      {["Source Type", "Entries", "Total In (+)", "Total Out (−)", "Net Impact"].map(h => (
                        <th key={h} style={{ padding: "8px 10px", fontSize: 10, textTransform: "uppercase", letterSpacing: 0.7, color: "var(--muted)", fontWeight: 600, whiteSpace: "nowrap" }}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {sourceBreakdown.map((src, idx) => (
                      <tr key={src.sourceType} style={{ borderBottom: "1px solid var(--border)", background: idx % 2 === 0 ? "var(--panel)" : "#F8F3EA" }}>
                        <td style={{ padding: "8px 10px", fontWeight: 600, textTransform: "capitalize" }}>{String(src.sourceType || "other").replace(/_/g, " ")}</td>
                        <td style={{ padding: "8px 10px", color: "var(--muted)" }}>{src.count}</td>
                        <td style={{ padding: "8px 10px", color: "#2D7A50", fontWeight: 600, whiteSpace: "nowrap" }}>{fmt(src.totalIn)}</td>
                        <td style={{ padding: "8px 10px", color: "#B03A2E", fontWeight: 600, whiteSpace: "nowrap" }}>{fmt(src.totalOut)}</td>
                        <td style={{ padding: "8px 10px", fontWeight: 700, color: src.net >= 0 ? "#2D7A50" : "#B03A2E", whiteSpace: "nowrap" }}>
                          {src.net < 0 ? `−${fmt(Math.abs(src.net))}` : fmt(src.net)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}

          {/* Itemized Breakdown Table */}
          <Card style={{ padding: 0, overflow: "hidden" }}>
            <div style={{ padding: "14px 16px", borderBottom: "1px solid var(--border)", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                <div style={{ fontFamily: "'Playfair Display', serif", fontSize: 16, fontWeight: 600 }}>
                  {metric === "cash_and_bank" && cashScope === "cumulative"
                    ? `All Closing Balance Entries — Largest First (${displayedItems.length})`
                    : `Itemized Details (${displayedItems.length})`}
                </div>
                {metric === "cash_and_bank" && (
                  <div style={{ display: "inline-flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                    <div style={{ display: "inline-flex", background: "var(--border)", borderRadius: 7, padding: 2, gap: 2 }}>
                      <button
                        type="button"
                        onClick={() => setCashScope("cumulative")}
                        style={{
                          padding: "4px 10px",
                          borderRadius: 5,
                          border: "none",
                          background: cashScope === "cumulative" ? "var(--panel)" : "transparent",
                          color: cashScope === "cumulative" ? "var(--gold)" : "var(--muted)",
                          fontSize: 11.5,
                          fontWeight: 600,
                          cursor: "pointer"
                        }}
                      >
                        All Closing Balance ({cumulativeItems.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setCashScope("monthly")}
                        style={{
                          padding: "4px 10px",
                          borderRadius: 5,
                          border: "none",
                          background: cashScope === "monthly" ? "var(--panel)" : "transparent",
                          color: cashScope === "monthly" ? "var(--gold)" : "var(--muted)",
                          fontSize: 11.5,
                          fontWeight: 600,
                          cursor: "pointer"
                        }}
                      >
                        {monthTitle} Only ({items.length})
                      </button>
                    </div>
                    <div style={{ display: "inline-flex", alignItems: "center", gap: 4, background: "var(--panel)", border: "1px solid var(--border)", borderRadius: 6, padding: "3px 8px" }}>
                      <Calendar size={12} color="var(--gold)" />
                      <select
                        aria-label="Filter breakdown month"
                        value={month}
                        onChange={e => { setMonth(Number(e.target.value)); setCashScope("monthly") }}
                        style={{ border: "none", background: "transparent", color: "var(--text)", fontSize: 12, fontWeight: 600, outline: "none", cursor: "pointer" }}
                      >
                        {MONTH_NAMES.map((mName, idx) => (
                          <option key={mName} value={idx + 1}>{mName}</option>
                        ))}
                      </select>
                      <select
                        aria-label="Filter breakdown year"
                        value={year}
                        onChange={e => { setYear(Number(e.target.value)); setCashScope("monthly") }}
                        style={{ border: "none", background: "transparent", color: "var(--text)", fontSize: 12, fontWeight: 600, outline: "none", cursor: "pointer" }}
                      >
                        {years.map(y => (
                          <option key={y} value={y}>{y}</option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}
              </div>
              {metric === "deposit_outstanding" && (
                <Btn small variant="outline" onClick={() => setView("prodlist")}>
                  Open Production / Orders →
                </Btn>
              )}
              {metric !== "deposit_outstanding" && (
                <Btn small variant="outline" onClick={() => setView("ledger")}>
                  Open Full General Ledger (Reverse Mistake) →
                </Btn>
              )}
            </div>

            {displayedItems.length === 0 ? (
              <div style={{ padding: 36, textAlign: "center", color: "var(--muted)", fontSize: 13 }}>
                No entries recorded for <strong>{activeDef.label}</strong> in {monthTitle}.
              </div>
            ) : metric === "deposit_outstanding" ? (
              <div className="bw-table-wrap">
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                  <thead>
                    <tr style={{ background: "#EDE5D6", textAlign: "left" }}>
                      {["Client", "Phone", "Order Date", "Due Date", "Status", "Order Total", "Deposit Paid", "Balance Owing"].map(h => (
                        <th key={h} style={{ padding: "10px 12px", fontSize: 10.5, textTransform: "uppercase", letterSpacing: 0.7, color: "var(--muted)", fontWeight: 600, whiteSpace: "nowrap" }}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {displayedItems.map((row, idx) => (
                      <tr key={row.id || idx} style={{ borderBottom: "1px solid var(--border)", background: idx % 2 === 0 ? "var(--panel)" : "#F8F3EA" }}>
                        <td style={{ padding: "10px 12px", fontWeight: 600 }}>{row.clientName}</td>
                        <td style={{ padding: "10px 12px", color: "var(--muted)" }}>{row.clientPhone}</td>
                        <td style={{ padding: "10px 12px", whiteSpace: "nowrap" }}>{row.orderDate ? new Date(row.orderDate).toLocaleDateString() : "—"}</td>
                        <td style={{ padding: "10px 12px", whiteSpace: "nowrap" }}>{row.dueDate ? new Date(row.dueDate).toLocaleDateString() : "—"}</td>
                        <td style={{ padding: "10px 12px" }}><Badge color="gold">{row.status}</Badge></td>
                        <td style={{ padding: "10px 12px", fontWeight: 500, whiteSpace: "nowrap" }}>{fmt(row.totalPrice)}</td>
                        <td style={{ padding: "10px 12px", color: "#2D7A50", fontWeight: 600, whiteSpace: "nowrap" }}>{fmt(row.depositPaid)}</td>
                        <td style={{ padding: "10px 12px", color: "#B03A2E", fontWeight: 700, whiteSpace: "nowrap" }}>{fmt(row.balanceRemaining)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="bw-table-wrap">
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                  <thead>
                    <tr style={{ background: "#EDE5D6", textAlign: "left" }}>
                      {["Date", "Entry #", "Account", "Source", ...(metric === "net_profit" ? ["Group"] : []), "Description / Memo", ...(metric === "cash_and_bank" ? ["In (+)", "Out (−)"] : ["Amount"]), "Action"].map(h => (
                        <th key={h} style={{ padding: "10px 12px", fontSize: 10.5, textTransform: "uppercase", letterSpacing: 0.7, color: "var(--muted)", fontWeight: 600, whiteSpace: "nowrap" }}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {displayedItems.map((row, idx) => (
                      <tr key={row.id || idx} style={{ borderBottom: "1px solid var(--border)", background: idx % 2 === 0 ? "var(--panel)" : "#F8F3EA" }}>
                        <td style={{ padding: "10px 12px", whiteSpace: "nowrap" }}>{row.date ? new Date(row.date).toLocaleDateString() : "—"}</td>
                        <td style={{ padding: "10px 12px", fontFamily: "monospace", fontSize: 12, color: "var(--muted)", whiteSpace: "nowrap" }}>{row.entryNumber || "—"}</td>
                        <td style={{ padding: "10px 12px", whiteSpace: "nowrap" }}>
                          <span style={{ fontWeight: 600 }}>{row.accountCode}</span> {row.accountName}
                        </td>
                        <td style={{ padding: "10px 12px", whiteSpace: "nowrap" }}>
                          <Badge color={
                            String(row.sourceLabel || "").includes("Scanned Receipt") ? "gold" :
                            String(row.sourceLabel || "").includes("Manual") ? "gray" :
                            String(row.sourceLabel || "").includes("Reversal") ? "red" :
                            "green"
                          }>
                            {row.sourceLabel || String(row.sourceType || "System").replace(/_/g, " ")}
                          </Badge>
                        </td>
                        {metric === "net_profit" && (
                          <td style={{ padding: "10px 12px" }}>
                            <Badge color={row.categoryGroup === "Revenue" ? "green" : row.categoryGroup === "Cost of Goods Sold" ? "gold" : "gray"}>
                              {row.categoryGroup}
                            </Badge>
                          </td>
                        )}
                        <td style={{ padding: "10px 12px", minWidth: 180 }}>{row.memo || row.sourceType || "—"}</td>
                        {metric === "cash_and_bank" ? (
                          <>
                            <td style={{ padding: "10px 12px", color: "#2D7A50", fontWeight: 600, whiteSpace: "nowrap" }}>
                              {row.debit > 0 ? fmt(row.debit) : "—"}
                            </td>
                            <td style={{ padding: "10px 12px", color: "#B03A2E", fontWeight: 600, whiteSpace: "nowrap" }}>
                              {row.credit > 0 ? fmt(row.credit) : "—"}
                            </td>
                          </>
                        ) : (
                          <td style={{ padding: "10px 12px", fontWeight: 700, color: row.amount < 0 ? "#B03A2E" : activeDef.color, whiteSpace: "nowrap" }}>
                            {row.amount < 0 ? `−${fmt(Math.abs(row.amount))}` : fmt(row.amount)}
                          </td>
                        )}
                        <td style={{ padding: "10px 12px", whiteSpace: "nowrap" }}>
                          {row.entryId ? (
                            <button
                              type="button"
                              disabled={clearingId === row.entryId}
                              onClick={() => handleClearEntry(row)}
                              style={{
                                background: "none",
                                border: "1px solid #E5B8B4",
                                borderRadius: 6,
                                padding: "3px 8px",
                                color: "#B03A2E",
                                cursor: clearingId === row.entryId ? "wait" : "pointer",
                                fontSize: 11.5,
                                fontWeight: 600,
                                display: "inline-flex",
                                alignItems: "center",
                                gap: 4
                              }}
                              title="Permanently clear this erroneous record (and its linked reversal pair) off the ledger"
                            >
                              <Trash2 size={11} />
                              {clearingId === row.entryId ? "Clearing..." : "Clear"}
                            </button>
                          ) : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </>
      )}
    </main>
  )
}
