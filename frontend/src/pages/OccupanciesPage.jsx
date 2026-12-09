import { useEffect, useState } from "react";
import { KeyRound, ArrowRightLeft, LogOut, Plus } from "lucide-react";
import { apiRequest } from "../lib/api";
import { formatMoney, getTodayStr } from "../lib/format";
import { Card, Field, StatusBadge, EmptyState, Modal } from "../components/ui";

export default function OccupanciesPage({
  tenants,
  rooms,
  currency,
  onReload,
  notify,
}) {
  const [occupancies, setOccupancies] = useState([]);
  const [statusFilter, setStatusFilter] = useState("ACTIVE");
  const [moveInForm, setMoveInForm] = useState({
    tenantId: "",
    roomId: "",
    moveInDate: getTodayStr(),
    agreedRent: "",
    securityDeposit: "0",
    agreementNotes: "",
  });
  const [moveOutModal, setMoveOutModal] = useState(null);
  const [transferModal, setTransferModal] = useState(null);

  async function loadOccupancies() {
    try {
      const data = await apiRequest("/occupancies");
      setOccupancies(data);
    } catch (err) {
      notify(err.message, "error");
    }
  }

  useEffect(() => {
    let active = true;
    apiRequest("/occupancies")
      .then((d) => {
        if (active) setOccupancies(d);
      })
      .catch((err) => {
        if (active) notify(err.message, "error");
      });
    return () => {
      active = false;
    };
  }, [notify]);

  const vacantRooms = rooms.filter((r) => r.status === "AVAILABLE");
  const eligibleTenants = tenants.filter((t) => t.status !== "ARCHIVED");

  async function handleMoveIn(e) {
    e.preventDefault();
    try {
      await apiRequest("/occupancies", {
        method: "POST",
        body: JSON.stringify({
          ...moveInForm,
          agreedRent:
            moveInForm.agreedRent === "" ? undefined : Number(moveInForm.agreedRent),
          securityDeposit: Number(moveInForm.securityDeposit || 0),
        }),
      });
      setMoveInForm({
        tenantId: "",
        roomId: "",
        moveInDate: getTodayStr(),
        agreedRent: "",
        securityDeposit: "0",
        agreementNotes: "",
      });
      notify("Move-in occupancy created.");
      await Promise.all([loadOccupancies(), onReload()]);
    } catch (err) {
      notify(err.message, "error");
    }
  }

  async function handleMoveOut(e) {
    e.preventDefault();
    try {
      await apiRequest(`/occupancies/${moveOutModal.id}/move-out`, {
        method: "POST",
        body: JSON.stringify({
          moveOutDate: moveOutModal.moveOutDate,
          allowWithBalance: moveOutModal.allowWithBalance,
          notes: moveOutModal.notes,
        }),
      });
      setMoveOutModal(null);
      notify("Tenant moved out and room marked available.");
      await Promise.all([loadOccupancies(), onReload()]);
    } catch (err) {
      notify(err.message, "error");
    }
  }

  async function handleTransfer(e) {
    e.preventDefault();
    try {
      await apiRequest(`/occupancies/${transferModal.id}/transfer`, {
        method: "POST",
        body: JSON.stringify({
          targetRoomId: transferModal.targetRoomId,
          transferDate: transferModal.transferDate,
          agreedRent:
            transferModal.agreedRent === ""
              ? undefined
              : Number(transferModal.agreedRent),
          notes: transferModal.notes,
        }),
      });
      setTransferModal(null);
      notify("Tenant transferred to new room.");
      await Promise.all([loadOccupancies(), onReload()]);
    } catch (err) {
      notify(err.message, "error");
    }
  }

  const visible = occupancies.filter((o) =>
    statusFilter ? o.status === statusFilter : true
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      <Card
        title="New Move-In / Occupancy"
        subtitle="Assign a tenant to an available room without overlapping occupancies"
      >
        <form onSubmit={handleMoveIn} className="rf-form-grid">
          <Field label="Tenant">
            <select
              className="rf-select"
              required
              value={moveInForm.tenantId}
              onChange={(e) =>
                setMoveInForm({ ...moveInForm, tenantId: e.target.value })
              }
            >
              <option value="">Select tenant</option>
              {eligibleTenants.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.fullName} ({t.phone})
                </option>
              ))}
            </select>
          </Field>
          <Field label="Available Room">
            <select
              className="rf-select"
              required
              value={moveInForm.roomId}
              onChange={(e) => {
                const room = vacantRooms.find((r) => r.id === e.target.value);
                setMoveInForm({
                  ...moveInForm,
                  roomId: e.target.value,
                  agreedRent: room ? String(room.monthlyRent) : "",
                });
              }}
            >
              <option value="">Select vacant room</option>
              {vacantRooms.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.property?.name} · Room {r.roomNumber} (
                  {formatMoney(r.monthlyRent, currency)})
                </option>
              ))}
            </select>
          </Field>
          <Field label="Move-In Date">
            <input
              className="rf-input"
              type="date"
              required
              value={moveInForm.moveInDate}
              onChange={(e) =>
                setMoveInForm({ ...moveInForm, moveInDate: e.target.value })
              }
            />
          </Field>
          <Field label="Agreed Monthly Rent">
            <input
              className="rf-input"
              type="number"
              min="0"
              step="0.01"
              value={moveInForm.agreedRent}
              onChange={(e) =>
                setMoveInForm({ ...moveInForm, agreedRent: e.target.value })
              }
            />
          </Field>
          <Field label="Security Deposit">
            <input
              className="rf-input"
              type="number"
              min="0"
              step="0.01"
              value={moveInForm.securityDeposit}
              onChange={(e) =>
                setMoveInForm({ ...moveInForm, securityDeposit: e.target.value })
              }
            />
          </Field>
          <Field label="Agreement Notes">
            <input
              className="rf-input"
              value={moveInForm.agreementNotes}
              onChange={(e) =>
                setMoveInForm({ ...moveInForm, agreementNotes: e.target.value })
              }
            />
          </Field>
          <div className="rf-form-actions">
            <button
              type="submit"
              className="rf-btn rf-btn-primary"
              disabled={!vacantRooms.length || !eligibleTenants.length}
            >
              <Plus size={15} /> Create Occupancy
            </button>
          </div>
        </form>
      </Card>

      <Card
        title={`Occupancies (${visible.length})`}
        action={
          <select
            className="rf-select"
            style={{ width: 170 }}
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="">All statuses</option>
            <option value="ACTIVE">Active</option>
            <option value="ENDED">Ended</option>
            <option value="TRANSFERRED">Transferred</option>
          </select>
        }
      >
        {visible.length === 0 ? (
          <EmptyState
            icon={KeyRound}
            title="No occupancies matching filter"
            description="Assign a tenant to an available room above."
          />
        ) : (
          <div className="rf-table-wrap">
            <table className="rf-table">
              <thead>
                <tr>
                  <th>Tenant</th>
                  <th>Property / Room</th>
                  <th>Move-In</th>
                  <th>Move-Out</th>
                  <th className="right">Agreed Rent</th>
                  <th className="right">Deposit</th>
                  <th>Status</th>
                  <th className="right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((o) => (
                  <tr key={o.id}>
                    <td>
                      <strong>{o.tenantName}</strong>
                      <small style={{ display: "block", color: "var(--text-muted)" }}>
                        {o.tenantPhone}
                      </small>
                    </td>
                    <td>
                      {o.propertyName} · Room {o.roomNumber}
                    </td>
                    <td>{o.moveInDate}</td>
                    <td>{o.moveOutDate || "—"}</td>
                    <td className="right tabular-nums">
                      {formatMoney(o.agreedRent, currency)}
                    </td>
                    <td className="right tabular-nums">
                      {formatMoney(o.securityDeposit, currency)}
                    </td>
                    <td>
                      <StatusBadge value={o.status} />
                    </td>
                    <td className="right">
                      {o.status === "ACTIVE" && (
                        <div className="rf-inline" style={{ justifyContent: "flex-end" }}>
                          <button
                            type="button"
                            className="rf-btn rf-btn-secondary rf-btn-sm"
                            disabled={!vacantRooms.length}
                            onClick={() =>
                              setTransferModal({
                                id: o.id,
                                tenantName: o.tenantName,
                                currentRoom: `${o.propertyName} · ${o.roomNumber}`,
                                targetRoomId: "",
                                transferDate: getTodayStr(),
                                agreedRent: "",
                                notes: "",
                              })
                            }
                          >
                            <ArrowRightLeft size={13} /> Transfer
                          </button>
                          <button
                            type="button"
                            className="rf-btn rf-btn-secondary rf-btn-sm"
                            onClick={() =>
                              setMoveOutModal({
                                id: o.id,
                                tenantName: o.tenantName,
                                moveOutDate: getTodayStr(),
                                allowWithBalance: false,
                                notes: "",
                              })
                            }
                          >
                            <LogOut size={13} /> Move Out
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Modal
        open={Boolean(moveOutModal)}
        title={`Move Out — ${moveOutModal?.tenantName || ""}`}
        onClose={() => setMoveOutModal(null)}
      >
        {moveOutModal && (
          <form onSubmit={handleMoveOut} className="rf-form-grid">
            <Field label="Move-Out Date">
              <input
                className="rf-input"
                type="date"
                required
                value={moveOutModal.moveOutDate}
                onChange={(e) =>
                  setMoveOutModal({ ...moveOutModal, moveOutDate: e.target.value })
                }
              />
            </Field>
            <Field label="Notes">
              <input
                className="rf-input"
                value={moveOutModal.notes}
                onChange={(e) =>
                  setMoveOutModal({ ...moveOutModal, notes: e.target.value })
                }
              />
            </Field>
            <div className="rf-form-actions">
              <label className="rf-inline" style={{ fontSize: 12.5 }}>
                <input
                  type="checkbox"
                  checked={moveOutModal.allowWithBalance}
                  onChange={(e) =>
                    setMoveOutModal({
                      ...moveOutModal,
                      allowWithBalance: e.target.checked,
                    })
                  }
                />
                Allow move-out even if unpaid balance remains (tracks arrears)
              </label>
              <button type="submit" className="rf-btn rf-btn-danger">
                Confirm Move-Out
              </button>
            </div>
          </form>
        )}
      </Modal>

      <Modal
        open={Boolean(transferModal)}
        title={`Transfer Room — ${transferModal?.tenantName || ""}`}
        onClose={() => setTransferModal(null)}
      >
        {transferModal && (
          <form onSubmit={handleTransfer} className="rf-form-grid">
            <Field label="Current Room">
              <input className="rf-input" readOnly value={transferModal.currentRoom} />
            </Field>
            <Field label="Target Available Room">
              <select
                className="rf-select"
                required
                value={transferModal.targetRoomId}
                onChange={(e) => {
                  const room = vacantRooms.find((r) => r.id === e.target.value);
                  setTransferModal({
                    ...transferModal,
                    targetRoomId: e.target.value,
                    agreedRent: room ? String(room.monthlyRent) : "",
                  });
                }}
              >
                <option value="">Select new room</option>
                {vacantRooms.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.property?.name} · Room {r.roomNumber} (
                    {formatMoney(r.monthlyRent, currency)})
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Transfer Date">
              <input
                className="rf-input"
                type="date"
                required
                value={transferModal.transferDate}
                onChange={(e) =>
                  setTransferModal({ ...transferModal, transferDate: e.target.value })
                }
              />
            </Field>
            <Field label="New Agreed Rent">
              <input
                className="rf-input"
                type="number"
                min="0"
                step="0.01"
                value={transferModal.agreedRent}
                onChange={(e) =>
                  setTransferModal({ ...transferModal, agreedRent: e.target.value })
                }
              />
            </Field>
            <Field label="Transfer Notes">
              <input
                className="rf-input"
                value={transferModal.notes}
                onChange={(e) =>
                  setTransferModal({ ...transferModal, notes: e.target.value })
                }
              />
            </Field>
            <div className="rf-form-actions">
              <button type="submit" className="rf-btn rf-btn-primary">
                Complete Transfer
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
