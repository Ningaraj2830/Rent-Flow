import { useEffect, useState } from "react";
import { BarChart3, Download } from "lucide-react";
import { apiRequest } from "../lib/api";
import { formatMoney, downloadBlob, getCurrentMonthStr } from "../lib/format";
import { Card, StatCard, StatusBadge, EmptyState } from "../components/ui";

export default function ReportsPage({ properties, currency, notify }) {
  const [month, setMonth] = useState(getCurrentMonthStr);
  const [propertyId, setPropertyId] = useState("");
  const [report, setReport] = useState(null);

  useEffect(() => {
    let active = true;
    const params = new URLSearchParams({ month });
    if (propertyId) params.set("propertyId", propertyId);
    apiRequest(`/reports/monthly?${params.toString()}`)
      .then((d) => {
        if (active) setReport(d);
      })
      .catch((err) => {
        if (active) notify(err.message, "error");
      });
    return () => {
      active = false;
    };
  }, [month, propertyId, notify]);

  async function downloadCsv() {
    try {
      const params = new URLSearchParams({ month });
      if (propertyId) params.set("propertyId", propertyId);
      const res = await apiRequest(`/reports/export.csv?${params.toString()}`, {
        rawResponse: true,
      });
      const blob = await res.blob();
      downloadBlob(`rentflow-report-${month}.csv`, blob, "text/csv");
      notify("CSV report exported.");
    } catch (err) {
      notify(err.message, "error");
    }
  }

  const s = report?.summary || {};

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      <Card
        title="Financial Reports & Analytics"
        subtitle="Real-time PostgreSQL revenue, electricity, expenses, and tenant balances"
        action={
          <div className="rf-inline">
            <input
              type="month"
              className="rf-input"
              style={{ width: 170 }}
              value={month}
              onChange={(e) => setMonth(e.target.value)}
            />
            <select
              className="rf-select"
              style={{ width: 200 }}
              value={propertyId}
              onChange={(e) => setPropertyId(e.target.value)}
            >
              <option value="">All properties</option>
              {properties.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="rf-btn rf-btn-primary"
              onClick={downloadCsv}
            >
              <Download size={14} /> Export CSV
            </button>
          </div>
        }
      >
        <div className="rf-stats-grid">
          <StatCard label="Bills Issued" value={s.billsIssued ?? 0} icon={BarChart3} />
          <StatCard
            label="Rent Billed"
            value={formatMoney(s.rentIncome, currency)}
          />
          <StatCard
            label="Electricity Billed"
            value={formatMoney(s.electricityIncome, currency)}
          />
          <StatCard
            label="Extra Charges / Disc."
            value={`${formatMoney(s.additionalCharges, currency)} / -${formatMoney(
              s.discounts,
              currency
            )}`}
          />
          <StatCard
            label="Total Billed"
            value={formatMoney(s.billedTotal, currency)}
          />
          <StatCard
            label="Payments Collected"
            value={formatMoney(s.collected, currency)}
          />
          <StatCard
            label="Expenses"
            value={formatMoney(s.expensesTotal, currency)}
          />
          <StatCard
            label="Net Income (Cash)"
            value={formatMoney(s.netIncome, currency)}
            hint={`Portfolio outstanding: ${formatMoney(s.outstandingTotal, currency)}`}
          />
        </div>
      </Card>

      <div className="rf-grid-2">
        <Card title="Property Breakdown">
          {!report?.byProperty?.length ? (
            <EmptyState title="No property data" />
          ) : (
            <div className="rf-table-wrap">
              <table className="rf-table">
                <thead>
                  <tr>
                    <th>Property</th>
                    <th>Occupancy</th>
                    <th className="right">Billed</th>
                    <th className="right">Collected</th>
                    <th className="right">Expenses</th>
                    <th className="right">Outstanding</th>
                  </tr>
                </thead>
                <tbody>
                  {report.byProperty.map((p) => (
                    <tr key={p.propertyId}>
                      <td>
                        <strong>{p.propertyName}</strong>
                      </td>
                      <td className="tabular-nums">
                        {p.occupiedRooms}/{p.totalRooms}
                      </td>
                      <td className="right tabular-nums">
                        {formatMoney(p.billedTotal, currency)}
                      </td>
                      <td className="right tabular-nums">
                        {formatMoney(p.collectedTotal, currency)}
                      </td>
                      <td className="right tabular-nums">
                        {formatMoney(p.expensesTotal, currency)}
                      </td>
                      <td className="right tabular-nums">
                        {formatMoney(p.outstandingTotal, currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card title="Tenant Balances">
          {!report?.tenantBalances?.length ? (
            <EmptyState title="No tenant billing records yet" />
          ) : (
            <div className="rf-table-wrap">
              <table className="rf-table">
                <thead>
                  <tr>
                    <th>Tenant</th>
                    <th>Status</th>
                    <th className="right">Billed</th>
                    <th className="right">Paid</th>
                    <th className="right">Outstanding</th>
                  </tr>
                </thead>
                <tbody>
                  {report.tenantBalances.map((t) => (
                    <tr key={t.tenantId}>
                      <td>
                        <div>{t.tenantName}</div>
                        <small style={{ color: "var(--text-muted)" }}>{t.phone}</small>
                      </td>
                      <td>
                        <StatusBadge value={t.status} />
                      </td>
                      <td className="right tabular-nums">
                        {formatMoney(t.billedTotal, currency)}
                      </td>
                      <td className="right tabular-nums">
                        {formatMoney(t.paidTotal, currency)}
                      </td>
                      <td className="right tabular-nums">
                        <strong>{formatMoney(t.outstandingBalance, currency)}</strong>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
