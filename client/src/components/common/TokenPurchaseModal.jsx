import React, { useState } from "react"
import { Modal, Btn } from "./ui.jsx"
import { Coins, AlertTriangle, ArrowRight, ShieldCheck, Zap, CreditCard } from "lucide-react"
import { DummyPaymentGatewayModal } from "./DummyPaymentGatewayModal.jsx"
import { purchaseCreditPack } from "../../lib/data.js"

const TOKEN_PACKS = [
  {
    id: "small",
    name: "Small Pack",
    tokens: 20,
    credits: 20,
    scans: 10,
    price: "₦3,000",
    description: "Roughly 10 receipt scans or 4 bank statement imports.",
    popular: false
  },
  {
    id: "medium",
    name: "Medium Pack",
    tokens: 50,
    credits: 50,
    scans: 25,
    price: "₦6,500",
    description: "Roughly 25 receipt scans or 10 bank statement imports.",
    popular: true
  },
  {
    id: "large",
    name: "Large Pack",
    tokens: 120,
    credits: 120,
    scans: 60,
    price: "₦14,000",
    description: "Roughly 60 receipt scans or 24 bank statement imports.",
    popular: false
  }
]

export function TokenPurchaseModal({
  isOpen,
  onClose,
  currentBalance = 0,
  isInsufficient = false,
  requiredTokens = 2,
  requiredCredits,
  company = {},
  onOpenSettings
}) {
  const [selectedPack, setSelectedPack] = useState("medium")
  const [gatewayOpen, setGatewayOpen] = useState(false)

  if (!isOpen) return null

  const effectiveRequired = requiredCredits !== undefined ? requiredCredits : requiredTokens
  const chosenPack = TOKEN_PACKS.find(p => p.id === selectedPack) || TOKEN_PACKS[1]

  const handleWhatsAppBuy = () => {
    const adminPhone = company.phone || "2348000000000"
    const cleanPhone = adminPhone.replace(/[^0-9]/g, "").replace(/^0/, "234")
    const text = encodeURIComponent(
      `Hello! I would like to purchase the ${chosenPack.name} (${chosenPack.tokens} AI Credits for ${chosenPack.price}) for my bakery account: "${company.name || "My Bakery"}". Current balance: ${Number(currentBalance).toFixed(1)} credits.`
    )
    window.open(`https://wa.me/${cleanPhone}?text=${text}`, "_blank")
  }

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title=""
      maxWidth={520}
    >
      <div style={{ padding: "4px 2px" }}>
        {/* Header */}
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 12 }}>
          <div
            style={{
              width: 42,
              height: 42,
              borderRadius: "50%",
              background: "rgba(200,145,42,0.12)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              color: "var(--gold)"
            }}
          >
            <Coins size={22} />
          </div>
          <div>
            <div style={{ fontFamily: "'Playfair Display', serif", fontSize: 18, fontWeight: 700, color: "var(--text)" }}>
              AI Feature Credits
            </div>
            <div style={{ fontSize: 12, color: "var(--muted)" }}>
              Smart receipt scanning, bank statements, and recipe AI
            </div>
          </div>
        </div>

        {/* Insufficient Credits Warning Banner */}
        {isInsufficient ? (
          <div
            style={{
              background: "#FFF4E5",
              border: "1px solid #FFE0B2",
              borderRadius: 8,
              padding: "10px 12px",
              marginBottom: 14,
              display: "flex",
              alignItems: "flex-start",
              gap: 10
            }}
          >
            <AlertTriangle size={18} color="#D97706" style={{ flexShrink: 0, marginTop: 2 }} />
            <div style={{ fontSize: 12, color: "#92400E", lineHeight: 1.4 }}>
              <strong>Insufficient Credit Balance:</strong> You need at least <strong>{effectiveRequired} credits</strong> to use this AI feature. Your current balance is <strong>{Number(currentBalance).toFixed(1)} credits</strong>. Please top up to continue.
            </div>
          </div>
        ) : (
          <div
            style={{
              background: "rgba(200,145,42,0.06)",
              border: "1px solid rgba(200,145,42,0.18)",
              borderRadius: 8,
              padding: "10px 14px",
              marginBottom: 14,
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between"
            }}
          >
            <div style={{ fontSize: 12, color: "var(--text)" }}>
              Current Credit Balance:
            </div>
            <div style={{ fontSize: 16, fontWeight: 700, color: "var(--gold)", display: "flex", alignItems: "center", gap: 5 }}>
              <Coins size={16} />
              <span>{Number(currentBalance).toFixed(1)} Credits</span>
            </div>
          </div>
        )}

        {/* Rate Notice */}
        <div style={{ fontSize: 11.5, color: "var(--muted)", marginBottom: 14, display: "flex", alignItems: "center", gap: 6 }}>
          <Zap size={13} color="var(--gold)" />
          <span>Receipt scanner consumes <strong>2 credits</strong> • Bank statements consume <strong>5 credits</strong>.</span>
        </div>

        {/* Credit Packages */}
        <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 16 }}>
          {TOKEN_PACKS.map(pack => {
            const isSelected = selectedPack === pack.id
            return (
              <div
                key={pack.id}
                onClick={() => setSelectedPack(pack.id)}
                style={{
                  border: isSelected ? "2px solid var(--gold)" : "1px solid var(--border)",
                  borderRadius: 10,
                  padding: "10px 14px",
                  background: isSelected ? "rgba(200,145,42,0.08)" : "var(--panel)",
                  cursor: "pointer",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  flexWrap: "wrap",
                  gap: 8,
                  transition: "all 0.15s ease",
                  position: "relative"
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <div
                    style={{
                      width: 18,
                      height: 18,
                      borderRadius: "50%",
                      border: isSelected ? "5px solid var(--gold)" : "2px solid var(--border)",
                      background: "#fff"
                    }}
                  />
                  <div>
                    <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                      <span style={{ fontWeight: 700, fontSize: 13, color: "var(--text)" }}>{pack.name}</span>
                      {pack.popular && (
                        <span
                          style={{
                            background: "var(--gold)",
                            color: "#fff",
                            fontSize: 9.5,
                            fontWeight: 700,
                            padding: "1px 6px",
                            borderRadius: 10,
                            textTransform: "uppercase"
                          }}
                        >
                          Best Value
                        </span>
                      )}
                    </div>
                    <div style={{ fontSize: 11, color: "var(--muted)", marginTop: 2 }}>
                      {pack.tokens} Credits (~{pack.scans} receipt scans) • {pack.description}
                    </div>
                  </div>
                </div>

                <div style={{ textAlign: "right", minWidth: 70 }}>
                  <div style={{ fontSize: 14, fontWeight: 700, color: "var(--gold)" }}>
                    {pack.price}
                  </div>
                </div>
              </div>
            )
          })}
        </div>

        {/* Purchase Action Buttons */}
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", alignItems: "center", flexWrap: "wrap" }}>
          {onOpenSettings && (
            <button
              type="button"
              onClick={() => {
                onClose()
                onOpenSettings()
              }}
              style={{
                marginRight: "auto",
                background: "none",
                border: "none",
                color: "var(--gold)",
                fontSize: 12,
                cursor: "pointer",
                padding: "4px 0",
                textDecoration: "underline"
              }}
            >
              View usage history & payment options →
            </button>
          )}
          <Btn variant="ghost" onClick={onClose}>
            Cancel
          </Btn>
          <Btn
            variant="outline"
            onClick={handleWhatsAppBuy}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 5,
              fontSize: 12
            }}
          >
            <span>WhatsApp</span>
          </Btn>
          <Btn
            onClick={() => setGatewayOpen(true)}
            style={{
              background: "var(--gold)",
              color: "#fff",
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
              fontWeight: 600
            }}
          >
            <CreditCard size={14} />
            <span>Pay {chosenPack.price}</span>
            <ArrowRight size={14} />
          </Btn>
        </div>

        {/* Security & Support note */}
        <div style={{ fontSize: 10.5, color: "var(--muted)", textAlign: "center", marginTop: 12, display: "flex", alignItems: "center", justifyContent: "center", gap: 5 }}>
          <ShieldCheck size={12} color="#27AE60" />
          <span>Instant credit top-up secured by Paystack. Credits never expire.</span>
        </div>
      </div>

      <DummyPaymentGatewayModal
        isOpen={gatewayOpen}
        onClose={() => setGatewayOpen(false)}
        amount={parseInt(chosenPack.price.replace(/[^0-9]/g, ""), 10) || 3000}
        tokens={chosenPack.credits}
        packageName={chosenPack.name}
        customerEmail={company.email || "bakery@bakewealth.com"}
        resourceType="credit_pack"
        resourceId={chosenPack.id}
        options={{ packId: chosenPack.id }}
        onConfirmPay={async (ref) => {
          return await purchaseCreditPack(chosenPack.id, ref)
        }}
        onPaymentSuccess={() => {
          setTimeout(() => {
            onClose()
          }, 1500)
        }}
      />
    </Modal>
  )
}
