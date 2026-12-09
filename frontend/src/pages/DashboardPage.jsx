import { useEffect, useState } from "react";
import {
  Building2,
  DoorOpen,
  Users,
  Wallet,
  Receipt,
  AlertTriangle,
  TrendingUp,
  Clock,
} from "lucide-react";
import { apiRequest } from "../lib/api";
import { formatMoney, formatDateTime, getCurrentMonthStr } from "../lib/format";
import { Card, StatCard, StatusBadge, EmptyState } from "../components/ui";
import { IncomeExpenseChart, CollectionTrendChart } from "../components/Charts";

export default function DashboardPage({ properties, currency, onNavigate }) {
  const [month, setMonth] = useState(getCurrentMonthStr);
  const [propertyId, setPropertyId] = useState("");
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setError("");
      try {
        const params = new URLSearchParams({ month });
        if (propertyId) params.set("propertyId", propertyId);
        const res = await apiRequest(`/dashboard?${params.toString()}`);
        if (active) setData(res);
      } catch (err) {
        if (active) setError(err.message);
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [month, propertyId]);

  const m = data?.metrics || {};

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      <div className="rf-inline" style={{ justifyContent: "space-between" }}>
        <div className="rf-inline">
          <input
            type="month"
            className="rf-input"
            style={{ width: 170 }}
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            aria-label="Filter dashboard month"
          />
          <select
            className="rf-select"
            style={{ width: 220 }}
            value={propertyId}
            onChange={(e) => setPropertyId(e.target.value)}
            aria-label="Filter dashboard property"
          >
            <option value="">All active properties</option>
            {properties.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
        {loading && (
          <span style={{ fontSize: 12.5, color: "var(--text-muted)" }}>
            Updating metrics...
          </span>
        )}
      </div>

      {error && <div className="rf-alert rf-alert-error">{error}</div>}

      {data?.alerts?.length > 0 && (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {data.alerts.map((al) => (
            <div key={al.code} className={`rf-alert rf-alert-${al.severity}`}>
              <span className="rf-inline">
                <AlertTriangle size={15} />
                {al.message}
              </span>
              <button
                type="button"
                className="rf-btn rf-btn-secondary rf-btn-sm"
                onClick={() => onNavigate(al.targetPage)}
              >
                Review
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="rf-stats-grid">
        <StatCard
          label="Properties"
          value={m.totalProperties ?? 0}
          icon={Building2}
          onClick={() => onNavigate("Properties")}
        />
        <StatCard
          label="Rooms & Occupancy"
          value={`${m.occupiedRooms ?? 0} / ${m.totalRooms ?? 0}`}
          hint={`${m.occupancyPercentage ?? 0}% occupied · ${m.vacantRooms ?? 0} vacant`}
          icon={DoorOpen}
          onClick={() => onNavigate("Rooms")}
        />
        <StatCard
          label="Active Tenants"
          value={m.activeTenants ?? 0}
          icon={Users}
          onClick={() => onNavigate("Tenants")}
        />
        <StatCard
          label="Expected Monthly Rent"
          value={formatMoney(m.expectedMonthlyRent, currency)}
          hint="From active occupancies"
          icon={TrendingUp}
          onClick={() => onNavigate("Occupancies")}
        />
        <StatCard
          label="Bills Generated (Month)"
          value={m.billsGenerated ?? 0}
          hint={formatMoney(m.billedTotalMonth, currency)}
          icon={Receipt}
          onClick={() => onNavigate("Billing")}
        />
        <StatCard
          label="Payments Collected"
          value={formatMoney(m.paymentsCollectedMonth, currency)}
          hint={`Expenses: ${formatMoney(m.expensesMonth, currency)}`}
          icon={Wallet}
          onClick={() => onNavigate("Payments")}
        />
        <StatCard
          label="Outstanding Balance"
          value={formatMoney(m.outstandingBalance, currency)}
          hint={`${m.billsPendingPaymentCount ?? 0} unpaid · ${m.overdueBillsCount ?? 0} overdue`}
          icon={Clock}
          onClick={() => onNavigate("Billing")}
        />
        <StatCard
          label="Pending Approval"
          value={m.billsPendingApprovalCount ?? 0}
          hint="Draft / reviewed bills"
          icon={Receipt}
          onClick={() => onNavigate("Billing")}
        />
      </div>

      <div className="rf-grid-2">
        <Card
          title="Monthly Income vs Expenses"
          subtitle="Last 6 months billed, collected & expenses"
        >
          <IncomeExpenseChart trends={data?.trends || []} currency={currency} />
        </Card>
        <Card
          title="Net Cash Flow Trend"
          subtitle="Collected payments minus operating expenses"
        >
          <CollectionTrendChart trends={data?.trends || []} currency={currency} />
        </Card>
      </div>

      <div className="rf-grid-2">
        <Card
          title="Recent Bills"
          action={
            <button
              type="button"
              className="rf-btn rf-btn-secondary rf-btn-sm"
              onClick={() => onNavigate("Billing")}
            >
              Open Billing
            </button>
          }
        >
          {!data?.recentBills?.length ? (
            <EmptyState
              title="No bills generated yet"
              description="Record meter readings and generate draft bills in Billing."
            />
          ) : (
            <div className="rf-table-wrap">
              <table className="rf-table">
                <thead>
                  <tr>
                    <th>Bill</th>
                    <th>Tenant / Room</th>
                    <th className="right">Total</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {data.recentBills.map((b) => (
                    <tr key={b.id}>
                      <td className="mono">{b.billNumber}</td>
                      <td>
                        <div>{b.tenantName}</div>
                        <small style={{ color: "var(--text-muted)" }}>
                          Room {b.roomNumber} · {b.billingPeriod}
                        </small>
                      </td>
                      <td className="right tabular-nums">
                        {formatMoney(b.total, currency)}
                      </td>
                      <td>
                        <StatusBadge value={b.status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card
          title="Vacant Rooms"
          action={
            <button
              type="button"
              className="rf-btn rf-btn-secondary rf-btn-sm"
              onClick={() => onNavigate("Occupancies")}
            >
              Assign Tenant
            </button>
          }
        >
          {!data?.vacantRooms?.length ? (
            <EmptyState
              title="No vacant rooms"
              description="All active rooms are currently occupied or marked unavailable."
            />
          ) : (
            <div className="rf-table-wrap">
              <table className="rf-table">
                <thead>
                  <tr>
                    <th>Property</th>
                    <th>Room</th>
                    <th className="right">Monthly Rent</th>
                  </tr>
                </thead>
                <tbody>
                  {data.vacantRooms.map((r) => (
                    <tr key={r.id}>
                      <td>{r.propertyName}</td>
                      <td>{r.roomNumber}</td>
                      <td className="right tabular-nums">
                        {formatMoney(r.monthlyRent, currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>

      <div className="rf-grid-2">
        <Card
          title="Recent Payments"
          action={
            <button
              type="button"
              className="rf-btn rf-btn-secondary rf-btn-sm"
              onClick={() => onNavigate("Payments")}
            >
              View Payments
            </button>
          }
        >
          {!data?.recentPayments?.length ? (
            <EmptyState title="No payments recorded yet" />
          ) : (
            <div className="rf-table-wrap">
              <table className="rf-table">
                <thead>
                  <tr>
                    <th>Receipt</th>
                    <th>Tenant</th>
                    <th>Method</th>
                    <th className="right">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {data.recentPayments.map((p) => (
                    <tr key={p.id}>
                      <td className="mono">{p.receiptNumber}</td>
                      <td>{p.tenantName}</td>
                      <td>{p.method}</td>
                      <td className="right tabular-nums">
                        {formatMoney(p.amount, currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card
          title="Recent Activity"
          action={
            <button
              type="button"
              className="rf-btn rf-btn-secondary rf-btn-sm"
              onClick={() => onNavigate("Audit Log")}
            >
              Full Audit Log
            </button>
          }
        >
          {!data?.recentActivity?.length ? (
            <EmptyState title="No audit activity yet" />
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {data.recentActivity.slice(0, 7).map((a) => (
                <div
                  key={a.id}
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    gap: 12,
                    borderBottom: "1px solid var(--border)",
                    paddingBottom: 8,
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 500 }}>{a.summary || a.action}</div>
                    <small style={{ color: "var(--text-muted)" }}>
                      {a.entity} · {a.actorEmail}
                    </small>
                  </div>
                  <small style={{ color: "var(--text-muted)", whiteSpace: "nowrap" }}>
                    {formatDateTime(a.createdAt)}
                  </small>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
