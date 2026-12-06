/**
 * CurrencyConverterModal.jsx
 * ----------------------------------------------------------------------------
 * International currency switching and live currency conversion for BakeWealth.
 * Allows bakers worldwide to set their business currency (Pounds, Naira,
 * Dollars, Euros, Cedis, etc.) and convert amounts between any two currencies.
 * ----------------------------------------------------------------------------
 */
import React, { useState, useEffect } from "react"
import { Modal, Btn, Card, iSt, Badge } from "./ui.jsx"
import { CURRENCIES, getAppCurrency, setAppCurrency, convertCurrency, getExchangeRate, formatCurrencyAmount, fmt } from "../../lib/helpers.js"
import { ArrowRightLeft, Check, Copy, Globe, Sparkles, RefreshCw, SlidersHorizontal } from "lucide-react"

export function CurrencyConverterCard({ company, setCompany, onCurrencyChanged }) {
  const currentAppCurr = getAppCurrency()
  const [selectedCurrency, setSelectedCurrency] = useState(company?.currency || currentAppCurr.code || "NGN")
  const [customCode, setCustomCode] = useState("")
  const [customSymbol, setCustomSymbol] = useState("")
  const [isCustom, setIsCustom] = useState(false)
  const [savedSuccess, setSavedSuccess] = useState(false)

  // Converter state
  const [amount, setAmount] = useState("100")
  const [fromCurr, setFromCurr] = useState(company?.currency || currentAppCurr.code || "GBP")
  const [toCurr, setToCurr] = useState(company?.currency === "NGN" ? "GBP" : "NGN")
  const [useCustomRate, setUseCustomRate] = useState(false)
  const [customRate, setCustomRate] = useState("")
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (company?.currency) {
      setSelectedCurrency(company.currency)
      const match = CURRENCIES.find(c => c.code === company.currency)
      if (!match) {
        setIsCustom(true)
        setCustomCode(company.currency)
        setCustomSymbol(company.currencySymbol || "")
      }
    }
  }, [company?.currency, company?.currencySymbol])

  // Conversion calculations
  const parsedAmount = parseFloat(amount) || 0
  const stdRate = getExchangeRate(fromCurr, toCurr)
  const effectiveRate = useCustomRate && parseFloat(customRate) > 0 ? parseFloat(customRate) : stdRate
  const convertedValue = parsedAmount * effectiveRate

  const fromObj = CURRENCIES.find(c => c.code === fromCurr) || { code: fromCurr, symbol: fromCurr, flag: "🌐" }
  const toObj = CURRENCIES.find(c => c.code === toCurr) || { code: toCurr, symbol: toCurr, flag: "🌐" }

  const handleSwap = () => {
    const temp = fromCurr
    setFromCurr(toCurr)
    setToCurr(temp)
    if (useCustomRate && parseFloat(customRate) > 0) {
      setCustomRate((1 / parseFloat(customRate)).toFixed(6))
    }
  }

  const handleSaveBusinessCurrency = () => {
    let newCode = selectedCurrency
    let newSymbol = "₦"

    if (isCustom) {
      newCode = (customCode || "CUSTOM").toUpperCase().trim()
      newSymbol = customSymbol.trim() || newCode
    } else {
      const match = CURRENCIES.find(c => c.code === selectedCurrency)
      if (match) {
        newCode = match.code
        newSymbol = match.symbol
      }
    }

    const updated = {
      ...company,
      currency: newCode,
      currencySymbol: newSymbol
    }

    setAppCurrency(newCode, newSymbol)
    if (setCompany) {
      setCompany(updated)
    }
    if (onCurrencyChanged) {
      onCurrencyChanged(newCode, newSymbol)
    }

    setSavedSuccess(true)
    setTimeout(() => setSavedSuccess(false), 3000)
  }

  const handleCopyResult = () => {
    const textToCopy = formatCurrencyAmount(convertedValue, toCurr)
    try {
      if (navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(textToCopy)
        setCopied(true)
        setTimeout(() => setCopied(false), 2000)
      }
    } catch {
      // ignore clipboard error
    }
  }

  const activeObj = CURRENCIES.find(c => c.code === (company?.currency || currentAppCurr.code)) || {
    code: company?.currency || "NGN",
    symbol: company?.currencySymbol || "₦",
    flag: "🌐",
    name: "Business Currency"
  }

  return (
    <Card style={{ marginTop: 14 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12, flexWrap: "wrap", gap: 8 }}>
        <div>
          <div style={{ fontFamily: "'Playfair Display',serif", fontSize: 16, fontWeight: 600, display: "flex", alignItems: "center", gap: 6 }}>
            <Globe size={17} color="var(--gold)" />
            <span>International Currency & Converter</span>
          </div>
          <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 2 }}>
            Set your bakery's operating currency and convert amounts into any international currency.
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 6, background: "#FFF9EE", border: "1px solid var(--gold)", padding: "4px 10px", borderRadius: 20 }}>
          <span style={{ fontSize: 14 }}>{activeObj.flag}</span>
          <span style={{ fontSize: 12, fontWeight: 700, color: "var(--gold)" }}>
            Current: {activeObj.code} ({activeObj.symbol})
          </span>
        </div>
      </div>

      {/* Grid: 2 columns on wide screens */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(260px, 100%), 1fr))", gap: 16 }}>
        
        {/* Column 1: Change Business Currency */}
        <div style={{ background: "#FDFAF4", border: "1px solid var(--border)", borderRadius: 10, padding: 14 }}>
          <div style={{ fontWeight: 600, fontSize: 13, marginBottom: 4, color: "var(--text)" }}>
            1. Select Bakery Operating Currency
          </div>
          <div style={{ fontSize: 11.5, color: "var(--muted)", marginBottom: 12, lineHeight: 1.4 }}>
            Changes display currency across all recipes, inventory, order calculations, invoices, and financial reports.
          </div>

          <div style={{ marginBottom: 10 }}>
            <label style={{ fontSize: 10.5, color: "var(--muted)", display: "block", marginBottom: 4, textTransform: "uppercase", letterSpacing: 0.8, fontWeight: 600 }}>
              Operating Currency
            </label>
            <select
              value={isCustom ? "CUSTOM" : selectedCurrency}
              onChange={e => {
                if (e.target.value === "CUSTOM") {
                  setIsCustom(true)
                } else {
                  setIsCustom(false)
                  setSelectedCurrency(e.target.value)
                }
              }}
              style={{ ...iSt, width: "100%", padding: "7px 10px", fontSize: 12.5 }}
            >
              {CURRENCIES.map(c => (
                <option key={c.code} value={c.code}>
                  {c.flag} {c.code} ({c.symbol}) — {c.name}
                </option>
              ))}
              <option value="CUSTOM">🌐 Other / Custom Currency...</option>
            </select>
          </div>

          {isCustom && (
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginBottom: 10, background: "#FAF4E8", padding: 10, borderRadius: 8 }}>
              <div>
                <label style={{ fontSize: 10, color: "var(--muted)", display: "block", marginBottom: 3, textTransform: "uppercase", fontWeight: 600 }}>
                  Currency Code
                </label>
                <input
                  type="text"
                  maxLength={5}
                  placeholder="e.g. CAD, SGD"
                  value={customCode}
                  onChange={e => setCustomCode(e.target.value.toUpperCase())}
                  style={{ ...iSt, width: "100%", padding: "6px 8px", fontSize: 12 }}
                />
              </div>
              <div>
                <label style={{ fontSize: 10, color: "var(--muted)", display: "block", marginBottom: 3, textTransform: "uppercase", fontWeight: 600 }}>
                  Symbol
                </label>
                <input
                  type="text"
                  maxLength={5}
                  placeholder="e.g. $, £, Fr"
                  value={customSymbol}
                  onChange={e => setCustomSymbol(e.target.value)}
                  style={{ ...iSt, width: "100%", padding: "6px 8px", fontSize: 12 }}
                />
              </div>
            </div>
          )}

          {/* Live Preview of formatted price */}
          <div style={{ background: "var(--panel)", border: "1px dashed var(--border)", borderRadius: 8, padding: "8px 10px", marginBottom: 12 }}>
            <div style={{ fontSize: 10.5, color: "var(--muted)", textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 2 }}>
              Format Preview
            </div>
            <div style={{ fontSize: 13, fontWeight: 600, color: "var(--gold)" }}>
              {isCustom
                ? `${customSymbol || customCode || "$"}${Number(15500).toLocaleString("en")}`
                : fmt(15500, selectedCurrency)}
              <span style={{ fontSize: 11, fontWeight: 400, color: "var(--muted)", marginLeft: 6 }}>
                (e.g. Order Total / Invoice)
              </span>
            </div>
          </div>

          <Btn
            onClick={handleSaveBusinessCurrency}
            variant="primary"
            style={{ width: "100%", display: "inline-flex", justifyContent: "center", alignItems: "center", gap: 6 }}
          >
            {savedSuccess ? <Check size={14} /> : <Sparkles size={14} />}
            <span>{savedSuccess ? "Currency Saved Successfully!" : "Set as Business Currency"}</span>
          </Btn>
        </div>

        {/* Column 2: Live Currency Converter Tool */}
        <div style={{ background: "#FDFAF4", border: "1px solid var(--border)", borderRadius: 10, padding: 14 }}>
          <div style={{ fontWeight: 600, fontSize: 13, marginBottom: 4, color: "var(--text)", display: "flex", alignItems: "center", gap: 5 }}>
            <ArrowRightLeft size={14} color="var(--gold)" />
            <span>2. Live Currency Converter</span>
          </div>
          <div style={{ fontSize: 11.5, color: "var(--muted)", marginBottom: 10, lineHeight: 1.4 }}>
            Quickly convert recipe costs or order quotes into other international currencies.
          </div>

          {/* Amount input & quick chips */}
          <div style={{ marginBottom: 10 }}>
            <label style={{ fontSize: 10.5, color: "var(--muted)", display: "block", marginBottom: 4, textTransform: "uppercase", letterSpacing: 0.8, fontWeight: 600 }}>
              Amount to Convert
            </label>
            <div style={{ position: "relative" }}>
              <input
                type="number"
                step="any"
                min="0"
                value={amount}
                onChange={e => setAmount(e.target.value)}
                placeholder="0.00"
                style={{ ...iSt, width: "100%", padding: "7px 10px", fontSize: 14, fontWeight: 600 }}
              />
            </div>
            <div style={{ display: "flex", gap: 4, marginTop: 5, flexWrap: "wrap" }}>
              {["50", "100", "500", "1000", "5000", "50000"].map(v => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setAmount(v)}
                  style={{
                    background: amount === v ? "#FFF9EE" : "var(--panel)",
                    border: `1px solid ${amount === v ? "var(--gold)" : "var(--border)"}`,
                    color: amount === v ? "var(--gold)" : "var(--text)",
                    fontSize: 10.5,
                    borderRadius: 4,
                    padding: "2px 6px",
                    cursor: "pointer",
                    fontWeight: amount === v ? 600 : 400
                  }}
                >
                  {v}
                </button>
              ))}
            </div>
          </div>

          {/* Currencies From / Swap / To */}
          <div style={{ display: "flex", gap: 6, alignItems: "flex-end", marginBottom: 10, flexWrap: "wrap" }}>
            <div style={{ flex: "1 1 110px", minWidth: 0 }}>
              <label style={{ fontSize: 10, color: "var(--muted)", display: "block", marginBottom: 3, textTransform: "uppercase", fontWeight: 600 }}>
                From
              </label>
              <select
                value={fromCurr}
                onChange={e => setFromCurr(e.target.value)}
                style={{ ...iSt, width: "100%", padding: "6px 8px", fontSize: 12 }}
              >
                {CURRENCIES.map(c => (
                  <option key={c.code} value={c.code}>
                    {c.flag} {c.code} ({c.symbol})
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={handleSwap}
              title="Swap currencies"
              style={{
                background: "var(--panel)",
                border: "1px solid var(--border)",
                borderRadius: 6,
                padding: "7px 8px",
                cursor: "pointer",
                color: "var(--gold)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                marginBottom: 1
              }}
            >
              <ArrowRightLeft size={14} />
            </button>

            <div style={{ flex: 1 }}>
              <label style={{ fontSize: 10, color: "var(--muted)", display: "block", marginBottom: 3, textTransform: "uppercase", fontWeight: 600 }}>
                To
              </label>
              <select
                value={toCurr}
                onChange={e => setToCurr(e.target.value)}
                style={{ ...iSt, width: "100%", padding: "6px 8px", fontSize: 12 }}
              >
                {CURRENCIES.map(c => (
                  <option key={c.code} value={c.code}>
                    {c.flag} {c.code} ({c.symbol})
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Result card */}
          <div style={{ background: "#FFF9EE", border: "1.5px solid var(--gold)", borderRadius: 8, padding: "10px 12px", marginBottom: 10 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
              <span style={{ fontSize: 11, color: "var(--muted)", textTransform: "uppercase", fontWeight: 600 }}>
                Converted Worth
              </span>
              <button
                type="button"
                onClick={handleCopyResult}
                style={{
                  background: "none",
                  border: "none",
                  color: "var(--gold)",
                  cursor: "pointer",
                  fontSize: 11,
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 3,
                  fontWeight: 600,
                  padding: 0
                }}
              >
                {copied ? <Check size={11} /> : <Copy size={11} />}
                <span>{copied ? "Copied" : "Copy"}</span>
              </button>
            </div>
            <div style={{ fontSize: 18, fontWeight: 700, color: "var(--gold)", margin: "4px 0" }}>
              {toObj.symbol} {convertedValue.toLocaleString("en", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              <span style={{ fontSize: 12, fontWeight: 500, color: "var(--muted)", marginLeft: 6 }}>{toCurr}</span>
            </div>
            <div style={{ fontSize: 10.5, color: "var(--muted)" }}>
              Rate: 1 {fromCurr} = {effectiveRate < 1 ? effectiveRate.toFixed(4) : effectiveRate.toLocaleString("en", { minimumFractionDigits: 2, maximumFractionDigits: 4 })} {toCurr}
            </div>
          </div>

          {/* Custom rate accordion toggle */}
          <div>
            <button
              type="button"
              onClick={() => setUseCustomRate(v => !v)}
              style={{
                background: "none",
                border: "none",
                color: "var(--muted)",
                fontSize: 11,
                cursor: "pointer",
                padding: 0,
                display: "inline-flex",
                alignItems: "center",
                gap: 4
              }}
            >
              <SlidersHorizontal size={11} />
              <span>{useCustomRate ? "Using custom rate (click to reset)" : "Use custom exchange rate"}</span>
            </button>
            {useCustomRate && (
              <div style={{ marginTop: 6, display: "flex", gap: 6, alignItems: "center" }}>
                <input
                  type="number"
                  step="any"
                  placeholder={`Rate: 1 ${fromCurr} = ? ${toCurr}`}
                  value={customRate}
                  onChange={e => setCustomRate(e.target.value)}
                  style={{ ...iSt, flex: 1, padding: "5px 8px", fontSize: 11.5 }}
                />
                <Btn
                  small
                  variant="ghost"
                  onClick={() => {
                    setUseCustomRate(false)
                    setCustomRate("")
                  }}
                  style={{ fontSize: 11 }}
                >
                  Reset
                </Btn>
              </div>
            )}
          </div>
        </div>

      </div>
    </Card>
  )
}

export function CurrencyConverterModal({ isOpen, onClose, company, setCompany, initialAmount = null }) {
  const [activeTab, setActiveTab] = useState("converter")
  const currentAppCurr = getAppCurrency()

  if (!isOpen) return null

  return (
    <Modal
      title="Currency & International Converter"
      onClose={onClose}
    >
      <div style={{ marginBottom: 12 }}>
        <div style={{ display: "flex", gap: 8, borderBottom: "1px solid var(--border)", paddingBottom: 8, flexWrap: "wrap" }}>
          <button
            type="button"
            onClick={() => setActiveTab("converter")}
            style={{
              padding: "6px 14px",
              borderRadius: 6,
              border: activeTab === "converter" ? "1.5px solid var(--gold)" : "1px solid var(--border)",
              background: activeTab === "converter" ? "#FFF9EE" : "var(--panel)",
              color: activeTab === "converter" ? "var(--gold)" : "var(--text)",
              fontWeight: activeTab === "converter" ? 600 : 400,
              cursor: "pointer",
              fontSize: 13,
              display: "inline-flex",
              alignItems: "center",
              gap: 6
            }}
          >
            <ArrowRightLeft size={13} />
            <span>Currency Converter</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("business")}
            style={{
              padding: "6px 14px",
              borderRadius: 6,
              border: activeTab === "business" ? "1.5px solid var(--gold)" : "1px solid var(--border)",
              background: activeTab === "business" ? "#FFF9EE" : "var(--panel)",
              color: activeTab === "business" ? "var(--gold)" : "var(--text)",
              fontWeight: activeTab === "business" ? 600 : 400,
              cursor: "pointer",
              fontSize: 13,
              display: "inline-flex",
              alignItems: "center",
              gap: 6
            }}
          >
            <Globe size={13} />
            <span>Change Business Currency</span>
          </button>
        </div>
      </div>

      <CurrencyConverterCard
        company={company}
        setCompany={setCompany}
        onCurrencyChanged={(code, symbol) => {
          // Close after brief confirmation if saved
        }}
      />

      <div style={{ marginTop: 14, display: "flex", justifyContent: "flex-end" }}>
        <Btn variant="ghost" onClick={onClose}>
          Done / Close
        </Btn>
      </div>
    </Modal>
  )
}
