import { useEffect, useState } from "react";
import { MessageSquare, Send, RefreshCw, History } from "lucide-react";
import { apiRequest } from "../lib/api";
import { formatDateTime, formatMoney } from "../lib/format";
import { Card, Field, StatusBadge, EmptyState } from "../components/ui";

export function NotificationsPage({ currency, settings, notify }) {
  const [bills, setBills] = useState([]);
  const [selectedBillId, setSelectedBillId] = useState("");
  const [msgType, setMsgType] = useState("BILL_ISSUED");
  const [preview, setPreview] = useState(null);

  useEffect(() => {
    let active = true;
    apiRequest("/bills")
      .then((b) => {
        if (!active) return;
        const sendable = b.filter((x) =>
          ["APPROVED", "ISSUED", "PARTIALLY_PAID", "OVERDUE", "PAID"].includes(x.status)
        );
        setBills(sendable);
      })
      .catch((err) => {
        if (active) notify(err.message, "error");
      });
    return () => {
      active = false;
    };
  }, [notify]);

  useEffect(() => {
    if (!selectedBillId) return;
    let active = true;
    apiRequest(
      `/bills/${selectedBillId}/message-preview?type=${encodeURIComponent(msgType)}`
    )
      .then((res) => {
        if (active) setPreview(res);
      })
      .catch((err) => {
        if (active) notify(err.message, "error");
      });
    return () => {
      active = false;
    };
  }, [selectedBillId, msgType, notify]);

  async function send(channel) {
    if (!selectedBillId) return;
    try {
      await apiRequest(`/bills/${selectedBillId}/notify`, {
        method: "POST",
        body: JSON.stringify({ type: msgType, channel }),
      });
      notify(
        channel === "WHATSAPP"
          ? "WhatsApp notification queued/sent."
          : "Manual notification recorded."
      );
    } catch (err) {
      notify(err.message, "error");
    }
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      <Card
        title="Tenant Bill Notifications & Reminders"
        subtitle="Dynamically composed from verified/issued bills with official WhatsApp Business Cloud API support"
      >
        <div
          className={`rf-alert ${
            settings.whatsappServerConfigured ? "rf-alert-success" : "rf-alert-info"
          }`}
          style={{ marginBottom: 16 }}
        >
          <span>
            {settings.whatsappServerConfigured
              ? "WhatsApp Business Cloud API credentials are configured on the server."
              : "WhatsApp Cloud API credentials are not configured in server environment variables. Configure WHATSAPP_PHONE_NUMBER_ID and WHATSAPP_ACCESS_TOKEN to send live WhatsApp messages, or use Manual Dispatch."}
          </span>
        </div>

        <div className="rf-form-grid" style={{ marginBottom: 16 }}>
          <Field label="Select Verified / Issued Bill">
            <select
              className="rf-select"
              value={selectedBillId}
              onChange={(e) => {
                setSelectedBillId(e.target.value);
                if (!e.target.value) setPreview(null);
              }}
            >
              <option value="">Choose a bill</option>
              {bills.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.billNumber} · {b.tenantName} · Due{" "}
                  {formatMoney(b.balance, currency)}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Notification Type">
            <select
              className="rf-select"
              value={msgType}
              onChange={(e) => setMsgType(e.target.value)}
            >
              <option value="BILL_ISSUED">Monthly Bill Notification</option>
              <option value="DUE_DATE_REMINDER">Due Date Reminder</option>
              <option value="OVERDUE_REMINDER">Overdue Reminder</option>
            </select>
          </Field>
        </div>

        {preview ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div style={{ fontSize: 13 }}>
              Recipient: <strong>{preview.tenantName}</strong> ({preview.recipientPhone}) ·{" "}
              <StatusBadge value={preview.whatsappOptIn ? "ACTIVE" : "INACTIVE"} />
            </div>
            <pre className="rf-pre">{preview.messageBody}</pre>
            <div className="rf-inline">
              <button
                type="button"
                className="rf-btn rf-btn-primary"
                disabled={!preview.providerConfigured || !preview.whatsappOptIn}
                onClick={() => send("WHATSAPP")}
              >
                <Send size={14} /> Send via WhatsApp Cloud API
              </button>
              <button
                type="button"
                className="rf-btn rf-btn-secondary"
                onClick={() => send("MANUAL")}
              >
                Record Manual Dispatch
              </button>
            </div>
          </div>
        ) : (
          <EmptyState
            icon={MessageSquare}
            title="Select a bill to preview and dispatch notification"
            description="Only approved, issued, partially paid, or overdue bills can be sent to tenants."
          />
        )}
      </Card>
    </div>
  );
}

