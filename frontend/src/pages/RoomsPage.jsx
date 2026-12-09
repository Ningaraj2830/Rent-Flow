import { useState } from "react";
import { DoorOpen, Plus, Eye, IndianRupee } from "lucide-react";
import { apiRequest } from "../lib/api";
import { formatMoney, getTodayStr } from "../lib/format";
import {
  Card,
  Field,
  StatusBadge,
  EmptyState,
  Drawer,
  Modal,
} from "../components/ui";

export default function RoomsPage({
  properties,
  rooms,
  currency,
  defaultRate,
  onReload,
  notify,
}) {
  const [filterProp, setFilterProp] = useState("");
  const [filterStatus, setFilterStatus] = useState("");
  const [form, setForm] = useState({
    propertyId: "",
    roomNumber: "",
    floor: "",
    roomType: "Standard",
    monthlyRent: "",
    electricityRate: String(defaultRate || 8),
    lastMeterReading: "0",
    notes: "",
  });
  const [rentModal, setRentModal] = useState(null);
  const [editModal, setEditModal] = useState(null);
  const [detail, setDetail] = useState(null);

  const activeProps = properties.filter((p) => p.status === "ACTIVE");

  async function handleCreate(e) {
    e.preventDefault();
    try {
      await apiRequest("/rooms", {
        method: "POST",
        body: JSON.stringify({
          ...form,
          monthlyRent: Number(form.monthlyRent),
          electricityRate: Number(form.electricityRate),
          lastMeterReading: Number(form.lastMeterReading || 0),
        }),
      });
      setForm({
        propertyId: form.propertyId,
        roomNumber: "",
        floor: "",
        roomType: "Standard",
        monthlyRent: "",
        electricityRate: String(defaultRate || 8),
        lastMeterReading: "0",
        notes: "",
      });
      notify("Room created.");
      await onReload();
    } catch (err) {
      notify(err.message, "error");
    }
  }

  async function handleChangeRent(e) {
    e.preventDefault();
    try {
      await apiRequest(`/rooms/${rentModal.roomId}/rent`, {
        method: "POST",
        body: JSON.stringify({
          newRent: Number(rentModal.newRent),
          effectiveDate: rentModal.effectiveDate,
          policy: rentModal.policy,
          reason: rentModal.reason,
        }),
      });
      setRentModal(null);
      notify("Rent updated and recorded in rent history.");
      await onReload();
    } catch (err) {
      notify(err.message, "error");
    }
  }

  async function handleUpdateRoom(e) {
    e.preventDefault();
    try {
      await apiRequest(`/rooms/${editModal.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          roomNumber: editModal.roomNumber,
          floor: editModal.floor,
          roomType: editModal.roomType,
          electricityRate: Number(editModal.electricityRate),
          status: editModal.status,
          notes: editModal.notes,
        }),
      });
      setEditModal(null);
      notify("Room updated.");
      await onReload();
    } catch (err) {
      notify(err.message, "error");
    }
  }

  async function openDetail(roomId) {
    try {
      setDetail(await apiRequest(`/rooms/${roomId}`));
    } catch (err) {
      notify(err.message, "error");
    }
  }

  const visible = rooms
    .filter((r) => (filterProp ? r.propertyId === filterProp : true))
    .filter((r) => (filterStatus ? r.status === filterStatus : true));

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      <Card title="Add Room" subtitle="Configure room rent, electricity tariff, and starting meter reading">
        <form onSubmit={handleCreate} className="rf-form-grid">
          <Field label="Property">
            <select
              className="rf-select"
              required
              value={form.propertyId}
              onChange={(e) => setForm({ ...form, propertyId: e.target.value })}
            >
              <option value="">Select property</option>
              {activeProps.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Room Number">
            <input
              className="rf-input"
              required
              value={form.roomNumber}
              onChange={(e) => setForm({ ...form, roomNumber: e.target.value })}
              placeholder="e.g., 101"
            />
          </Field>
          <Field label="Floor">
            <input
              className="rf-input"
              value={form.floor}
              onChange={(e) => setForm({ ...form, floor: e.target.value })}
              placeholder="e.g., 1st"
            />
          </Field>
          <Field label="Monthly Rent">
            <input
              className="rf-input"
              type="number"
              required
              min="0"
              step="0.01"
              value={form.monthlyRent}
              onChange={(e) => setForm({ ...form, monthlyRent: e.target.value })}
            />
          </Field>
          <Field label="Electricity Rate / Unit">
            <input
              className="rf-input"
              type="number"
              required
              min="0"
              step="0.01"
              value={form.electricityRate}
              onChange={(e) =>
                setForm({ ...form, electricityRate: e.target.value })
              }
            />
          </Field>
          <Field label="Initial Meter Reading">
            <input
              className="rf-input"
              type="number"
              min="0"
              step="0.01"
              value={form.lastMeterReading}
              onChange={(e) =>
                setForm({ ...form, lastMeterReading: e.target.value })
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
            <button
              type="submit"
              className="rf-btn rf-btn-primary"
              disabled={!activeProps.length}
            >
              <Plus size={15} /> Add Room
            </button>
          </div>
        </form>
      </Card>

      <Card
        title={`Rooms (${visible.length})`}
        action={
          <div className="rf-inline">
            <select
              className="rf-select"
              style={{ width: 180 }}
              value={filterProp}
              onChange={(e) => setFilterProp(e.target.value)}
            >
              <option value="">All properties</option>
              {activeProps.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <select
              className="rf-select"
              style={{ width: 150 }}
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value)}
            >
              <option value="">All statuses</option>
              <option value="AVAILABLE">Available</option>
              <option value="OCCUPIED">Occupied</option>
              <option value="UNAVAILABLE">Unavailable</option>
            </select>
          </div>
        }
      >
        {visible.length === 0 ? (
          <EmptyState
            icon={DoorOpen}
            title="No rooms found"
            description="Add a room above or clear filters."
          />
        ) : (
          <div className="rf-table-wrap">
            <table className="rf-table">
              <thead>
                <tr>
                  <th>Property</th>
                  <th>Room</th>
                  <th className="right">Monthly Rent</th>
                  <th className="right">Rate / Unit</th>
                  <th className="right">Latest Meter</th>
                  <th>Status</th>
                  <th>Current Tenant</th>
                  <th className="right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((r) => (
                  <tr key={r.id}>
                    <td>{r.property?.name || "—"}</td>
                    <td>
                      <strong>{r.roomNumber}</strong>
                      {r.floor && (
                        <small style={{ display: "block", color: "var(--text-muted)" }}>
                          Floor {r.floor}
                        </small>
                      )}
                    </td>
                    <td className="right tabular-nums">
                      {formatMoney(r.monthlyRent, currency)}
                    </td>
                    <td className="right tabular-nums">
                      {formatMoney(r.electricityRate, currency)}
                    </td>
                    <td className="right tabular-nums">{r.lastMeterReading}</td>
                    <td>
                      <StatusBadge value={r.status} />
                    </td>
                    <td>{r.tenant?.fullName || "—"}</td>
                    <td className="right">
                      <div className="rf-inline" style={{ justifyContent: "flex-end" }}>
                        <button
                          type="button"
                          className="rf-btn rf-btn-secondary rf-btn-sm"
                          onClick={() => openDetail(r.id)}
                        >
                          <Eye size={13} /> History
                        </button>
                        <button
                          type="button"
                          className="rf-btn rf-btn-secondary rf-btn-sm"
                          onClick={() =>
                            setRentModal({
                              roomId: r.id,
                              roomNumber: r.roomNumber,
                              currentRent: r.monthlyRent,
                              newRent: String(r.monthlyRent),
                              effectiveDate: getTodayStr(),
                              policy: "NEXT_FULL_CYCLE",
                              reason: "",
                            })
                          }
                        >
                          <IndianRupee size={13} /> Change Rent
                        </button>
                        <button
                          type="button"
                          className="rf-btn rf-btn-ghost rf-btn-sm"
                          onClick={() =>
                            setEditModal({
                              id: r.id,
                              roomNumber: r.roomNumber,
                              floor: r.floor,
                              roomType: r.roomType,
                              electricityRate: String(r.electricityRate),
                              status: r.status,
                              notes: r.notes,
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
        open={Boolean(rentModal)}
        title={`Change Rent — Room ${rentModal?.roomNumber || ""}`}
        onClose={() => setRentModal(null)}
      >
        {rentModal && (
          <form onSubmit={handleChangeRent} className="rf-form-grid">
            <Field label="Previous Rent">
              <input
                className="rf-input"
                readOnly
                value={formatMoney(rentModal.currentRent, currency)}
              />
            </Field>
            <Field label="New Monthly Rent">
              <input
                className="rf-input"
                type="number"
                required
                min="0"
                step="0.01"
                value={rentModal.newRent}
                onChange={(e) =>
                  setRentModal({ ...rentModal, newRent: e.target.value })
                }
              />
            </Field>
            <Field label="Effective Date">
              <input
                className="rf-input"
                type="date"
                required
                value={rentModal.effectiveDate}
                onChange={(e) =>
                  setRentModal({ ...rentModal, effectiveDate: e.target.value })
                }
              />
            </Field>
            <Field label="Billing Period Policy">
              <select
                className="rf-select"
                value={rentModal.policy}
                onChange={(e) =>
                  setRentModal({ ...rentModal, policy: e.target.value })
                }
              >
                <option value="NEXT_FULL_CYCLE">Apply from next full cycle</option>
                <option value="PRORATE_BY_DAYS">Pro-rate by days in period</option>
                <option value="IMMEDIATE_CURRENT_PERIOD">
                  Apply immediately to current period
                </option>
              </select>
            </Field>
            <Field label="Reason">
              <input
                className="rf-input"
                value={rentModal.reason}
                onChange={(e) =>
                  setRentModal({ ...rentModal, reason: e.target.value })
                }
                placeholder="e.g., Annual revision"
              />
            </Field>
            <div className="rf-form-actions">
              <button type="submit" className="rf-btn rf-btn-primary">
                Save Rent Revision
              </button>
            </div>
          </form>
        )}
      </Modal>

      <Modal
        open={Boolean(editModal)}
        title={`Edit Room ${editModal?.roomNumber || ""}`}
        onClose={() => setEditModal(null)}
      >
        {editModal && (
          <form onSubmit={handleUpdateRoom} className="rf-form-grid">
            <Field label="Room Number">
              <input
                className="rf-input"
                required
                value={editModal.roomNumber}
                onChange={(e) =>
                  setEditModal({ ...editModal, roomNumber: e.target.value })
                }
              />
            </Field>
            <Field label="Floor">
              <input
                className="rf-input"
                value={editModal.floor}
                onChange={(e) =>
                  setEditModal({ ...editModal, floor: e.target.value })
                }
              />
            </Field>
            <Field label="Electricity Rate">
              <input
                className="rf-input"
                type="number"
                min="0"
                step="0.01"
                value={editModal.electricityRate}
                onChange={(e) =>
                  setEditModal({ ...editModal, electricityRate: e.target.value })
                }
              />
            </Field>
            {editModal.status !== "OCCUPIED" && (
              <Field label="Availability Status">
                <select
                  className="rf-select"
                  value={editModal.status}
                  onChange={(e) =>
                    setEditModal({ ...editModal, status: e.target.value })
                  }
                >
                  <option value="AVAILABLE">Available</option>
                  <option value="UNAVAILABLE">Unavailable (Maintenance)</option>
                  <option value="ARCHIVED">Archived</option>
                </select>
              </Field>
            )}
            <Field label="Notes">
              <input
                className="rf-input"
                value={editModal.notes}
                onChange={(e) =>
                  setEditModal({ ...editModal, notes: e.target.value })
                }
              />
            </Field>
            <div className="rf-form-actions">
              <button type="submit" className="rf-btn rf-btn-primary">
                Update Room
              </button>
            </div>
          </form>
        )}
      </Modal>

      <Drawer
        open={Boolean(detail)}
        title={`Room ${detail?.roomNumber || ""}`}
        subtitle={detail?.property?.name || ""}
        onClose={() => setDetail(null)}
      >
        {detail && (
          <>
            <div className="rf-kv">
              <div className="rf-kv-item">
                <small>Monthly Rent</small>
                <strong>{formatMoney(detail.monthlyRent, currency)}</strong>
              </div>
              <div className="rf-kv-item">
                <small>Electricity Rate</small>
                <strong>{formatMoney(detail.electricityRate, currency)} / unit</strong>
              </div>
              <div className="rf-kv-item">
                <small>Latest Meter</small>
                <strong>{detail.lastMeterReading}</strong>
              </div>
              <div className="rf-kv-item">
                <small>Current Tenant</small>
                <strong>{detail.tenant?.fullName || "Vacant"}</strong>
              </div>
            </div>

            <div>
              <h4 style={{ margin: "0 0 8px" }}>Rent History</h4>
              {detail.rentHistory.length === 0 ? (
                <div style={{ color: "var(--text-muted)", fontSize: 13 }}>No rent changes recorded.</div>
              ) : (
                <table className="rf-table">
                  <thead>
                    <tr>
                      <th>Effective</th>
                      <th className="right">Prev</th>
                      <th className="right">New</th>
                      <th>Policy</th>
                    </tr>
                  </thead>
                  <tbody>
                    {detail.rentHistory.map((rh) => (
                      <tr key={rh.id}>
                        <td>{rh.effectiveDate}</td>
                        <td className="right tabular-nums">{formatMoney(rh.previousRent, currency)}</td>
                        <td className="right tabular-nums">{formatMoney(rh.newRent, currency)}</td>
                        <td>{rh.policy}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            <div>
              <h4 style={{ margin: "0 0 8px" }}>Occupancy History</h4>
              {detail.occupancyHistory.length === 0 ? (
                <div style={{ color: "var(--text-muted)", fontSize: 13 }}>No occupancies recorded.</div>
              ) : (
                <table className="rf-table">
                  <thead>
                    <tr>
                      <th>Tenant</th>
                      <th>Move-In</th>
                      <th>Move-Out</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {detail.occupancyHistory.map((o) => (
                      <tr key={o.id}>
                        <td>{o.tenantName}</td>
                        <td>{o.moveInDate}</td>
                        <td>{o.moveOutDate || "—"}</td>
                        <td>
                          <StatusBadge value={o.status} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            <div>
              <h4 style={{ margin: "0 0 8px" }}>Billing History</h4>
              {detail.billingHistory.length === 0 ? (
                <div style={{ color: "var(--text-muted)", fontSize: 13 }}>No bills yet.</div>
              ) : (
                <table className="rf-table">
                  <thead>
                    <tr>
                      <th>Bill</th>
                      <th>Period</th>
                      <th className="right">Total</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {detail.billingHistory.map((b) => (
                      <tr key={b.id}>
                        <td className="mono">{b.billNumber}</td>
                        <td>{b.billingPeriod}</td>
                        <td className="right tabular-nums">{formatMoney(b.total, currency)}</td>
                        <td>
                          <StatusBadge value={b.status} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </>
        )}
      </Drawer>
    </div>
  );
}
