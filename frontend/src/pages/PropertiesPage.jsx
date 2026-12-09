import { useState } from "react";
import { Building2, Plus, Archive, Eye } from "lucide-react";
import { apiRequest } from "../lib/api";
import { formatMoney } from "../lib/format";
import {
  Card,
  Field,
  StatusBadge,
  EmptyState,
  Drawer,
  Modal,
} from "../components/ui";

export default function PropertiesPage({
  properties,
  currency,
  defaultRate,
  onReload,
  notify,
}) {
  const [form, setForm] = useState({
    name: "",
    code: "",
    address: "",
    city: "",
    defaultElectricityRate: String(defaultRate || 8),
    billingCycleDay: "1",
    dueDaysAfterIssue: "7",
    description: "",
  });
  const [includeArchived, setIncludeArchived] = useState(false);
  const [editing, setEditing] = useState(null);
  const [detail, setDetail] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleCreate(e) {
    e.preventDefault();
    setSubmitting(true);
    try {
      await apiRequest("/properties", {
        method: "POST",
        body: JSON.stringify({
          ...form,
          defaultElectricityRate: Number(form.defaultElectricityRate || 8),
          billingCycleDay: Number(form.billingCycleDay || 1),
          dueDaysAfterIssue: Number(form.dueDaysAfterIssue || 7),
        }),
      });
      setForm({
        name: "",
        code: "",
        address: "",
        city: "",
        defaultElectricityRate: String(defaultRate || 8),
        billingCycleDay: "1",
        dueDaysAfterIssue: "7",
        description: "",
      });
      notify("Property created.");
      await onReload();
    } catch (err) {
      notify(err.message, "error");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleUpdate(e) {
    e.preventDefault();
    try {
      await apiRequest(`/properties/${editing.id}`, {
        method: "PATCH",
        body: JSON.stringify(editing),
      });
      setEditing(null);
      notify("Property updated.");
      await onReload();
    } catch (err) {
      notify(err.message, "error");
    }
  }

  async function toggleArchive(prop) {
    try {
      const nextStatus = prop.status === "ACTIVE" ? "ARCHIVED" : "ACTIVE";
      await apiRequest(`/properties/${prop.id}`, {
        method: "PATCH",
        body: JSON.stringify({ status: nextStatus }),
      });
      notify(nextStatus === "ARCHIVED" ? "Property archived." : "Property restored.");
      await onReload();
    } catch (err) {
      notify(err.message, "error");
    }
  }

  async function openDetail(id) {
    try {
      setDetail(await apiRequest(`/properties/${id}`));
    } catch (err) {
      notify(err.message, "error");
    }
  }

  const visible = includeArchived
    ? properties
    : properties.filter((p) => p.status !== "ARCHIVED");

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      <Card title="Register Property" subtitle="Add a building or rental property">
        <form onSubmit={handleCreate} className="rf-form-grid">
          <Field label="Property Name">
            <input
              className="rf-input"
              required
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="e.g., Sunrise Residency"
            />
          </Field>
          <Field label="Property Code">
            <input
              className="rf-input"
              value={form.code}
              onChange={(e) => setForm({ ...form, code: e.target.value })}
              placeholder="e.g., SUN-01"
            />
          </Field>
          <Field label="Address">
            <input
              className="rf-input"
              value={form.address}
              onChange={(e) => setForm({ ...form, address: e.target.value })}
            />
          </Field>
          <Field label="City">
            <input
              className="rf-input"
              value={form.city}
              onChange={(e) => setForm({ ...form, city: e.target.value })}
            />
          </Field>
          <Field label="Default Electricity Rate / Unit">
            <input
              className="rf-input"
              type="number"
              min="0"
              step="0.01"
              value={form.defaultElectricityRate}
              onChange={(e) =>
                setForm({ ...form, defaultElectricityRate: e.target.value })
              }
            />
          </Field>
          <Field label="Due Days After Issue">
            <input
              className="rf-input"
              type="number"
              min="1"
              max="60"
              value={form.dueDaysAfterIssue}
              onChange={(e) =>
                setForm({ ...form, dueDaysAfterIssue: e.target.value })
              }
            />
          </Field>
          <Field label="Description / Notes">
            <input
              className="rf-input"
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
            />
          </Field>
          <div className="rf-form-actions">
            <button
              type="submit"
              className="rf-btn rf-btn-primary"
              disabled={submitting}
            >
              <Plus size={15} />
              Add Property
            </button>
          </div>
        </form>
      </Card>

      <Card
        title={`Properties (${visible.length})`}
        action={
          <label className="rf-inline" style={{ fontSize: 12.5, cursor: "pointer" }}>
            <input
              type="checkbox"
              checked={includeArchived}
              onChange={(e) => setIncludeArchived(e.target.checked)}
            />
            Show archived
          </label>
        }
      >
        {visible.length === 0 ? (
          <EmptyState
            icon={Building2}
            title="No properties registered"
            description="Create your first property above to start adding rooms and tenants."
          />
        ) : (
          <div className="rf-table-wrap">
            <table className="rf-table">
              <thead>
                <tr>
                  <th>Property</th>
                  <th>Rooms</th>
                  <th>Occupancy</th>
                  <th className="right">Expected Rent</th>
                  <th className="right">Collected</th>
                  <th className="right">Expenses</th>
                  <th>Status</th>
                  <th className="right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((p) => (
                  <tr key={p.id}>
                    <td>
                      <div style={{ fontWeight: 600 }}>{p.name}</div>
                      <small style={{ color: "var(--text-muted)" }}>
                        {[p.code, p.address, p.city].filter(Boolean).join(" · ") || "No address"}
                      </small>
                    </td>
                    <td className="tabular-nums">{p.roomCount}</td>
                    <td className="tabular-nums">
                      {p.occupiedCount} occupied · {p.vacantCount} vacant
                    </td>
                    <td className="right tabular-nums">
                      {formatMoney(p.expectedMonthlyRent, currency)}
                    </td>
                    <td className="right tabular-nums">
                      {formatMoney(p.collectedTotal, currency)}
                    </td>
                    <td className="right tabular-nums">
                      {formatMoney(p.expenseTotal, currency)}
                    </td>
                    <td>
                      <StatusBadge value={p.status} />
                    </td>
                    <td className="right">
                      <div className="rf-inline" style={{ justifyContent: "flex-end" }}>
                        <button
                          type="button"
                          className="rf-btn rf-btn-secondary rf-btn-sm"
                          onClick={() => openDetail(p.id)}
                        >
                          <Eye size={13} /> View
                        </button>
                        <button
                          type="button"
                          className="rf-btn rf-btn-secondary rf-btn-sm"
                          onClick={() =>
                            setEditing({
                              id: p.id,
                              name: p.name,
                              code: p.code,
                              address: p.address,
                              city: p.city,
                              defaultElectricityRate: p.defaultElectricityRate,
                              dueDaysAfterIssue: p.dueDaysAfterIssue,
                              description: p.description,
                            })
                          }
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          className="rf-btn rf-btn-ghost rf-btn-sm"
                          onClick={() => toggleArchive(p)}
                        >
                          <Archive size={13} />
                          {p.status === "ACTIVE" ? "Archive" : "Restore"}
                        </button>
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
        open={Boolean(editing)}
        title="Edit Property"
        onClose={() => setEditing(null)}
      >
        {editing && (
          <form onSubmit={handleUpdate} className="rf-form-grid">
            <Field label="Property Name">
              <input
                className="rf-input"
                required
                value={editing.name}
                onChange={(e) => setEditing({ ...editing, name: e.target.value })}
              />
            </Field>
            <Field label="Code">
              <input
                className="rf-input"
                value={editing.code || ""}
                onChange={(e) => setEditing({ ...editing, code: e.target.value })}
              />
            </Field>
            <Field label="Address">
              <input
                className="rf-input"
                value={editing.address || ""}
                onChange={(e) => setEditing({ ...editing, address: e.target.value })}
              />
            </Field>
            <Field label="City">
              <input
                className="rf-input"
                value={editing.city || ""}
                onChange={(e) => setEditing({ ...editing, city: e.target.value })}
              />
            </Field>
            <Field label="Default Electricity Rate">
              <input
                className="rf-input"
                type="number"
                min="0"
                step="0.01"
                value={editing.defaultElectricityRate}
                onChange={(e) =>
                  setEditing({
                    ...editing,
                    defaultElectricityRate: Number(e.target.value),
                  })
                }
              />
            </Field>
            <Field label="Due Days">
              <input
                className="rf-input"
                type="number"
                min="1"
                max="60"
                value={editing.dueDaysAfterIssue}
                onChange={(e) =>
                  setEditing({
                    ...editing,
                    dueDaysAfterIssue: Number(e.target.value),
                  })
                }
              />
            </Field>
            <div className="rf-form-actions">
              <button type="submit" className="rf-btn rf-btn-primary">
                Save Changes
              </button>
            </div>
          </form>
        )}
      </Modal>

      <Drawer
        open={Boolean(detail)}
        title={detail?.name}
        subtitle={detail?.address || detail?.city || "Property Overview"}
        onClose={() => setDetail(null)}
      >
        {detail && (
          <>
            <div className="rf-kv">
              <div className="rf-kv-item">
                <small>Rooms</small>
                <strong>
                  {detail.summary.occupiedRooms} / {detail.summary.totalRooms} occupied
                </strong>
              </div>
              <div className="rf-kv-item">
                <small>Billed</small>
                <strong>{formatMoney(detail.summary.billedTotal, currency)}</strong>
              </div>
              <div className="rf-kv-item">
                <small>Collected</small>
                <strong>{formatMoney(detail.summary.collectedTotal, currency)}</strong>
              </div>
              <div className="rf-kv-item">
                <small>Outstanding</small>
                <strong>{formatMoney(detail.summary.outstandingTotal, currency)}</strong>
              </div>
            </div>

            <div>
              <h4 style={{ margin: "0 0 8px" }}>Rooms ({detail.rooms.length})</h4>
              <table className="rf-table">
                <thead>
                  <tr>
                    <th>Room</th>
                    <th>Status</th>
                    <th>Tenant</th>
                    <th className="right">Rent</th>
                  </tr>
                </thead>
                <tbody>
                  {detail.rooms.map((r) => (
                    <tr key={r.id}>
                      <td>{r.roomNumber}</td>
                      <td>
                        <StatusBadge value={r.status} />
                      </td>
                      <td>{r.tenant?.fullName || "—"}</td>
                      <td className="right tabular-nums">
                        {formatMoney(r.monthlyRent, currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Drawer>
    </div>
  );
}