export function MessageHistoryPage({ notify }) {
  const [messages, setMessages] = useState([]);
  const [statusFilter, setStatusFilter] = useState("");

  async function load() {
    try {
      const params = new URLSearchParams();
      if (statusFilter) params.set("status", statusFilter);
      setMessages(await apiRequest(`/notifications?${params.toString()}`));
    } catch (err) {
      notify(err.message, "error");
    }
  }

  useEffect(() => {
    let active = true;
    const params = new URLSearchParams();
    if (statusFilter) params.set("status", statusFilter);
    apiRequest(`/notifications?${params.toString()}`)
      .then((d) => {
        if (active) setMessages(d);
      })
      .catch((err) => {
        if (active) notify(err.message, "error");
      });
    return () => {
      active = false;
    };
  }, [statusFilter, notify]);

  async function retry(id) {
    try {
      await apiRequest(`/notifications/${id}/retry`, { method: "POST" });
      notify("Notification retried.");
      await load();
    } catch (err) {
      notify(err.message, "error");
    }
  }

  return (
    <Card
      title={`Message History (${messages.length})`}
      action={
        <div className="rf-inline">
          <select
            className="rf-select"
            style={{ width: 160 }}
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="">All statuses</option>
            <option value="SENT">Sent</option>
            <option value="DELIVERED">Delivered</option>
            <option value="READ">Read</option>
            <option value="FAILED">Failed</option>
          </select>
          <button
            type="button"
            className="rf-btn rf-btn-secondary rf-btn-sm"
            onClick={load}
          >
            <RefreshCw size={13} /> Refresh
          </button>
        </div>
      }
    >
      {messages.length === 0 ? (
        <EmptyState
          icon={History}
          title="No messages dispatched yet"
          description="Notifications sent from Billing or Notifications appear here with delivery statuses."
        />
      ) : (
        <div className="rf-table-wrap">
          <table className="rf-table">
            <thead>
              <tr>
                <th>Time</th>
                <th>Tenant / Phone</th>
                <th>Bill</th>
                <th>Type / Channel</th>
                <th>Provider ID</th>
                <th>Status</th>
                <th className="right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {messages.map((m) => (
                <tr key={m.id}>
                  <td>{formatDateTime(m.sentAt || m.createdAt)}</td>
                  <td>
                    <strong>{m.tenantName}</strong>
                    <small style={{ display: "block", color: "var(--text-muted)" }}>
                      {m.recipientPhone}
                    </small>
                  </td>
                  <td className="mono">{m.billNumber || "—"}</td>
                  <td>
                    {m.type} · {m.channel}
                  </td>
                  <td className="mono">{m.providerMessageId || "—"}</td>
                  <td>
                    <StatusBadge value={m.status} />
                    {m.errorMessage && (
                      <small style={{ display: "block", color: "var(--danger)" }}>
                        {m.errorMessage}
                      </small>
                    )}
                  </td>
                  <td className="right">
                    {m.status === "FAILED" && (
                      <button
                        type="button"
                        className="rf-btn rf-btn-secondary rf-btn-sm"
                        onClick={() => retry(m.id)}
                      >
                        Retry
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
