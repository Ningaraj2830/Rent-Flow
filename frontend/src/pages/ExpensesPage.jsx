import { useEffect, useState } from "react";
import { TrendingDown, Plus, Trash2 } from "lucide-react";
import { apiRequest } from "../lib/api";
import { formatMoney, getTodayStr } from "../lib/format";
import { Card, Field, EmptyState } from "../components/ui";

const CATEGORIES = [
  "Maintenance",
  "Repairs",
  "Water",
  "Electricity",
  "Cleaning",
  "Tax",
  "Insurance",
  "Supplies",
  "Other",
];

export default function ExpensesPage({ properties, currency, notify }) {
  const [expenses, setExpenses] = useState([]);
  const [monthFilter, setMonthFilter] = useState("");
  const [propFilter, setPropFilter] = useState("");
  const [form, setForm] = useState({
    category: "Maintenance",
    description: "",
    amount: "",
    expenseDate: getTodayStr(),
    propertyId: "",
    paymentMethod: "CASH",
    receiptReference: "",
    notes: "",
  });

  async function refresh() {
    try {
      const params = new URLSearchParams();
      if (monthFilter) params.set("month", monthFilter);
      if (propFilter) params.set("propertyId", propFilter);
      const data = await apiRequest(`/expenses?${params.toString()}`);
      setExpenses(data);
    } catch (err) {
      notify(err.message, "error");
    }
  }

  useEffect(() => {
    let active = true;
    const params = new URLSearchParams();
    if (monthFilter) params.set("month", monthFilter);
    if (propFilter) params.set("propertyId", propFilter);
    apiRequest(`/expenses?${params.toString()}`)
      .then((d) => {
        if (active) setExpenses(d);
      })
      .catch((err) => {
        if (active) notify(err.message, "error");
      });
    return () => {
      active = false;
    };
  }, [monthFilter, propFilter, notify]);

  async function handleCreate(e) {
    e.preventDefault();
    try {
      await apiRequest("/expenses", {
        method: "POST",
        body: JSON.stringify({ ...form, amount: Number(form.amount) }),
      });
      setForm({
        category: "Maintenance",
        description: "",
        amount: "",
        expenseDate: getTodayStr(),
        propertyId: "",
        paymentMethod: "CASH",
        receiptReference: "",
        notes: "",
      });
      notify("Expense recorded.");
      await refresh();
    } catch (err) {
      notify(err.message, "error");
    }
  }

  async function handleDelete(id) {
    try {
      await apiRequest(`/expenses/${id}`, { method: "DELETE" });
      notify("Expense deleted.");
      await refresh();
    } catch (err) {
      notify(err.message, "error");
    }
  }

  const total = expenses.reduce((s, e) => s + Number(e.amount || 0), 0);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      <Card title="Record Expense">
        <form onSubmit={handleCreate} className="rf-form-grid">
          <Field label="Category">
            <select
              className="rf-select"
              value={form.category}
              onChange={(e) => setForm({ ...form, category: e.target.value })}
            >
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Description">
            <input
              className="rf-input"
              required
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
            />
          </Field>
          <Field label="Amount">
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
          <Field label="Expense Date">
            <input
              className="rf-input"
              type="date"
              required
              value={form.expenseDate}
              onChange={(e) =>
                setForm({ ...form, expenseDate: e.target.value })
              }
            />
          </Field>
          <Field label="Property (Optional)">
            <select
              className="rf-select"
              value={form.propertyId}
              onChange={(e) => setForm({ ...form, propertyId: e.target.value })}
            >
              <option value="">General / All properties</option>
              {properties.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Payment Method">
            <select
              className="rf-select"
              value={form.paymentMethod}
              onChange={(e) =>
                setForm({ ...form, paymentMethod: e.target.value })
              }
            >
              <option value="CASH">Cash</option>
              <option value="UPI">UPI</option>
              <option value="BANK_TRANSFER">Bank Transfer</option>
              <option value="OTHER">Other</option>
            </select>
          </Field>
          <Field label="Receipt / Invoice Ref">
            <input
              className="rf-input"
              value={form.receiptReference}
              onChange={(e) =>
                setForm({ ...form, receiptReference: e.target.value })
              }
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
            <button type="submit" className="rf-btn rf-btn-primary">
              <Plus size={15} /> Save Expense
            </button>
          </div>
        </form>
      </Card>

      <Card
        title={`Expense Register (${expenses.length}) · Total ${formatMoney(total, currency)}`}
        action={
          <div className="rf-inline">
            <input
              type="month"
              className="rf-input"
              style={{ width: 160 }}
              value={monthFilter}
              onChange={(e) => setMonthFilter(e.target.value)}
            />
            <select
              className="rf-select"
              style={{ width: 180 }}
              value={propFilter}
              onChange={(e) => setPropFilter(e.target.value)}
            >
              <option value="">All properties</option>
              {properties.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
        }
      >
        {expenses.length === 0 ? (
          <EmptyState icon={TrendingDown} title="No expenses recorded" />
        ) : (
          <div className="rf-table-wrap">
            <table className="rf-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Category</th>
                  <th>Description</th>
                  <th>Property</th>
                  <th>Method</th>
                  <th className="right">Amount</th>
                  <th className="right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {expenses.map((e) => (
                  <tr key={e.id}>
                    <td>{e.expenseDate}</td>
                    <td>{e.category}</td>
                    <td>
                      {e.description}
                      {e.receiptReference && (
                        <small style={{ display: "block", color: "var(--text-muted)" }}>
                          Ref: {e.receiptReference}
                        </small>
                      )}
                    </td>
                    <td>{e.propertyName}</td>
                    <td>{e.paymentMethod}</td>
                    <td className="right tabular-nums">
                      <strong>{formatMoney(e.amount, currency)}</strong>
                    </td>
                    <td className="right">
                      <button
                        type="button"
                        className="rf-btn rf-btn-ghost rf-btn-sm"
                        onClick={() => handleDelete(e.id)}
                      >
                        <Trash2 size={14} /> Delete
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
