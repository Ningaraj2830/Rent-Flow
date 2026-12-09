import { useState } from "react";
import { Users, Plus, Eye, Search } from "lucide-react";
import { apiRequest } from "../lib/api";
import { formatMoney, formatDateTime, getTodayStr } from "../lib/format";
import {
  Card,
  Field,
  StatusBadge,
  EmptyState,
  Drawer,
  Modal,
} from "../components/ui";

export default function TenantsPage({
  tenants,
  rooms,
  currency,
  onReload,
  notify,
}) {
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [form, setForm] = useState({
    fullName: "",
    phone: "",
    email: "",
    roomId: "",
    moveInDate: getTodayStr(),
    securityDeposit: "0",
    emergencyContactName: "",
    emergencyContactPhone: "",
    permanentAddress: "",
    whatsappOptIn: true,
    notes: "",
  });
  const [editing, setEditing] = useState(null);
  const [detail, setDetail] = useState(null);

  const vacantRooms = rooms.filter((r) => r.status === "AVAILABLE");

  async function handleCreate(e) {
    e.preventDefault();
    try {
      await apiRequest("/tenants", {
        method: "POST",
        body: JSON.stringify({
          ...form,
          securityDeposit: Number(form.securityDeposit || 0),
        }),
      });
      setForm({
        fullName: "",
        phone: "",
        email: "",
        roomId: "",
        moveInDate: getTodayStr(),
        securityDeposit: "0",
        emergencyContactName: "",
        emergencyContactPhone: "",
        permanentAddress: "",
        whatsappOptIn: true,
        notes: "",
      });
      notify("Tenant registered.");
      await onReload();
    } catch (err) {
      notify(err.message, "error");
    }
  }

  async function handleUpdate(e) {
    e.preventDefault();
    try {
      await apiRequest(`/tenants/${editing.id}`, {
        method: "PATCH",
        body: JSON.stringify(editing),
      });
      setEditing(null);
      notify("Tenant updated.");
      await onReload();
    } catch (err) {
      notify(err.message, "error");
    }
  }

  async function openDetail(id) {
    try {
      setDetail(await apiRequest(`/tenants/${id}`));
    } catch (err) {
      notify(err.message, "error");
    }
  }

  const visible = tenants
    .filter((t) => (statusFilter ? t.status === statusFilter : true))
    .filter((t) => {
      if (!search.trim()) return true;
      const q = search.toLowerCase();
      return `${t.fullName} ${t.phone} ${t.email} ${t.room?.roomNumber || ""} ${t.property?.name || ""}`
        .toLowerCase()
        .includes(q);
    });

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      <Card
        title="Register Tenant"
        subtitle="Create a tenant profile and optionally assign an available room immediately"
      >
        <form onSubmit={handleCreate} className="rf-form-grid">
          <Field label="Full Name">
            <input
              className="rf-input"
              required
              value={form.fullName}
              onChange={(e) => setForm({ ...form, fullName: e.target.value })}
            />
          </Field>
          <Field label="Mobile Number">
            <input
              className="rf-input"
              required
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
              placeholder="+91 98765 43210"
            />
          </Field>
          <Field label="Email">
            <input
              className="rf-input"
              type="email"
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
            />
          </Field>
          <Field label="Assign Room (Optional)">
            <select
              className="rf-select"
              value={form.roomId}
              onChange={(e) => setForm({ ...form, roomId: e.target.value })}
            >
              <option value="">Assign later via Occupancies</option>
              {vacantRooms.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.property?.name} · Room {r.roomNumber} (
                  {formatMoney(r.monthlyRent, currency)})
                </option>
              ))}
            </select>
          </Field>
          {form.roomId && (
            <>
              <Field label="Move-In Date">
                <input
                  className="rf-input"
                  type="date"
                  value={form.moveInDate}
                  onChange={(e) =>
                    setForm({ ...form, moveInDate: e.target.value })
                  }
                />
              </Field>
              <Field label="Security Deposit">
                <input
                  className="rf-input"
                  type="number"
                  min="0"
                  step="0.01"
                  value={form.securityDeposit}
                  onChange={(e) =>
                    setForm({ ...form, securityDeposit: e.target.value })
                  }
                />
              </Field>
            </>
          )}
          <Field label="Emergency Contact Name">
            <input
              className="rf-input"
              value={form.emergencyContactName}
              onChange={(e) =>
                setForm({ ...form, emergencyContactName: e.target.value })
              }
            />
          </Field>
          <Field label="Emergency Contact Phone">
            <input
              className="rf-input"
              value={form.emergencyContactPhone}
              onChange={(e) =>
                setForm({ ...form, emergencyContactPhone: e.target.value })
              }
            />
          </Field>
          <Field label="Permanent Address">
            <input
              className="rf-input"
              value={form.permanentAddress}
              onChange={(e) =>
                setForm({ ...form, permanentAddress: e.target.value })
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
            <label className="rf-inline" style={{ fontSize: 13 }}>
              <input
                type="checkbox"
                checked={form.whatsappOptIn}
                onChange={(e) =>
                  setForm({ ...form, whatsappOptIn: e.target.checked })
                }
              />
              WhatsApp notifications opt-in
            </label>
            <button type="submit" className="rf-btn rf-btn-primary">
              <Plus size={15} /> Register Tenant
            </button>
          </div>
        </form>
      </Card>

      <Card
        title={`Tenants (${visible.length})`}
        action={
          <div className="rf-inline">
            <div style={{ position: "relative" }}>
              <Search
                size={14}
                style={{
                  position: "absolute",
                  left: 10,
                  top: "50%",
                  transform: "translateY(-50%)",
                  color: "var(--text-muted)",
                }}
              />
              <input
                className="rf-input"
                style={{ paddingLeft: 30, width: 220 }}
                placeholder="Search name, phone, room..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <select
              className="rf-select"
              style={{ width: 150 }}
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="">All statuses</option>
              <option value="ACTIVE">Active</option>
              <option value="INACTIVE">Inactive</option>
              <option value="VACATED">Vacated</option>
            </select>
          </div>
        }
      >
        {visible.length === 0 ? (
          <EmptyState
            icon={Users}
            title="No tenants found"
            description="Register a tenant above or adjust your search filter."
          />
        ) : (
          <div className="rf-table-wrap">
            <table className="rf-table">
              <thead>
                <tr>
                  <th>Tenant</th>
                  <th>Phone</th>
                  <th>Current Room</th>
                  <th className="right">Outstanding</th>
                  <th>WhatsApp</th>
                  <th>Status</th>
                  <th className="right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((t) => (
                  <tr key={t.id}>
                    <td>
                      <strong>{t.fullName}</strong>
                      {t.email && (
                        <small style={{ display: "block", color: "var(--text-muted)" }}>
                          {t.email}
                        </small>
                      )}
                    </td>
                    <td className="tabular-nums">{t.phone}</td>
                    <td>
                      {t.room
                        ? `${t.property?.name || ""} · Room ${t.room.roomNumber}`
                        : "Unassigned"}
                    </td>
                    <td className="right tabular-nums">
                      {formatMoney(t.outstandingBalance, currency)}
                    </td>
                    <td>
                      <StatusBadge value={t.whatsappOptIn ? "ACTIVE" : "INACTIVE"} />
                    </td>
                    <td>
                      <StatusBadge value={t.status} />
                    </td>
                    <td className="right">
                      <div className="rf-inline" style={{ justifyContent: "flex-end" }}>
                        <button
                          type="button"
                          className="rf-btn rf-btn-secondary rf-btn-sm"
                          onClick={() => openDetail(t.id)}
                        >
                          <Eye size={13} /> Profile
                        </button>
                        <button
                          type="button"
                          className="rf-btn rf-btn-ghost rf-btn-sm"
                          onClick={() =>
                            setEditing({
                              id: t.id,
                              fullName: t.fullName,
                              phone: t.phone,
                              email: t.email,
                              permanentAddress: t.permanentAddress,
                              emergencyContactName: t.emergencyContactName,
                              emergencyContactPhone: t.emergencyContactPhone,
                              whatsappOptIn: t.whatsappOptIn,
                              notes: t.notes,
                            })
                          }
                        >
                          Edit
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
        title="Edit Tenant"
        onClose={() => setEditing(null)}
      >
        {editing && (
          <form onSubmit={handleUpdate} className="rf-form-grid">
            <Field label="Full Name">
              <input
                className="rf-input"
                required
                value={editing.fullName}
                onChange={(e) =>
                  setEditing({ ...editing, fullName: e.target.value })
                }
              />
            </Field>
            <Field label="Phone">
              <input
                className="rf-input"
                required
                value={editing.phone}
                onChange={(e) =>
                  setEditing({ ...editing, phone: e.target.value })
                }
              />
            </Field>
            <Field label="Email">
              <input
                className="rf-input"
                type="email"
                value={editing.email || ""}
                onChange={(e) =>
                  setEditing({ ...editing, email: e.target.value })
                }
              />
            </Field>
            <Field label="Emergency Contact">
              <input
                className="rf-input"
                value={editing.emergencyContactName || ""}
                onChange={(e) =>
                  setEditing({
                    ...editing,
                    emergencyContactName: e.target.value,
                  })
                }
              />
            </Field>
            <Field label="Emergency Phone">
              <input
                className="rf-input"
                value={editing.emergencyContactPhone || ""}
                onChange={(e) =>
                  setEditing({
                    ...editing,
                    emergencyContactPhone: e.target.value,
                  })
                }
              />
            </Field>
            <Field label="Address">
              <input
                className="rf-input"
                value={editing.permanentAddress || ""}
                onChange={(e) =>
                  setEditing({ ...editing, permanentAddress: e.target.value })
                }
              />
            </Field>
            <div className="rf-form-actions">
              <label className="rf-inline" style={{ fontSize: 13 }}>
                <input
                  type="checkbox"
                  checked={Boolean(editing.whatsappOptIn)}
                  onChange={(e) =>
                    setEditing({ ...editing, whatsappOptIn: e.target.checked })
                  }
                />
                WhatsApp Opt-In
              </label>
              <button type="submit" className="rf-btn rf-btn-primary">
                Save Changes
              </button>
            </div>
          </form>
        )}
      </Modal>

      <Drawer
        open={Boolean(detail)}
        title={detail?.fullName}
        subtitle={`${detail?.phone || ""} ${detail?.email ? "· " + detail.email : ""}`}
        onClose={() => setDetail(null)}
      >
        {detail && (
          <>
            <div className="rf-kv">
              <div className="rf-kv-item">
                <small>Status</small>
                <strong>{detail.status}</strong>
              </div>
              <div className="rf-kv-item">
                <small>Current Room</small>
                <strong>
                  {detail.activeOccupancy
                    ? `${detail.activeOccupancy.propertyName} · ${detail.activeOccupancy.roomNumber}`
                    : "None"}
                </strong>
              </div>
              <div className="rf-kv-item">
                <small>Outstanding Balance</small>
                <strong>{formatMoney(detail.outstandingBalance, currency)}</strong>
              </div>
              <div className="rf-kv-item">
                <small>Emergency Contact</small>
                <strong>
                  {detail.emergencyContactName || "—"} {detail.emergencyContactPhone}
                </strong>
              </div>
            </div>

            <div>
              <h4 style={{ margin: "0 0 8px" }}>Occupancy History</h4>
              <table className="rf-table">
                <thead>
                  <tr>
                    <th>Room</th>
                    <th>Move-In</th>
                    <th>Move-Out</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {detail.occupancies.map((o) => (
                    <tr key={o.id}>
                      <td>
                        {o.propertyName} · {o.roomNumber}
                      </td>
                      <td>{o.moveInDate}</td>
                      <td>{o.moveOutDate || "—"}</td>
                      <td>
                        <StatusBadge value={o.status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div>
              <h4 style={{ margin: "0 0 8px" }}>Bills ({detail.bills.length})</h4>
              <table className="rf-table">
                <thead>
                  <tr>
                    <th>Bill</th>
                    <th>Period</th>
                    <th className="right">Total</th>
                    <th className="right">Balance</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {detail.bills.map((b) => (
                    <tr key={b.id}>
                      <td className="mono">{b.billNumber}</td>
                      <td>{b.billingPeriod}</td>
                      <td className="right tabular-nums">
                        {formatMoney(b.total, currency)}
                      </td>
                      <td className="right tabular-nums">
                        {formatMoney(b.balance, currency)}
                      </td>
                      <td>
                        <StatusBadge value={b.status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div>
              <h4 style={{ margin: "0 0 8px" }}>
                Communication History ({detail.communications.length})
              </h4>
              {detail.communications.length === 0 ? (
                <div style={{ color: "var(--text-muted)", fontSize: 13 }}>
                  No notifications sent yet.
                </div>
              ) : (
                detail.communications.map((c) => (
                  <div
                    key={c.id}
                    style={{
                      borderBottom: "1px solid var(--border)",
                      padding: "8px 0",
                      fontSize: 12.5,
                    }}
                  >
                    <div className="rf-inline" style={{ justifyContent: "space-between" }}>
                      <strong>{c.type}</strong>
                      <StatusBadge value={c.status} />
                    </div>
                    <div style={{ color: "var(--text-muted)" }}>
                      {c.channel} · {formatDateTime(c.sentAt || c.createdAt)}
                    </div>
                  </div>
                ))
              )}
            </div>
          </>
        )}
      </Drawer>
    </div>
  );
}
