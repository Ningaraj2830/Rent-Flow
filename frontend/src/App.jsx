
import { useEffect, useMemo, useState } from "react";
import "./App.css";

const API = "http://localhost:5000/api";
const today = new Date().toISOString().slice(0, 10);
const thisMonth = today.slice(0, 7);

async function request(path, options = {}) {
  const response = await fetch(`${API}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(options.headers || {})
    }
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "Request failed");
  return data;
}

const money = (amount, currency = "INR") =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency,
    maximumFractionDigits: 2
  }).format(Number(amount || 0));

function Field({ label, children }) {
  return <label className="rf-field"><span>{label}</span>{children}</label>;
}

function Panel({ title, children, action }) {
  return (
    <section className="panel">
      <div className="panel-heading">
        <h3>{title}</h3>{action}
      </div>
      {children}
    </section>
  );
}

function Stat({ label, value, hint }) {
  return (
    <article className="stat-card">
      <span className="muted">{label}</span>
      <strong>{value}</strong>
      {hint && <small>{hint}</small>}
    </article>
  );
}

function Status({ value }) {
  return <span className={`status-pill status-${String(value).toLowerCase()}`}>{value?.replaceAll("_", " ")}</span>;
}

export default function App() {
  const [page, setPage] = useState("Dashboard");
  const [properties, setProperties] = useState([]);
  const [rooms, setRooms] = useState([]);
  const [tenants, setTenants] = useState([]);
  const [bills, setBills] = useState([]);
  const [expenses, setExpenses] = useState([]);
  const [payments, setPayments] = useState([]);
  const [settings, setSettings] = useState({ currency: "INR", defaultElectricityRate: 8 });
  const [report, setReport] = useState(null);
  const [audit, setAudit] = useState([]);
  const [month, setMonth] = useState(thisMonth);
  const [search, setSearch] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const [propertyForm, setPropertyForm] = useState({ name: "", address: "", notes: "" });
  const [roomForm, setRoomForm] = useState({
    propertyId: "", roomNumber: "", monthlyRent: "", electricityRate: "8",
    lastMeterReading: "0", notes: ""
  });
  const [tenantForm, setTenantForm] = useState({
    name: "", phone: "", email: "", roomId: "", moveInDate: today, notes: ""
  });
  const [billForm, setBillForm] = useState({
    tenantId: "", billingMonth: thisMonth, currentReading: "",
    extraCharges: "0", discount: "0", notes: ""
  });
  const [expenseForm, setExpenseForm] = useState({
    category: "Maintenance", description: "", amount: "", date: today,
    propertyId: "", paymentMethod: "CASH", receiptReference: "", notes: ""
  });
  const [paymentForm, setPaymentForm] = useState({
    billId: "", amount: "", method: "CASH", reference: "", notes: ""
  });

  async function loadData() {
    setLoading(true);
    try {
      const [p, r, t, b, e, pay, s] = await Promise.all([
        request("/properties"), request("/rooms"), request("/tenants"),
        request("/bills"), request("/expenses"), request("/payments"),
        request("/settings")
      ]);
      setProperties(p);
      setRooms(r);
      setTenants(t);
      setBills(b);
      setExpenses(e);
      setPayments(pay);
      setSettings(s);
      setError("");
    } catch (err) {
      setError(err.message + ". Check that the backend is running on port 5000.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { loadData(); }, []);

  async function act(fn, successMessage, after = loadData) {
    setError("");
    setNotice("");
    try {
      await fn();
      setNotice(successMessage);
      if (after) await after();
    } catch (err) {
      setError(err.message);
    }
  }

  async function loadReport() {
    try {
      setReport(await request(`/reports/monthly?month=${encodeURIComponent(month)}`));
    } catch (err) {
      setError(err.message);
    }
  }

  async function loadAudit() {
    try {
      setAudit(await request("/audit?limit=200"));
    } catch (err) {
      setError(err.message);
    }
  }

  useEffect(() => {
    if (page === "Reports") loadReport();
    if (page === "Audit Log") loadAudit();
  }, [page, month]);

  const activeTenants = tenants.filter(t => t.status === "ACTIVE");
  const vacantRooms = rooms.filter(r => !r.occupied);
  const outstanding = bills
    .filter(b => b.status !== "DRAFT")
    .reduce((sum, b) => sum + Number(b.balance || 0), 0);
  const collected = payments.reduce((sum, p) => sum + Number(p.amount || 0), 0);
  const rentPotential = activeTenants.reduce((sum, t) => {
    const room = rooms.find(r => r.id === t.roomId);
    return sum + Number(room?.monthlyRent || 0);
  }, 0);

  const selectedTenant = activeTenants.find(t => t.id === billForm.tenantId);
  const selectedRoom = rooms.find(r => r.id === selectedTenant?.roomId);
  const previousReading = Number(selectedRoom?.lastMeterReading || 0);
  const currentReading = Number(billForm.currentReading || 0);
  const units = Math.max(0, currentReading - previousReading);
  const rate = Number(selectedRoom?.electricityRate ?? settings.defaultElectricityRate ?? 0);
  const rent = Number(selectedRoom?.monthlyRent || 0);
  const electricity = units * rate;
  const extras = Number(billForm.extraCharges || 0);
  const discount = Number(billForm.discount || 0);
  const total = rent + electricity + extras - discount;

  const filteredBills = useMemo(() => bills.filter(b => {
    const q = search.toLowerCase();
    return `${b.billNumber} ${b.tenantName} ${b.roomNumber} ${b.status}`
      .toLowerCase().includes(q);
  }), [bills, search]);

  const nav = [
    ["Dashboard", "▦"], ["Properties", "⌂"], ["Rooms", "▤"],
    ["Tenants", "♙"], ["Billing", "₹"], ["Payments", "↗"],
    ["Expenses", "−"], ["Reports", "▥"], ["Settings", "⚙"],
    ["Backups", "↓"], ["Audit Log", "≡"]
  ];

  async function createProperty(e) {
    e.preventDefault();
    await act(async () => {
      await request("/properties", { method: "POST", body: JSON.stringify(propertyForm) });
      setPropertyForm({ name: "", address: "", notes: "" });
    }, "Property created.");
  }

  async function createRoom(e) {
    e.preventDefault();
    await act(async () => {
      await request("/rooms", { method: "POST", body: JSON.stringify({
        ...roomForm,
        monthlyRent: Number(roomForm.monthlyRent),
        electricityRate: Number(roomForm.electricityRate),
        lastMeterReading: Number(roomForm.lastMeterReading)
      }) });
      setRoomForm({
        propertyId: "", roomNumber: "", monthlyRent: "",
        electricityRate: String(settings.defaultElectricityRate || 8),
        lastMeterReading: "0", notes: ""
      });
    }, "Room created.");
  }

  async function createTenant(e) {
    e.preventDefault();
    await act(async () => {
      await request("/tenants", {
        method: "POST",
        body: JSON.stringify(tenantForm)
      });
      setTenantForm({
        name: "", phone: "", email: "", roomId: "",
        moveInDate: today, notes: ""
      });
    }, "Tenant registered.");
  }

  async function createBill(e) {
    e.preventDefault();
    if (!selectedTenant || !selectedRoom) return setError("Select an active tenant.");
    if (currentReading < previousReading) return setError("Current reading cannot be below the previous reading.");
    if (discount > rent + electricity + extras) return setError("Discount exceeds the bill total.");

    await act(async () => {
      await request("/bills", {
        method: "POST",
        body: JSON.stringify({
          ...billForm,
          previousReading,
          monthlyRent: rent,
          electricityRate: rate,
          currentReading,
          extraCharges: extras,
          discount
        })
      });
      setBillForm({
        tenantId: "", billingMonth: thisMonth,
        currentReading: "", extraCharges: "0", discount: "0", notes: ""
      });
    }, "Draft bill created. Review it in the bill register before verifying.");
  }

  async function createExpense(e) {
    e.preventDefault();
    await act(async () => {
      await request("/expenses", {
        method: "POST",
        body: JSON.stringify({ ...expenseForm, amount: Number(expenseForm.amount) })
      });
      setExpenseForm({
        category: "Maintenance", description: "", amount: "", date: today,
        propertyId: "", paymentMethod: "CASH", receiptReference: "", notes: ""
      });
    }, "Expense saved.");
  }

  async function recordPayment(e) {
    e.preventDefault();
    await act(async () => {
      await request(`/bills/${paymentForm.billId}/payments`, {
        method: "POST",
        body: JSON.stringify({ ...paymentForm, amount: Number(paymentForm.amount) })
      });
      setPaymentForm({ billId: "", amount: "", method: "CASH", reference: "", notes: "" });
    }, "Payment recorded.");
  }

  function downloadFile(filename, content, type = "application/json") {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function backup() {
    await act(async () => {
      const response = await fetch(`${API}/backup`);
      if (!response.ok) throw new Error("Backup download failed.");
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `rentflow-backup-${today}.json`;
      a.click();
      URL.revokeObjectURL(url);
    }, "Backup download requested.", null);
  }

  async function restoreBackup(file) {
    if (!file) return;
    if (!window.confirm("Restore this backup? Current records will be replaced. Download a backup of current data first.")) return;
    await act(async () => {
      const data = JSON.parse(await file.text());
      await request("/backup/restore", {
        method: "POST", body: JSON.stringify(data)
      });
    }, "Backup restored. Reloading records.");
  }

  function exportBillsCsv() {
    const rows = [
      ["Bill Number", "Month", "Tenant", "Room", "Rent", "Units", "Electricity", "Extras", "Discount", "Total", "Paid", "Balance", "Status"],
      ...filteredBills.map(b => [
        b.billNumber, b.billingMonth, b.tenantName, b.roomNumber, b.monthlyRent,
        b.unitsConsumed, b.electricityCharge, b.extraCharges, b.discount,
        b.total, b.amountPaid, b.balance, b.status
      ])
    ];
    const csv = rows.map(row => row.map(value =>
      `"${String(value ?? "").replaceAll('"', '""')}"`
    ).join(",")).join("\r\n");
    downloadFile(`rentflow-bills-${today}.csv`, csv, "text/csv;charset=utf-8");
  }

  function printBill(bill) {
    const w = window.open("", "_blank", "width=800,height=900");
    if (!w) {
      setError("Allow pop-ups to print a bill.");
      return;
    }
    const currency = settings.currency || "INR";
    const fmt = value => money(value, currency);
    w.document.write(`
      <!doctype html><html><head><title>${bill.billNumber}</title>
      <style>
        body{font-family:Arial,sans-serif;padding:36px;color:#222}
        h1{margin-bottom:4px}table{width:100%;border-collapse:collapse;margin-top:24px}
        td,th{border-bottom:1px solid #ddd;padding:12px;text-align:left}
        .total{font-size:22px;font-weight:bold;text-align:right;margin-top:24px}
        .muted{color:#666} @media print{button{display:none}}
      </style></head><body>
      <h1>${settings.landlordName || "RentFlow"}</h1>
      <p class="muted">${settings.landlordAddress || ""}</p>
      <h2>Rent bill: ${bill.billNumber}</h2>
      <p>Billing month: ${bill.billingMonth}</p>
      <p>Tenant: ${bill.tenantName} | Room: ${bill.roomNumber}</p>
      <p>Phone: ${bill.tenantPhone || ""}</p>
      <table><tr><th>Description</th><th>Amount</th></tr>
      <tr><td>Monthly rent</td><td>${fmt(bill.monthlyRent)}</td></tr>
      <tr><td>Electricity (${bill.unitsConsumed} units × ${fmt(bill.electricityRate)})</td><td>${fmt(bill.electricityCharge)}</td></tr>
      <tr><td>Extra charges</td><td>${fmt(bill.extraCharges)}</td></tr>
      <tr><td>Discount</td><td>−${fmt(bill.discount)}</td></tr>
      </table>
      <p class="total">Total: ${fmt(bill.total)}</p>
      <p>Paid: ${fmt(bill.amountPaid)} | Balance: ${fmt(bill.balance)}</p>
      <p>Status: ${bill.status}</p>
      <p>${settings.billNotes || ""}</p>
      <button onclick="window.print()">Print / Save as PDF</button>
      </body></html>
    `);
    w.document.close();
  }

  return (
    <div className="app rf-app">
      <aside className="sidebar">
        <div className="brand"><span className="brand-mark">R</span><div><strong>RentFlow</strong><small>Property management</small></div></div>
        <nav>{nav.map(([name, symbol]) =>
          <button key={name} className={page === name ? "active" : ""} onClick={() => setPage(name)}>
            <span>{symbol}</span>{name}
          </button>
        )}</nav>
        <div className="sidebar-footer"><span className="connection-dot" /> Local API app</div>
      </aside>

      <main className="main rf-main">
        <header className="topbar">
          <div><span className="muted">RENTAL MANAGEMENT</span><h1>{page}</h1></div>
          <div className="top-actions">
            <span>{new Date().toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}</span>
            <button className="secondary-button" onClick={loadData}>↻ Refresh</button>
          </div>
        </header>

        {(notice || error) && <div className={`alert ${error ? "alert-error" : "alert-success"}`}>
          <span>{error || notice}</span><button onClick={() => { setNotice(""); setError(""); }}>×</button>
        </div>}

        {loading && <p className="muted">Loading records…</p>}

        {page === "Dashboard" && <>
          <div className="stats">
            <Stat label="Properties" value={properties.length} />
            <Stat label="Total rooms" value={rooms.length} />
            <Stat label="Active tenants" value={activeTenants.length} />
            <Stat label="Vacant rooms" value={vacantRooms.length} />
            <Stat label="Monthly rent potential" value={money(rentPotential, settings.currency)} />
            <Stat label="Outstanding bills" value={money(outstanding, settings.currency)} />
            <Stat label="Payments recorded" value={money(collected, settings.currency)} />
            <Stat label="Bills awaiting verification" value={bills.filter(b => b.status === "DRAFT").length} />
          </div>
          <div className="content-grid">
            <Panel title="Recent bills" action={<button className="secondary-button" onClick={() => setPage("Billing")}>View all</button>}>
              {bills.length === 0 ? <p className="empty-state">No bills yet. Create a bill from the Billing page.</p> :
                <div className="table-wrap"><table><thead><tr><th>Bill</th><th>Tenant</th><th>Total</th><th>Status</th></tr></thead>
                  <tbody>{bills.slice(0, 6).map(b => <tr key={b.id}><td>{b.billNumber}</td><td>{b.tenantName}</td><td>{money(b.total, settings.currency)}</td><td><Status value={b.status} /></td></tr>)}</tbody>
                </table></div>}
            </Panel>
            <Panel title="Vacant rooms">
              {vacantRooms.length === 0 ? <p className="empty-state">All rooms are occupied.</p> :
                vacantRooms.slice(0, 8).map(r => <div className="list-row" key={r.id}><div><strong>{r.property?.name || "Property"} · {r.roomNumber}</strong><small>{money(r.monthlyRent, settings.currency)} / month</small></div><Status value="VACANT" /></div>)}
            </Panel>
          </div>
        </>}

        {page === "Properties" && <>
          <Panel title="Add property">
            <form onSubmit={createProperty} className="rf-form">
              <Field label="Property name"><input required value={propertyForm.name} onChange={e => setPropertyForm({ ...propertyForm, name: e.target.value })} /></Field>
              <Field label="Address"><input value={propertyForm.address} onChange={e => setPropertyForm({ ...propertyForm, address: e.target.value })} /></Field>
              <Field label="Notes"><input value={propertyForm.notes} onChange={e => setPropertyForm({ ...propertyForm, notes: e.target.value })} /></Field>
              <button type="submit">Add property</button>
            </form>
          </Panel>
          <Panel title={`Properties (${properties.length})`}>
            {properties.length === 0 ? <p className="empty-state">Add your first property above.</p> :
              <div className="cards-grid">{properties.map(p => <article className="item-card" key={p.id}>
                <h3>{p.name}</h3><p>{p.address || "No address added"}</p>
                <small>{rooms.filter(r => r.propertyId === p.id).length} rooms · {tenants.filter(t => t.propertyId === p.id && t.status === "ACTIVE").length} active tenants</small>
              </article>)}</div>}
          </Panel>
        </>}

        {page === "Rooms" && <>
          <Panel title="Register a room">
            <form onSubmit={createRoom} className="rf-form">
              <Field label="Property"><select required value={roomForm.propertyId} onChange={e => setRoomForm({ ...roomForm, propertyId: e.target.value })}><option value="">Select property</option>{properties.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
              <Field label="Room number"><input required value={roomForm.roomNumber} onChange={e => setRoomForm({ ...roomForm, roomNumber: e.target.value })} /></Field>
              <Field label="Monthly rent"><input required type="number" min="0" step="0.01" value={roomForm.monthlyRent} onChange={e => setRoomForm({ ...roomForm, monthlyRent: e.target.value })} /></Field>
              <Field label="Electricity rate / unit"><input required type="number" min="0" step="0.01" value={roomForm.electricityRate} onChange={e => setRoomForm({ ...roomForm, electricityRate: e.target.value })} /></Field>
              <Field label="Initial meter reading"><input type="number" min="0" step="0.01" value={roomForm.lastMeterReading} onChange={e => setRoomForm({ ...roomForm, lastMeterReading: e.target.value })} /></Field>
              <Field label="Notes"><input value={roomForm.notes} onChange={e => setRoomForm({ ...roomForm, notes: e.target.value })} /></Field>
              <button type="submit" disabled={!properties.length}>Add room</button>
            </form>
          </Panel>
          <Panel title={`Rooms (${rooms.length})`}>
            <div className="table-wrap"><table><thead><tr><th>Property</th><th>Room</th><th>Rent</th><th>Rate/unit</th><th>Latest reading</th><th>Occupancy</th><th>Tenant</th></tr></thead>
              <tbody>{rooms.map(r => <tr key={r.id}><td>{r.property?.name}</td><td>{r.roomNumber}</td><td>{money(r.monthlyRent, settings.currency)}</td><td>{money(r.electricityRate, settings.currency)}</td><td>{r.lastMeterReading}</td><td><Status value={r.occupied ? "OCCUPIED" : "VACANT"} /></td><td>{r.tenant?.name || "—"}</td></tr>)}</tbody>
            </table></div>
          </Panel>
        </>}

        {page === "Tenants" && <>
          <Panel title="Register tenant">
            <form onSubmit={createTenant} className="rf-form">
              <Field label="Full name"><input required value={tenantForm.name} onChange={e => setTenantForm({ ...tenantForm, name: e.target.value })} /></Field>
              <Field label="Mobile number"><input required value={tenantForm.phone} onChange={e => setTenantForm({ ...tenantForm, phone: e.target.value })} /></Field>
              <Field label="Email (optional)"><input type="email" value={tenantForm.email} onChange={e => setTenantForm({ ...tenantForm, email: e.target.value })} /></Field>
              <Field label="Available room"><select required value={tenantForm.roomId} onChange={e => setTenantForm({ ...tenantForm, roomId: e.target.value })}><option value="">Select vacant room</option>{vacantRooms.map(r => <option key={r.id} value={r.id}>{r.property?.name} · {r.roomNumber} · {money(r.monthlyRent, settings.currency)}</option>)}</select></Field>
              <Field label="Move-in date"><input type="date" value={tenantForm.moveInDate} onChange={e => setTenantForm({ ...tenantForm, moveInDate: e.target.value })} /></Field>
              <Field label="Notes"><input value={tenantForm.notes} onChange={e => setTenantForm({ ...tenantForm, notes: e.target.value })} /></Field>
              <button type="submit" disabled={!vacantRooms.length}>Register tenant</button>
            </form>
          </Panel>
          <Panel title={`Tenant register (${tenants.length})`}>
            <div className="table-wrap"><table><thead><tr><th>Tenant</th><th>Phone</th><th>Property / room</th><th>Move-in</th><th>Status</th><th>Action</th></tr></thead>
              <tbody>{tenants.map(t => <tr key={t.id}><td><strong>{t.name}</strong><small>{t.email}</small></td><td>{t.phone}</td><td>{t.property?.name} / {t.room?.roomNumber}</td><td>{t.moveInDate}</td><td><Status value={t.status} /></td><td>
                <button className="secondary-button" onClick={() => act(() => request(`/tenants/${t.id}/status`, { method: "PATCH", body: JSON.stringify({ status: t.status === "ACTIVE" ? "VACATED" : "ACTIVE" }) }), t.status === "ACTIVE" ? "Tenant vacated." : "Tenant reactivated.")}>{t.status === "ACTIVE" ? "Vacate" : "Reactivate"}</button>
              </td></tr>)}</tbody>
            </table></div>
          </Panel>
        </>}

        {page === "Billing" && <>
          <Panel title="Create bill draft">
            <form onSubmit={createBill} className="rf-form">
              <Field label="Active tenant"><select required value={billForm.tenantId} onChange={e => setBillForm({ ...billForm, tenantId: e.target.value, currentReading: "" })}><option value="">Select tenant</option>{activeTenants.map(t => <option key={t.id} value={t.id}>{t.name} · {t.room?.roomNumber}</option>)}</select></Field>
              <Field label="Billing month"><input required type="month" value={billForm.billingMonth} onChange={e => setBillForm({ ...billForm, billingMonth: e.target.value })} /></Field>
              <Field label="Previous reading (latest verified)"><input readOnly value={selectedRoom ? previousReading : ""} /></Field>
              <Field label="Current meter reading"><input required type="number" min={previousReading} step="0.01" value={billForm.currentReading} onChange={e => setBillForm({ ...billForm, currentReading: e.target.value })} /></Field>
              <Field label="Extra charges"><input type="number" min="0" step="0.01" value={billForm.extraCharges} onChange={e => setBillForm({ ...billForm, extraCharges: e.target.value })} /></Field>
              <Field label="Discount"><input type="number" min="0" step="0.01" value={billForm.discount} onChange={e => setBillForm({ ...billForm, discount: e.target.value })} /></Field>
              <Field label="Bill notes"><input value={billForm.notes} onChange={e => setBillForm({ ...billForm, notes: e.target.value })} /></Field>
              <div className="bill-preview">
                <h3>Bill preview</h3>
                <div className="bill-line"><span>Room rent</span><strong>{money(rent, settings.currency)}</strong></div>
                <div className="bill-line"><span>Units consumed</span><strong>{units}</strong></div>
                <div className="bill-line"><span>Electricity ({money(rate, settings.currency)} / unit)</span><strong>{money(electricity, settings.currency)}</strong></div>
                <div className="bill-line"><span>Extras</span><strong>{money(extras, settings.currency)}</strong></div>
                <div className="bill-line"><span>Discount</span><strong>−{money(discount, settings.currency)}</strong></div>
                <div className="bill-total"><span>Total</span><strong>{money(total, settings.currency)}</strong></div>
              </div>
              <button type="submit" disabled={!selectedTenant || !billForm.currentReading}>Create draft bill</button>
            </form>
          </Panel>
          <Panel title="Bill register" action={<button className="secondary-button" onClick={exportBillsCsv}>Export CSV</button>}>
            <input className="search-input" placeholder="Search bill, tenant, room or status…" value={search} onChange={e => setSearch(e.target.value)} />
            <div className="table-wrap"><table><thead><tr><th>Bill</th><th>Month</th><th>Tenant / room</th><th>Total</th><th>Paid</th><th>Balance</th><th>Status</th><th>Actions</th></tr></thead>
              <tbody>{filteredBills.map(b => <tr key={b.id}>
                <td>{b.billNumber}</td><td>{b.billingMonth}</td><td>{b.tenantName}<small>Room {b.roomNumber}</small></td>
                <td>{money(b.total, settings.currency)}</td><td>{money(b.amountPaid, settings.currency)}</td><td>{money(b.balance, settings.currency)}</td><td><Status value={b.status} /></td>
                <td className="action-cell">
                  {b.status === "DRAFT" && <button onClick={() => act(() => request(`/bills/${b.id}/verify`, { method: "PATCH" }), "Bill verified. Meter reading updated.")}>Verify</button>}
                  {["VERIFIED", "PARTIALLY_PAID"].includes(b.status) && <button className="secondary-button" onClick={() => act(() => request(`/bills/${b.id}/sent`, { method: "PATCH", body: JSON.stringify({ channel: "MANUAL" }) }), "Bill marked as sent (record only).")}>Mark sent</button>}
                  <button className="secondary-button" onClick={() => printBill(b)}>Print / PDF</button>
                </td>
              </tr>)}</tbody>
            </table></div>
            <p className="muted small">“Mark sent” records the status only; it does not send an SMS or WhatsApp message.</p>
          </Panel>
        </>}

        {page === "Payments" && <>
          <Panel title="Record payment">
            <form onSubmit={recordPayment} className="rf-form">
              <Field label="Bill with balance"><select required value={paymentForm.billId} onChange={e => {
                const b = bills.find(item => item.id === e.target.value);
                setPaymentForm({ ...paymentForm, billId: e.target.value, amount: b ? String(b.balance) : "" });
              }}><option value="">Select bill</option>{bills.filter(b => b.status !== "DRAFT" && b.balance > 0).map(b => <option key={b.id} value={b.id}>{b.billNumber} · {b.tenantName} · Due {money(b.balance, settings.currency)}</option>)}</select></Field>
              <Field label="Amount received"><input required type="number" min="0.01" step="0.01" value={paymentForm.amount} onChange={e => setPaymentForm({ ...paymentForm, amount: e.target.value })} /></Field>
              <Field label="Payment method"><select value={paymentForm.method} onChange={e => setPaymentForm({ ...paymentForm, method: e.target.value })}><option value="CASH">Cash</option><option value="UPI">UPI</option><option value="BANK_TRANSFER">Bank transfer</option><option value="CHEQUE">Cheque</option><option value="OTHER">Other</option></select></Field>
              <Field label="Transaction reference"><input value={paymentForm.reference} onChange={e => setPaymentForm({ ...paymentForm, reference: e.target.value })} /></Field>
              <Field label="Notes"><input value={paymentForm.notes} onChange={e => setPaymentForm({ ...paymentForm, notes: e.target.value })} /></Field>
              <button type="submit" disabled={!paymentForm.billId}>Save payment</button>
            </form>
          </Panel>
          <Panel title="Payment history">
            <div className="table-wrap"><table><thead><tr><th>Date</th><th>Bill</th><th>Tenant</th><th>Method</th><th>Reference</th><th>Amount</th></tr></thead>
              <tbody>{payments.map(p => <tr key={p.id}><td>{String(p.paidAt).slice(0, 10)}</td><td>{p.billNumber}</td><td>{p.tenantName}</td><td>{p.method}</td><td>{p.reference || "—"}</td><td>{money(p.amount, settings.currency)}</td></tr>)}</tbody>
            </table></div>
          </Panel>
        </>}

        {page === "Expenses" && <>
          <Panel title="Record property expense">
            <form onSubmit={createExpense} className="rf-form">
              <Field label="Category"><select value={expenseForm.category} onChange={e => setExpenseForm({ ...expenseForm, category: e.target.value })}>{["Maintenance", "Repairs", "Water", "Electricity", "Cleaning", "Tax", "Insurance", "Supplies", "Other"].map(c => <option key={c}>{c}</option>)}</select></Field>
              <Field label="Description"><input required value={expenseForm.description} onChange={e => setExpenseForm({ ...expenseForm, description: e.target.value })} /></Field>
              <Field label="Amount"><input required type="number" min="0.01" step="0.01" value={expenseForm.amount} onChange={e => setExpenseForm({ ...expenseForm, amount: e.target.value })} /></Field>
              <Field label="Date"><input required type="date" value={expenseForm.date} onChange={e => setExpenseForm({ ...expenseForm, date: e.target.value })} /></Field>
              <Field label="Property (optional)"><select value={expenseForm.propertyId} onChange={e => setExpenseForm({ ...expenseForm, propertyId: e.target.value })}><option value="">All / general expense</option>{properties.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
              <Field label="Payment method"><select value={expenseForm.paymentMethod} onChange={e => setExpenseForm({ ...expenseForm, paymentMethod: e.target.value })}><option value="CASH">Cash</option><option value="UPI">UPI</option><option value="BANK_TRANSFER">Bank transfer</option><option value="OTHER">Other</option></select></Field>
              <Field label="Receipt reference"><input value={expenseForm.receiptReference} onChange={e => setExpenseForm({ ...expenseForm, receiptReference: e.target.value })} /></Field>
              <Field label="Notes"><input value={expenseForm.notes} onChange={e => setExpenseForm({ ...expenseForm, notes: e.target.value })} /></Field>
              <button type="submit">Save expense</button>
            </form>
          </Panel>
          <Panel title="Expense register">
            <div className="table-wrap"><table><thead><tr><th>Date</th><th>Category</th><th>Description</th><th>Property</th><th>Amount</th><th>Action</th></tr></thead>
              <tbody>{expenses.map(e => <tr key={e.id}><td>{e.date}</td><td>{e.category}</td><td>{e.description}</td><td>{properties.find(p => p.id === e.propertyId)?.name || "General"}</td><td>{money(e.amount, settings.currency)}</td><td><button className="secondary-button" onClick={() => {
                if (window.confirm("Delete this expense record?")) act(() => request(`/expenses/${e.id}`, { method: "DELETE" }), "Expense deleted.");
              }}>Delete</button></td></tr>)}</tbody>
            </table></div>
          </Panel>
        </>}

        {page === "Reports" && <>
          <Panel title="Monthly financial report" action={<div className="inline-controls"><input type="month" value={month} onChange={e => setMonth(e.target.value)} /><button className="secondary-button" onClick={loadReport}>Refresh report</button></div>}>
            {report && <>
              <div className="stats">
                <Stat label="Bills issued" value={report.billsIssued} />
                <Stat label="Billed total (non-draft)" value={money(report.billedTotal, settings.currency)} />
                <Stat label="Payments received this month" value={money(report.collected, settings.currency)} />
                <Stat label="Expenses this month" value={money(report.expensesTotal, settings.currency)} />
                <Stat label="Outstanding balance" value={money(report.outstanding, settings.currency)} />
                <Stat label="Net cash flow this month" value={money(report.netCashFlow, settings.currency)} />
                <Stat label="Occupied rooms" value={report.occupiedRooms} />
                <Stat label="Vacant rooms" value={report.vacantRooms} />
              </div>
              <p className="muted small">Cash flow = payments recorded during the selected month minus expenses dated during that month. Outstanding includes unpaid balances on all non-draft bills.</p>
              <button onClick={() => downloadFile(`rentflow-report-${month}.json`, JSON.stringify(report, null, 2))}>Export report JSON</button>
            </>}
          </Panel>
        </>}

        {page === "Settings" && <>
          <Panel title="Landlord and billing settings">
            <form className="rf-form" onSubmit={e => {
              e.preventDefault();
              act(() => request("/settings", { method: "PATCH", body: JSON.stringify(settings) }), "Settings saved.");
            }}>
              <Field label="Landlord / business name"><input value={settings.landlordName || ""} onChange={e => setSettings({ ...settings, landlordName: e.target.value })} /></Field>
              <Field label="Phone number"><input value={settings.landlordPhone || ""} onChange={e => setSettings({ ...settings, landlordPhone: e.target.value })} /></Field>
              <Field label="Business address"><textarea value={settings.landlordAddress || ""} onChange={e => setSettings({ ...settings, landlordAddress: e.target.value })} /></Field>
              <Field label="Currency code"><select value={settings.currency || "INR"} onChange={e => setSettings({ ...settings, currency: e.target.value })}><option value="INR">INR — Indian rupee</option><option value="USD">USD — US dollar</option><option value="EUR">EUR — Euro</option><option value="GBP">GBP — British pound</option></select></Field>
              <Field label="Default electricity rate per unit"><input type="number" min="0" step="0.01" value={settings.defaultElectricityRate ?? 8} onChange={e => setSettings({ ...settings, defaultElectricityRate: Number(e.target.value) })} /></Field>
              <Field label="Bill notes"><textarea value={settings.billNotes || ""} onChange={e => setSettings({ ...settings, billNotes: e.target.value })} /></Field>
              <button type="submit">Save settings</button>
            </form>
          </Panel>
        </>}

        {page === "Backups" && <>
          <Panel title="Data backup">
            <p>Download a JSON copy of your properties, rooms, tenants, bills, payments, expenses, settings and audit history.</p>
            <button onClick={backup}>Download backup</button>
          </Panel>
          <Panel title="Restore backup">
            <p className="muted">Restoring replaces the current dataset. Download a fresh backup first and only restore a trusted RentFlow backup file.</p>
            <Field label="Choose a RentFlow backup JSON file"><input type="file" accept=".json,application/json" onChange={e => restoreBackup(e.target.files?.[0])} /></Field>
          </Panel>
        </>}

        {page === "Audit Log" && <>
          <Panel title="Recent activity" action={<button className="secondary-button" onClick={loadAudit}>Refresh</button>}>
            <div className="table-wrap"><table><thead><tr><th>Time</th><th>Action</th><th>Entity</th><th>Record ID</th></tr></thead>
              <tbody>{audit.map(a => <tr key={a.id}><td>{new Date(a.createdAt).toLocaleString("en-IN")}</td><td>{a.action}</td><td>{a.entity}</td><td>{a.entityId}</td></tr>)}</tbody>
            </table></div>
          </Panel>
        </>}

        <footer className="rf-footer">RentFlow · Local development build · Back up your data regularly</footer>
      </main>
    </div>
  );
}
