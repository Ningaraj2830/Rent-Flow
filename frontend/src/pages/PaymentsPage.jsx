import { useEffect, useState } from "react";
import { Wallet, Printer, RotateCcw } from "lucide-react";
import { apiRequest } from "../lib/api";
import { formatMoney, formatDateTime } from "../lib/format";
import { Card, Field, StatusBadge, EmptyState, Modal } from "../components/ui";

export default function PaymentsPage({ currency, settings, onReload, notify }) {
  const [bills, setBills] = useState([]);
  const [payments, setPayments] = useState([]);
  const [form, setForm] = useState({
    billId: "",
    amount: "",
    method: "CASH",
    reference: "",
    notes: "",
  });
  const [reverseModal, setReverseModal] = useState(null);

  async function refresh() {
    try {
      const [b, p] = await Promise.all([
        apiRequest("/bills"),
        apiRequest("/payments"),
      ]);
      setBills(b);
      setPayments(p);
    } catch (err) {
      notify(err.message, "error");
    }
  }

  useEffect(() => {
    let active = true;
    Promise.all([apiRequest("/bills"), apiRequest("/payments")])
      .then(([b, p]) => {
        if (!active) return;
        setBills(b);
        setPayments(p);
      })
      .catch((err) => {
        if (active) notify(err.message, "error");
      });
    return () => {
      active = false;
    };
  }, [notify]);

  const payableBills = bills.filter(
    (b) =>
      ["APPROVED", "ISSUED", "PARTIALLY_PAID", "OVERDUE"].includes(b.status) &&
      b.balance > 0
  );

  async function handleRecord(e) {
    e.preventDefault();
    try {
      const idem = `pay-${form.billId}-${Date.now()}`;
      await apiRequest(`/bills/${form.billId}/payments`, {
        method: "POST",
        body: JSON.stringify({
          amount: Number(form.amount),
          method: form.method,
          reference: form.reference,
          notes: form.notes,
          idempotencyKey: idem,
        }),
      });
      setForm({ billId: "", amount: "", method: "CASH", reference: "", notes: "" });
      notify("Payment recorded and receipt generated.");
      await Promise.all([refresh(), onReload()]);
    } catch (err) {
      notify(err.message, "error");
    }
  }

  async function handleReverse(e) {
    e.preventDefault();
    try {
      await apiRequest(`/payments/${reverseModal.id}/reverse`, {
        method: "POST",
        body: JSON.stringify({ reason: reverseModal.reason }),
      });
      setReverseModal(null);
      notify("Payment reversed and bill balance recalculated.");
      await Promise.all([refresh(), onReload()]);
    } catch (err) {
      notify(err.message, "error");
    }
  }

  function printReceipt(p) {
    const w = window.open("", "_blank", "width=700,height=750");
    if (!w) {
      notify("Allow pop-ups to print receipt.", "error");
      return;
    }
    w.document.write(`<!doctype html><html><head><title>${p.receiptNumber}</title>
      <style>body{font-family:system-ui,sans-serif;padding:40px;color:#0f172a;max-width:600px;margin:0 auto}
      table{width:100%;border-collapse:collapse;margin:20px 0} td,th{border-bottom:1px solid #e2e8f0;padding:10px 6px;text-align:left}
      @media print{button{display:none}}</style></head><body>
      <h2>${settings.landlordName || "RentFlow"} — Payment Receipt</h2>
      <p><strong>Receipt #:</strong> ${p.receiptNumber}<br/>
      <strong>Date:</strong> ${formatDateTime(p.paymentDate)}<br/>
      <strong>Status:</strong> ${p.status}</p>
      <table>
        <tr><td>Tenant</td><td><strong>${p.tenantName}</strong></td></tr>
        <tr><td>Bill #</td><td>${p.billNumber} (${p.billingPeriod})</td></tr>
        <tr><td>Property / Room</td><td>${p.propertyName} · Room ${p.roomNumber}</td></tr>
        <tr><td>Payment Method</td><td>${p.method}</td></tr>
        <tr><td>Reference</td><td>${p.reference || "—"}</td></tr>
        <tr><td><strong>Amount Received</strong></td><td><strong>${formatMoney(p.amount, currency)}</strong></td></tr>
      </table>
      <button onclick="window.print()">Print Receipt</button>
      </body></html>`);
    w.document.close();
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      <Card
        title="Record Payment"
        subtitle="Supports full, partial, and multiple payments against approved or issued bills"
      >
        <form onSubmit={handleRecord} className="rf-form-grid">
          <Field label="Bill with Balance Due">
            <select
              className="rf-select"
              required
              value={form.billId}
              onChange={(e) => {
                const bill = payableBills.find((b) => b.id === e.target.value);
                setForm({
                  ...form,
                  billId: e.target.value,
                  amount: bill ? String(bill.balance) : "",
                });
              }}
            >
              <option value="">Select bill</option>
              {payableBills.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.billNumber} · {b.tenantName} (Due:{" "}
                  {formatMoney(b.balance, currency)})
                </option>
              ))}
            </select>
          </Field>
          <Field label="Amount Received">
            <input
              className="rf-input"
              type="number"
              required
              min="0.01"
              step="0.01"
              value={form.amount}
              onChange={(e) => setForm({ ...form, amount: e.target.value })}
            />
          </Field>
          <Field label="Payment Method">
            <select
              className="rf-select"
              value={form.method}
              onChange={(e) => setForm({ ...form, method: e.target.value })}
            >
              <option value="CASH">Cash</option>
              <option value="UPI">UPI</option>
              <option value="BANK_TRANSFER">Bank Transfer</option>
              <option value="CHEQUE">Cheque</option>
              <option value="CARD">Card</option>
              <option value="OTHER">Other</option>
            </select>
          </Field>
          <Field label="Transaction Reference">
            <input
              className="rf-input"
              value={form.reference}
              onChange={(e) => setForm({ ...form, reference: e.target.value })}
              placeholder="UPI ID / UTR / Cheque #"
            />
          </Field>
          <Field label="Notes">
            <input
              className="rf-input"
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
            />
          </Field>
          <div className="rf-form-actions">
            <button
              type="submit"
              className="rf-btn rf-btn-primary"
              disabled={!form.billId}
            >
              Save Payment
            </button>
          </div>
        </form>
      </Card>

      <Card title={`Payment History (${payments.length})`}>
        {payments.length === 0 ? (
          <EmptyState
            icon={Wallet}
            title="No payments recorded yet"
            description="Select an approved or issued bill above to record a payment."
          />
        ) : (
          <div className="rf-table-wrap">
            <table className="rf-table">
              <thead>
                <tr>
                  <th>Receipt #</th>
                  <th>Date</th>
                  <th>Bill #</th>
                  <th>Tenant</th>
                  <th>Method</th>
                  <th>Reference</th>
                  <th className="right">Amount</th>
                  <th>Status</th>
                  <th className="right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {payments.map((p) => (
                  <tr key={p.id}>
                    <td className="mono">{p.receiptNumber}</td>
                    <td>{formatDateTime(p.paymentDate)}</td>
                    <td className="mono">{p.billNumber}</td>
                    <td>{p.tenantName}</td>
                    <td>{p.method}</td>
                    <td>{p.reference || "—"}</td>
                    <td className="right tabular-nums">
                      <strong>{formatMoney(p.amount, currency)}</strong>
                    </td>
                    <td>
                      <StatusBadge value={p.status} />
                    </td>
                    <td className="right">
                      <div className="rf-inline" style={{ justifyContent: "flex-end" }}>
                        <button
                          type="button"
                          className="rf-btn rf-btn-secondary rf-btn-sm"
                          onClick={() => printReceipt(p)}
                        >
                          <Printer size={13} /> Receipt
                        </button>
                        {p.status === "COMPLETED" && (
                          <button
                            type="button"
                            className="rf-btn rf-btn-ghost rf-btn-sm"
                            onClick={() =>
                              setReverseModal({ id: p.id, reason: "" })
                            }
                          >
                            <RotateCcw size={13} /> Reverse
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Modal
        open={Boolean(reverseModal)}
        title="Reverse Payment"
        onClose={() => setReverseModal(null)}
      >
        {reverseModal && (
          <form onSubmit={handleReverse} className="rf-form-grid">
            <Field label="Reversal Reason">
              <input
                className="rf-input"
                required
                value={reverseModal.reason}
                onChange={(e) =>
                  setReverseModal({ ...reverseModal, reason: e.target.value })
                }
                placeholder="e.g., Bounced cheque / duplicate entry"
              />
            </Field>
            <div className="rf-form-actions">
              <button type="submit" className="rf-btn rf-btn-danger">
                Confirm Reversal
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
