import { useEffect, useState } from "react";
import {
  Receipt,
  Zap,
  Layers,
  CheckCircle2,
  Printer,
  Send,
  Eye,
  Plus,
  Ban,
} from "lucide-react";
import { apiRequest } from "../lib/api";
import { formatMoney, getCurrentMonthStr, getTodayStr } from "../lib/format";
import {
  Card,
  Field,
  StatusBadge,
  EmptyState,
  Drawer,
  Modal,
} from "../components/ui";

export default function BillingPage({
  properties,
  rooms,
  tenants,
  currency,
  settings,
  onReload,
  notify,
}) {
  const [tab, setTab] = useState("register");
  const [bills, setBills] = useState([]);
  const [readings, setReadings] = useState([]);
  const [missingReadings, setMissingReadings] = useState([]);
  const [charges, setCharges] = useState([]);
  const [billingPeriod, setBillingPeriod] = useState(getCurrentMonthStr);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [selectedIds, setSelectedIds] = useState([]);
  const [batchPreview, setBatchPreview] = useState(null);
  const [bulkInputs, setBulkInputs] = useState({});
  const [billDetail, setBillDetail] = useState(null);
  const [msgPreview, setMsgPreview] = useState(null);
  const [voidModal, setVoidModal] = useState(null);

  const [singleForm, setSingleForm] = useState({
    tenantId: "",
    billingPeriod: getCurrentMonthStr(),
    currentReading: "",
    extraCharges: "0",
    discount: "0",
    notes: "",
  });

  const [chargeForm, setChargeForm] = useState({
    propertyId: "",
    roomId: "",
    kind: "CHARGE",
    category: "WATER",
    description: "",
    amount: "",
    frequency: "ONE_TIME",
    billingPeriod: getCurrentMonthStr(),
    notes: "",
  });

  const activeTenants = tenants.filter((t) => t.status === "ACTIVE");
  const selectedTenant = activeTenants.find((t) => t.id === singleForm.tenantId);
  const selectedRoom = rooms.find((r) => r.id === selectedTenant?.room?.id);

  async function refreshBillingData(period = billingPeriod) {
    try {
      const [b, mr, miss, ch] = await Promise.all([
        apiRequest("/bills"),
        apiRequest(`/meter-readings?billingPeriod=${encodeURIComponent(period)}`),
        apiRequest(`/meter-readings/missing?billingPeriod=${encodeURIComponent(period)}`),
        apiRequest("/charges"),
      ]);
      setBills(b);
      setReadings(mr);
      setMissingReadings(miss);
      setCharges(ch);
    } catch (err) {
      notify(err.message, "error");
    }
  }

  useEffect(() => {
    let active = true;
    Promise.all([
      apiRequest("/bills"),
      apiRequest(`/meter-readings?billingPeriod=${encodeURIComponent(billingPeriod)}`),
      apiRequest(`/meter-readings/missing?billingPeriod=${encodeURIComponent(billingPeriod)}`),
      apiRequest("/charges"),
    ])
      .then(([b, mr, miss, ch]) => {
        if (!active) return;
        setBills(b);
        setReadings(mr);
        setMissingReadings(miss);
        setCharges(ch);
      })
      .catch((err) => {
        if (active) notify(err.message, "error");
      });
    return () => {
      active = false;
    };
  }, [billingPeriod, notify]);

  async function handleCreateDraft(e) {
    e.preventDefault();
    try {
      await apiRequest("/bills", {
        method: "POST",
        body: JSON.stringify({
          tenantId: singleForm.tenantId,
          billingPeriod: singleForm.billingPeriod,
          currentReading:
            singleForm.currentReading === ""
              ? undefined
              : Number(singleForm.currentReading),
          extraCharges: Number(singleForm.extraCharges || 0),
          discount: Number(singleForm.discount || 0),
          notes: singleForm.notes,
        }),
      });
      setSingleForm({
        tenantId: "",
        billingPeriod,
        currentReading: "",
        extraCharges: "0",
        discount: "0",
        notes: "",
      });
      notify("Draft bill created.");
      await Promise.all([refreshBillingData(), onReload()]);
    } catch (err) {
      notify(err.message, "error");
    }
  }

  async function handleTransition(id, action, label) {
    try {
      await apiRequest(`/bills/${id}/${action}`, { method: "POST" });
      notify(label);
      await Promise.all([refreshBillingData(), onReload()]);
      if (billDetail?.id === id) {
        setBillDetail(await apiRequest(`/bills/${id}`));
      }
    } catch (err) {
      notify(err.message, "error");
    }
  }

  async function handleBatchApprove() {
    if (!selectedIds.length) return;
    try {
      const res = await apiRequest("/bills/batch/approve", {
        method: "POST",
        body: JSON.stringify({ billIds: selectedIds }),
      });
      setSelectedIds([]);
      notify(`Approved ${res.count} bill(s).`);
      await Promise.all([refreshBillingData(), onReload()]);
    } catch (err) {
      notify(err.message, "error");
    }
  }

  async function handleVoidBill(e) {
    e.preventDefault();
    try {
      await apiRequest(`/bills/${voidModal.id}/void`, {
        method: "POST",
        body: JSON.stringify({ reason: voidModal.reason }),
      });
      setVoidModal(null);
      setBillDetail(null);
      notify("Bill voided.");
      await Promise.all([refreshBillingData(), onReload()]);
    } catch (err) {
      notify(err.message, "error");
    }
  }

  async function loadBatchPreview() {
    try {
      const res = await apiRequest(
        `/bills/batch/preview?billingPeriod=${encodeURIComponent(billingPeriod)}`
      );
      setBatchPreview(res);
    } catch (err) {
      notify(err.message, "error");
    }
  }

  async function generateBatch() {
    try {
      const res = await apiRequest("/bills/batch/generate", {
        method: "POST",
        body: JSON.stringify({ billingPeriod }),
      });
      notify(
        `Batch complete: ${res.createdCount} draft(s) created, ${res.skippedCount} skipped, ${res.errorCount} need attention.`
      );
      await Promise.all([refreshBillingData(), loadBatchPreview(), onReload()]);
    } catch (err) {
      notify(err.message, "error");
    }
  }

  async function saveBulkReadings(e) {
    e.preventDefault();
    const payloadReadings = missingReadings
      .filter((m) => bulkInputs[m.roomId] !== undefined && bulkInputs[m.roomId] !== "")
      .map((m) => ({
        roomId: m.roomId,
        previousReading: m.previousReading,
        currentReading: Number(bulkInputs[m.roomId]),
        readingDate: getTodayStr(),
      }));

    if (!payloadReadings.length) {
      notify("Enter at least one current meter reading.", "error");
      return;
    }

    try {
      const res = await apiRequest("/meter-readings/bulk", {
        method: "POST",
        body: JSON.stringify({ billingPeriod, readings: payloadReadings }),
      });
      setBulkInputs({});
      notify(`Saved ${res.count} meter reading(s).`);
      await refreshBillingData();
    } catch (err) {
      notify(err.message, "error");
    }
  }

  async function handleCreateCharge(e) {
    e.preventDefault();
    try {
      await apiRequest("/charges", {
        method: "POST",
        body: JSON.stringify({
          ...chargeForm,
          roomId: chargeForm.roomId || null,
          amount: Number(chargeForm.amount),
        }),
      });
      setChargeForm({
        propertyId: chargeForm.propertyId,
        roomId: "",
        kind: "CHARGE",
        category: "WATER",
        description: "",
        amount: "",
        frequency: "ONE_TIME",
        billingPeriod,
        notes: "",
      });
      notify("Charge / discount saved.");
      await refreshBillingData();
    } catch (err) {
      notify(err.message, "error");
    }
  }

  function printBill(bill) {
    const w = window.open("", "_blank", "width=820,height=920");
    if (!w) {
      notify("Allow pop-ups to print or save bill as PDF.", "error");
      return;
    }
    const fmt = (val) => formatMoney(val, currency);
    w.document.write(`<!doctype html><html><head><title>${bill.billNumber}</title>
      <style>
        body{font-family:system-ui,-apple-system,sans-serif;padding:40px;color:#0f172a;max-width:740px;margin:0 auto}
        h1{margin:0 0 4px} .muted{color:#64748b}
        table{width:100%;border-collapse:collapse;margin:24px 0}
        th,td{border-bottom:1px solid #e2e8f0;padding:10px 8px;text-align:left}
        th.r,td.r{text-align:right}
        .totals{margin-left:auto;width:300px} .totals div{display:flex;justify-content:space-between;padding:6px 0}
        .grand{font-size:18px;font-weight:700;border-top:2px solid #0f172a;margin-top:6px;padding-top:10px}
        @media print{button{display:none}}
      </style></head><body>
      <h1>${settings.landlordName || "RentFlow"}</h1>
      <div class="muted">${settings.landlordAddress || ""} ${settings.landlordPhone || ""}</div>
      <hr style="margin:20px 0;border:0;border-top:1px solid #e2e8f0"/>
      <h2>Invoice ${bill.billNumber}</h2>
      <p><strong>Tenant:</strong> ${bill.tenantName} (${bill.tenantPhone || ""})<br/>
         <strong>Property / Room:</strong> ${bill.propertyName} · Room ${bill.roomNumber}<br/>
         <strong>Billing Period:</strong> ${bill.billingPeriod} · <strong>Due Date:</strong> ${bill.dueDate}</p>
      <table>
        <tr><th>Description</th><th class="r">Amount</th></tr>
        <tr><td>Monthly Room Rent</td><td class="r">${fmt(bill.monthlyRent)}</td></tr>
        <tr><td>Electricity (${bill.previousReading} → ${bill.currentReading} = ${bill.unitsConsumed} units × ${fmt(bill.electricityRate)})</td><td class="r">${fmt(bill.electricityCharge)}</td></tr>
        <tr><td>Additional Charges</td><td class="r">${fmt(bill.extraCharges)}</td></tr>
        ${bill.adjustments ? `<tr><td>Adjustments</td><td class="r">${fmt(bill.adjustments)}</td></tr>` : ""}
        <tr><td>Discounts</td><td class="r">-${fmt(bill.discount)}</td></tr>
      </table>
      <div class="totals">
        <div><span>Total</span><strong>${fmt(bill.total)}</strong></div>
        <div><span>Amount Paid</span><span>${fmt(bill.amountPaid)}</span></div>
        <div class="grand"><span>Balance Due</span><span>${fmt(bill.balance)}</span></div>
      </div>
      <p class="muted" style="margin-top:28px">${settings.billNotes || ""}</p>
      <button onclick="window.print()">Print / Save as PDF</button>
      </body></html>`);
    w.document.close();
  }

  async function openMessagePreview(billId) {
    try {
      setMsgPreview(await apiRequest(`/bills/${billId}/message-preview`));
    } catch (err) {
      notify(err.message, "error");
    }
  }

  async function dispatchNotification(channel) {
    try {
      await apiRequest(`/bills/${msgPreview.billId}/notify`, {
        method: "POST",
        body: JSON.stringify({ type: "BILL_ISSUED", channel }),
      });
      setMsgPreview(null);
      notify(
        channel === "WHATSAPP"
          ? "WhatsApp notification sent to provider."
          : "Manual notification recorded."
      );
      await refreshBillingData();
    } catch (err) {
      notify(err.message, "error");
    }
  }

  const visibleBills = bills
    .filter((b) => (statusFilter ? b.status === statusFilter : true))
    .filter((b) => {
      if (!search.trim()) return true;
      const q = search.toLowerCase();
      return `${b.billNumber} ${b.tenantName} ${b.roomNumber} ${b.billingPeriod} ${b.status}`
        .toLowerCase()
        .includes(q);
    });

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      <div className="rf-tabs">
        <button
          type="button"
          className={`rf-tab ${tab === "register" ? "active" : ""}`}
          onClick={() => setTab("register")}
        >
          <Receipt size={14} style={{ marginRight: 6 }} />
          Bill Register
        </button>
        <button
          type="button"
          className={`rf-tab ${tab === "batch" ? "active" : ""}`}
          onClick={() => {
            setTab("batch");
            loadBatchPreview();
          }}
        >
          <Layers size={14} style={{ marginRight: 6 }} />
          Monthly Batch Billing
        </button>
        <button
          type="button"
          className={`rf-tab ${tab === "meters" ? "active" : ""}`}
          onClick={() => setTab("meters")}
        >
          <Zap size={14} style={{ marginRight: 6 }} />
          Meter Readings ({missingReadings.length} missing)
        </button>
        <button
          type="button"
          className={`rf-tab ${tab === "charges" ? "active" : ""}`}
          onClick={() => setTab("charges")}
        >
          <Plus size={14} style={{ marginRight: 6 }} />
          Charges & Discounts
        </button>
      </div>

      {tab === "register" && (
        <>
          <Card
            title="Create Single Draft Bill"
            subtitle="Uses effective room rent, meter reading, and unbilled charges"
          >
            <form onSubmit={handleCreateDraft} className="rf-form-grid">
              <Field label="Active Tenant">
                <select
                  className="rf-select"
                  required
                  value={singleForm.tenantId}
                  onChange={(e) =>
                    setSingleForm({ ...singleForm, tenantId: e.target.value })
                  }
                >
                  <option value="">Select tenant</option>
                  {activeTenants.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.fullName} · {t.property?.name} Room {t.room?.roomNumber}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Billing Period">
                <input
                  className="rf-input"
                  type="month"
                  required
                  value={singleForm.billingPeriod}
                  onChange={(e) =>
                    setSingleForm({ ...singleForm, billingPeriod: e.target.value })
                  }
                />
              </Field>
              <Field
                label="Current Meter Reading"
                hint={
                  selectedRoom
                    ? `Latest saved reading: ${selectedRoom.lastMeterReading} (leave blank if already recorded in Meter Readings tab)`
                    : ""
                }
              >
                <input
                  className="rf-input"
                  type="number"
                  min={selectedRoom ? selectedRoom.lastMeterReading : 0}
                  step="0.01"
                  value={singleForm.currentReading}
                  onChange={(e) =>
                    setSingleForm({
                      ...singleForm,
                      currentReading: e.target.value,
                    })
                  }
                />
              </Field>
              <Field label="One-off Extra Charges">
                <input
                  className="rf-input"
                  type="number"
                  min="0"
                  step="0.01"
                  value={singleForm.extraCharges}
                  onChange={(e) =>
                    setSingleForm({ ...singleForm, extraCharges: e.target.value })
                  }
                />
              </Field>
              <Field label="Discount">
                <input
                  className="rf-input"
                  type="number"
                  min="0"
                  step="0.01"
                  value={singleForm.discount}
                  onChange={(e) =>
                    setSingleForm({ ...singleForm, discount: e.target.value })
                  }
                />
              </Field>
              <Field label="Notes">
                <input
                  className="rf-input"
                  value={singleForm.notes}
                  onChange={(e) =>
                    setSingleForm({ ...singleForm, notes: e.target.value })
                  }
                />
              </Field>
              <div className="rf-form-actions">
                <button
                  type="submit"
                  className="rf-btn rf-btn-primary"
                  disabled={!singleForm.tenantId}
                >
                  Create Draft Bill
                </button>
              </div>
            </form>
          </Card>

          <Card
            title={`Bill Register (${visibleBills.length})`}
            action={
              <div className="rf-inline">
                {selectedIds.length > 0 && (
                  <button
                    type="button"
                    className="rf-btn rf-btn-primary rf-btn-sm"
                    onClick={handleBatchApprove}
                  >
                    <CheckCircle2 size={14} /> Approve Selected ({selectedIds.length})
                  </button>
                )}
                <input
                  className="rf-input"
                  style={{ width: 210 }}
                  placeholder="Search bill, tenant, room..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
                <select
                  className="rf-select"
                  style={{ width: 160 }}
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                >
                  <option value="">All statuses</option>
                  <option value="DRAFT">Draft</option>
                  <option value="REVIEWED">Reviewed</option>
                  <option value="APPROVED">Approved</option>
                  <option value="ISSUED">Issued</option>
                  <option value="PARTIALLY_PAID">Partially Paid</option>
                  <option value="PAID">Paid</option>
                  <option value="OVERDUE">Overdue</option>
                  <option value="VOID">Void</option>
                </select>
              </div>
            }
          >
            {visibleBills.length === 0 ? (
              <EmptyState
                icon={Receipt}
                title="No bills match your filter"
                description="Generate monthly draft bills or adjust filters."
              />
            ) : (
              <div className="rf-table-wrap">
                <table className="rf-table">
                  <thead>
                    <tr>
                      <th style={{ width: 32 }} />
                      <th>Bill #</th>
                      <th>Period</th>
                      <th>Tenant / Room</th>
                      <th className="right">Total</th>
                      <th className="right">Paid</th>
                      <th className="right">Balance</th>
                      <th>Status</th>
                      <th className="right">Workflow</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleBills.map((b) => {
                      const approvable = ["DRAFT", "REVIEWED"].includes(b.status);
                      return (
                        <tr key={b.id}>
                          <td>
                            {approvable && (
                              <input
                                type="checkbox"
                                checked={selectedIds.includes(b.id)}
                                onChange={(e) =>
                                  setSelectedIds((prev) =>
                                    e.target.checked
                                      ? [...prev, b.id]
                                      : prev.filter((id) => id !== b.id)
                                  )
                                }
                              />
                            )}
                          </td>
                          <td className="mono">{b.billNumber}</td>
                          <td>{b.billingPeriod}</td>
                          <td>
                            <strong>{b.tenantName}</strong>
                            <small style={{ display: "block", color: "var(--text-muted)" }}>
                              {b.propertyName} · Room {b.roomNumber}
                            </small>
                          </td>
                          <td className="right tabular-nums">
                            {formatMoney(b.total, currency)}
                          </td>
                          <td className="right tabular-nums">
                            {formatMoney(b.amountPaid, currency)}
                          </td>
                          <td className="right tabular-nums">
                            <strong>{formatMoney(b.balance, currency)}</strong>
                          </td>
                          <td>
                            <StatusBadge value={b.status} />
                          </td>
                          <td className="right">
                            <div className="rf-inline" style={{ justifyContent: "flex-end" }}>
                              {b.status === "DRAFT" && (
                                <button
                                  type="button"
                                  className="rf-btn rf-btn-secondary rf-btn-sm"
                                  onClick={() =>
                                    handleTransition(b.id, "review", "Bill marked reviewed.")
                                  }
                                >
                                  Review
                                </button>
                              )}
                              {["DRAFT", "REVIEWED"].includes(b.status) && (
                                <button
                                  type="button"
                                  className="rf-btn rf-btn-primary rf-btn-sm"
                                  onClick={() =>
                                    handleTransition(
                                      b.id,
                                      "approve",
                                      "Bill approved & meter reading locked."
                                    )
                                  }
                                >
                                  Approve
                                </button>
                              )}
                              {b.status === "APPROVED" && (
                                <button
                                  type="button"
                                  className="rf-btn rf-btn-primary rf-btn-sm"
                                  onClick={() =>
                                    handleTransition(b.id, "issue", "Bill issued.")
                                  }
                                >
                                  Issue
                                </button>
                              )}
                              {["APPROVED", "ISSUED", "PARTIALLY_PAID", "OVERDUE", "PAID"].includes(
                                b.status
                              ) && (
                                <button
                                  type="button"
                                  className="rf-btn rf-btn-secondary rf-btn-sm"
                                  onClick={() => openMessagePreview(b.id)}
                                >
                                  <Send size={13} /> Notify
                                </button>
                              )}
                              <button
                                type="button"
                                className="rf-btn rf-btn-ghost rf-btn-sm"
                                onClick={async () => {
                                  setBillDetail(await apiRequest(`/bills/${b.id}`));
                                }}
                              >
                                <Eye size={13} />
                              </button>
                              <button
                                type="button"
                                className="rf-btn rf-btn-ghost rf-btn-sm"
                                onClick={() => printBill(b)}
                              >
                                <Printer size={13} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </>
      )}

      {tab === "batch" && (
        <Card
          title="Automated Monthly Billing Batch"
          subtitle="Preview all active occupancies, catch missing readings, and idempotently generate draft bills"
          action={
            <div className="rf-inline">
              <input
                type="month"
                className="rf-input"
                style={{ width: 170 }}
                value={billingPeriod}
                onChange={(e) => setBillingPeriod(e.target.value)}
              />
              <button
                type="button"
                className="rf-btn rf-btn-secondary"
                onClick={loadBatchPreview}
              >
                Refresh Preview
              </button>
              <button
                type="button"
                className="rf-btn rf-btn-primary"
                onClick={generateBatch}
              >
                Generate Ready Drafts
              </button>
            </div>
          }
        >
          {batchPreview ? (
            <>
              <div className="rf-kv" style={{ marginBottom: 14 }}>
                <div className="rf-kv-item">
                  <small>Active Occupancies</small>
                  <strong>{batchPreview.totalActiveOccupancies}</strong>
                </div>
                <div className="rf-kv-item">
                  <small>Ready to Bill</small>
                  <strong>{batchPreview.readyCount}</strong>
                </div>
                <div className="rf-kv-item">
                  <small>Already Billed</small>
                  <strong>{batchPreview.alreadyBilledCount}</strong>
                </div>
                <div className="rf-kv-item">
                  <small>Missing Meter Reading</small>
                  <strong>{batchPreview.missingReadingCount}</strong>
                </div>
              </div>
              <div className="rf-table-wrap">
                <table className="rf-table">
                  <thead>
                    <tr>
                      <th>Property / Room</th>
                      <th>Tenant</th>
                      <th className="right">Rent</th>
                      <th className="right">Elec. Units</th>
                      <th className="right">Charges / Disc.</th>
                      <th className="right">Est. Total</th>
                      <th>Readiness</th>
                    </tr>
                  </thead>
                  <tbody>
                    {batchPreview.items.map((item) => (
                      <tr key={item.occupancyId}>
                        <td>
                          {item.propertyName} · Room {item.roomNumber}
                        </td>
                        <td>{item.tenantName}</td>
                        <td className="right tabular-nums">
                          {formatMoney(item.rent, currency)}
                        </td>
                        <td className="right tabular-nums">{item.unitsConsumed}</td>
                        <td className="right tabular-nums">
                          +{formatMoney(item.extraCharges, currency)} / -
                          {formatMoney(item.discount, currency)}
                        </td>
                        <td className="right tabular-nums">
                          <strong>{formatMoney(item.estimatedTotal, currency)}</strong>
                        </td>
                        <td>
                          <StatusBadge value={item.readiness} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          ) : (
            <EmptyState title="Click Refresh Preview to inspect monthly billing batch" />
          )}
        </Card>
      )}

      {tab === "meters" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
          <Card
            title={`Bulk Meter Reading Entry (${billingPeriod})`}
            subtitle="Enter current readings for occupied rooms missing a reading this period"
            action={
              <input
                type="month"
                className="rf-input"
                style={{ width: 170 }}
                value={billingPeriod}
                onChange={(e) => setBillingPeriod(e.target.value)}
              />
            }
          >
            {missingReadings.length === 0 ? (
              <EmptyState
                icon={Zap}
                title="All occupied rooms have meter readings for this period"
              />
            ) : (
              <form onSubmit={saveBulkReadings}>
                <div className="rf-table-wrap">
                  <table className="rf-table">
                    <thead>
                      <tr>
                        <th>Property / Room</th>
                        <th>Tenant</th>
                        <th className="right">Previous Reading</th>
                        <th className="right">Rate / Unit</th>
                        <th>Current Reading</th>
                      </tr>
                    </thead>
                    <tbody>
                      {missingReadings.map((m) => (
                        <tr key={m.roomId}>
                          <td>
                            {m.propertyName} · Room {m.roomNumber}
                          </td>
                          <td>{m.tenantName}</td>
                          <td className="right tabular-nums">{m.previousReading}</td>
                          <td className="right tabular-nums">
                            {formatMoney(m.electricityRate, currency)}
                          </td>
                          <td style={{ width: 180 }}>
                            <input
                              className="rf-input"
                              type="number"
                              min={m.previousReading}
                              step="0.01"
                              placeholder={`>= ${m.previousReading}`}
                              value={bulkInputs[m.roomId] ?? ""}
                              onChange={(e) =>
                                setBulkInputs({
                                  ...bulkInputs,
                                  [m.roomId]: e.target.value,
                                })
                              }
                            />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div style={{ marginTop: 14 }}>
                  <button type="submit" className="rf-btn rf-btn-primary">
                    Save Entered Meter Readings
                  </button>
                </div>
              </form>
            )}
          </Card>

          <Card title={`Recorded Readings (${readings.length})`}>
            {readings.length === 0 ? (
              <EmptyState title="No meter readings recorded for this period yet" />
            ) : (
              <div className="rf-table-wrap">
                <table className="rf-table">
                  <thead>
                    <tr>
                      <th>Property / Room</th>
                      <th className="right">Previous</th>
                      <th className="right">Current</th>
                      <th className="right">Units</th>
                      <th className="right">Charge</th>
                      <th>Date</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {readings.map((r) => (
                      <tr key={r.id}>
                        <td>
                          {r.propertyName} · Room {r.roomNumber}
                        </td>
                        <td className="right tabular-nums">{r.previousReading}</td>
                        <td className="right tabular-nums">{r.currentReading}</td>
                        <td className="right tabular-nums">{r.unitsConsumed}</td>
                        <td className="right tabular-nums">
                          {formatMoney(r.charge, currency)}
                        </td>
                        <td>{r.readingDate}</td>
                        <td>
                          <StatusBadge value={r.status} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      )}

      {tab === "charges" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
          <Card title="Add Additional Charge, Adjustment, or Discount">
            <form onSubmit={handleCreateCharge} className="rf-form-grid">
              <Field label="Type">
                <select
                  className="rf-select"
                  value={chargeForm.kind}
                  onChange={(e) =>
                    setChargeForm({ ...chargeForm, kind: e.target.value })
                  }
                >
                  <option value="CHARGE">Additional Charge</option>
                  <option value="DISCOUNT">Discount</option>
                  <option value="ADJUSTMENT">Adjustment</option>
                </select>
              </Field>
              <Field label="Category">
                <select
                  className="rf-select"
                  value={chargeForm.category}
                  onChange={(e) =>
                    setChargeForm({ ...chargeForm, category: e.target.value })
                  }
                >
                  <option value="WATER">Water</option>
                  <option value="MAINTENANCE">Maintenance</option>
                  <option value="CLEANING">Cleaning</option>
                  <option value="PARKING">Parking</option>
                  <option value="REPAIRS">Repairs</option>
                  <option value="LATE_FEE">Late Fee</option>
                  <option value="OTHER">Other</option>
                </select>
              </Field>
              <Field label="Property">
                <select
                  className="rf-select"
                  required
                  value={chargeForm.propertyId}
                  onChange={(e) =>
                    setChargeForm({
                      ...chargeForm,
                      propertyId: e.target.value,
                      roomId: "",
                    })
                  }
                >
                  <option value="">Select property</option>
                  {properties.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Room (Optional)">
                <select
                  className="rf-select"
                  value={chargeForm.roomId}
                  onChange={(e) =>
                    setChargeForm({ ...chargeForm, roomId: e.target.value })
                  }
                >
                  <option value="">All rooms in property</option>
                  {rooms
                    .filter((r) => r.propertyId === chargeForm.propertyId)
                    .map((r) => (
                      <option key={r.id} value={r.id}>
                        Room {r.roomNumber}
                      </option>
                    ))}
                </select>
              </Field>
              <Field label="Frequency">
                <select
                  className="rf-select"
                  value={chargeForm.frequency}
                  onChange={(e) =>
                    setChargeForm({ ...chargeForm, frequency: e.target.value })
                  }
                >
                  <option value="ONE_TIME">One-Time (specific period)</option>
                  <option value="RECURRING">Recurring Monthly</option>
                </select>
              </Field>
              <Field label="Billing Period">
                <input
                  className="rf-input"
                  type="month"
                  value={chargeForm.billingPeriod}
                  onChange={(e) =>
                    setChargeForm({
                      ...chargeForm,
                      billingPeriod: e.target.value,
                    })
                  }
                />
              </Field>
              <Field label="Description">
                <input
                  className="rf-input"
                  required
                  value={chargeForm.description}
                  onChange={(e) =>
                    setChargeForm({
                      ...chargeForm,
                      description: e.target.value,
                    })
                  }
                />
              </Field>
              <Field label="Amount">
                <input
                  className="rf-input"
                  type="number"
                  required
                  step="0.01"
                  value={chargeForm.amount}
                  onChange={(e) =>
                    setChargeForm({ ...chargeForm, amount: e.target.value })
                  }
                />
              </Field>
              <div className="rf-form-actions">
                <button type="submit" className="rf-btn rf-btn-primary">
                  Save Charge / Discount
                </button>
              </div>
            </form>
          </Card>

          <Card title={`Configured Charges & Discounts (${charges.length})`}>
            {charges.length === 0 ? (
              <EmptyState title="No additional charges or discounts configured" />
            ) : (
              <div className="rf-table-wrap">
                <table className="rf-table">
                  <thead>
                    <tr>
                      <th>Type</th>
                      <th>Category</th>
                      <th>Description</th>
                      <th>Scope</th>
                      <th>Frequency</th>
                      <th className="right">Amount</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {charges.map((c) => (
                      <tr key={c.id}>
                        <td>
                          <StatusBadge value={c.kind} />
                        </td>
                        <td>{c.category}</td>
                        <td>{c.description}</td>
                        <td>
                          {c.propertyName} · {c.roomNumber}
                        </td>
                        <td>
                          {c.frequency} {c.billingPeriod ? `(${c.billingPeriod})` : ""}
                        </td>
                        <td className="right tabular-nums">
                          {formatMoney(c.amount, currency)}
                        </td>
                        <td>
                          <StatusBadge
                            value={c.includedInBillId ? "ISSUED" : c.isActive ? "ACTIVE" : "INACTIVE"}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      )}

      <Drawer
        open={Boolean(billDetail)}
        title={billDetail?.billNumber}
        subtitle={`${billDetail?.tenantName || ""} · ${billDetail?.billingPeriod || ""}`}
        onClose={() => setBillDetail(null)}
      >
        {billDetail && (
          <>
            <div className="rf-kv">
              <div className="rf-kv-item">
                <small>Status</small>
                <StatusBadge value={billDetail.status} />
              </div>
              <div className="rf-kv-item">
                <small>Total</small>
                <strong>{formatMoney(billDetail.total, currency)}</strong>
              </div>
              <div className="rf-kv-item">
                <small>Paid</small>
                <strong>{formatMoney(billDetail.amountPaid, currency)}</strong>
              </div>
              <div className="rf-kv-item">
                <small>Balance Due</small>
                <strong>{formatMoney(billDetail.balance, currency)}</strong>
              </div>
            </div>

            <div>
              <h4 style={{ margin: "0 0 8px" }}>Line Items</h4>
              <table className="rf-table">
                <thead>
                  <tr>
                    <th>Description</th>
                    <th className="right">Qty</th>
                    <th className="right">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {billDetail.items.map((i) => (
                    <tr key={i.id}>
                      <td>{i.description}</td>
                      <td className="right tabular-nums">{i.quantity}</td>
                      <td className="right tabular-nums">
                        {i.itemType === "DISCOUNT" ? "-" : ""}
                        {formatMoney(i.amount, currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="rf-inline">
              <button
                type="button"
                className="rf-btn rf-btn-secondary"
                onClick={() => printBill(billDetail)}
              >
                <Printer size={14} /> Print / PDF
              </button>
              {["APPROVED", "ISSUED", "PARTIALLY_PAID", "OVERDUE", "PAID"].includes(
                billDetail.status
              ) && (
                <button
                  type="button"
                  className="rf-btn rf-btn-primary"
                  onClick={() => openMessagePreview(billDetail.id)}
                >
                  <Send size={14} /> Send Bill Notification
                </button>
              )}
              {billDetail.amountPaid === 0 &&
                !["VOID", "CANCELLED"].includes(billDetail.status) && (
                  <button
                    type="button"
                    className="rf-btn rf-btn-danger"
                    onClick={() =>
                      setVoidModal({ id: billDetail.id, reason: "" })
                    }
                  >
                    <Ban size={14} /> Void Bill
                  </button>
                )}
            </div>
          </>
        )}
      </Drawer>

      <Modal
        open={Boolean(msgPreview)}
        title={`Notification Preview — ${msgPreview?.billNumber || ""}`}
        onClose={() => setMsgPreview(null)}
      >
        {msgPreview && (
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <div style={{ fontSize: 13 }}>
              Recipient: <strong>{msgPreview.tenantName}</strong> (
              {msgPreview.recipientPhone})
            </div>
            {!msgPreview.whatsappOptIn && (
              <div className="rf-alert rf-alert-warning">
                Tenant has opted out of WhatsApp notifications.
              </div>
            )}
            {!msgPreview.providerConfigured && (
              <div className="rf-alert rf-alert-info">
                WhatsApp Cloud API credentials are not configured on the server.
                You can record a Manual Dispatch or configure Meta Graph API credentials in server `.env`.
              </div>
            )}
            <pre className="rf-pre">{msgPreview.messageBody}</pre>
            <div className="rf-inline">
              <button
                type="button"
                className="rf-btn rf-btn-primary"
                disabled={!msgPreview.providerConfigured || !msgPreview.whatsappOptIn}
                onClick={() => dispatchNotification("WHATSAPP")}
              >
                <Send size={14} /> Send via WhatsApp Cloud API
              </button>
              <button
                type="button"
                className="rf-btn rf-btn-secondary"
                onClick={() => dispatchNotification("MANUAL")}
              >
                Record Manual Dispatch
              </button>
            </div>
          </div>
        )}
      </Modal>

      <Modal
        open={Boolean(voidModal)}
        title="Void Bill"
        onClose={() => setVoidModal(null)}
      >
        {voidModal && (
          <form onSubmit={handleVoidBill} className="rf-form-grid">
            <Field label="Reason for voiding">
              <input
                className="rf-input"
                required
                value={voidModal.reason}
                onChange={(e) =>
                  setVoidModal({ ...voidModal, reason: e.target.value })
                }
                placeholder="e.g., Incorrect meter reading entered"
              />
            </Field>
            <div className="rf-form-actions">
              <button type="submit" className="rf-btn rf-btn-danger">
                Confirm Void
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
