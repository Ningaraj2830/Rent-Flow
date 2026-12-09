import { X } from "lucide-react";

export function Card({ title, subtitle, action, children, className = "" }) {
  return (
    <section className={`rf-card ${className}`}>
      {(title || action) && (
        <div className="rf-card-header">
          <div>
            {title && <h3 className="rf-card-title">{title}</h3>}
            {subtitle && <div className="rf-card-subtitle">{subtitle}</div>}
          </div>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

export function StatCard({ label, value, hint, icon: Icon, onClick }) {
  const Tag = onClick ? "button" : "article";
  return (
    <Tag
      type={onClick ? "button" : undefined}
      onClick={onClick}
      className={`rf-stat-card ${onClick ? "clickable" : ""}`}
    >
      <div className="rf-stat-top">
        <span>{label}</span>
        {Icon && <Icon size={15} />}
      </div>
      <strong className="rf-stat-value tabular-nums">{value}</strong>
      {hint && <span className="rf-stat-hint">{hint}</span>}
    </Tag>
  );
}

const STATUS_TONE = {
  PAID: "success",
  ACTIVE: "success",
  AVAILABLE: "success",
  APPROVED: "success",
  DELIVERED: "success",
  READ: "success",
  COMPLETED: "success",
  READY: "success",
  SUCCESS: "success",

  ISSUED: "info",
  OCCUPIED: "info",
  REVIEWED: "info",
  SENT: "info",
  ALREADY_BILLED: "info",

  PARTIALLY_PAID: "warning",
  DRAFT: "warning",
  QUEUED: "warning",
  UNAVAILABLE: "warning",
  MISSING_READING: "warning",
  DISPUTED: "warning",

  OVERDUE: "danger",
  FAILED: "danger",
  VOID: "danger",
  REVERSED: "danger",
  ERROR: "danger",
  MISSING_TENANT_INFO: "danger",

  ARCHIVED: "neutral",
  VACATED: "neutral",
  ENDED: "neutral",
  TRANSFERRED: "neutral",
  INACTIVE: "neutral",
  CANCELLED: "neutral",
};

export function StatusBadge({ value }) {
  const key = String(value || "UNKNOWN").toUpperCase();
  const tone = STATUS_TONE[key] || "neutral";
  return (
    <span className={`rf-badge rf-badge-${tone}`}>
      {key.replaceAll("_", " ")}
    </span>
  );
}

export function Field({ label, hint, children }) {
  return (
    <label className="rf-field">
      <span className="rf-field-label">{label}</span>
      {children}
      {hint && <small style={{ color: "var(--text-muted)" }}>{hint}</small>}
    </label>
  );
}

export function EmptyState({ icon: Icon, title, description, action }) {
  return (
    <div className="rf-empty">
      {Icon && (
        <div style={{ marginBottom: 8, opacity: 0.6 }}>
          <Icon size={28} />
        </div>
      )}
      <div style={{ fontWeight: 600, color: "var(--text-primary)", marginBottom: 4 }}>
        {title}
      </div>
      {description && <div style={{ fontSize: 13, marginBottom: 12 }}>{description}</div>}
      {action}
    </div>
  );
}

export function Drawer({ open, title, subtitle, onClose, children }) {
  if (!open) return null;
  return (
    <div className="rf-backdrop" onClick={onClose}>
      <aside
        className="rf-drawer"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
      >
        <div className="rf-drawer-header">
          <div>
            <h3 className="rf-card-title">{title}</h3>
            {subtitle && <div className="rf-card-subtitle">{subtitle}</div>}
          </div>
          <button
            type="button"
            className="rf-btn rf-btn-ghost rf-btn-sm"
            onClick={onClose}
            aria-label="Close drawer"
          >
            <X size={16} />
          </button>
        </div>
        <div className="rf-drawer-body">{children}</div>
      </aside>
    </div>
  );
}

export function Modal({ open, title, onClose, children }) {
  if (!open) return null;
  return (
    <div className="rf-modal-backdrop" onClick={onClose}>
      <div
        className="rf-modal"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
      >
        <div className="rf-card-header">
          <h3 className="rf-card-title">{title}</h3>
          <button
            type="button"
            className="rf-btn rf-btn-ghost rf-btn-sm"
            onClick={onClose}
            aria-label="Close modal"
          >
            <X size={16} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function ToastStack({ toasts, onDismiss }) {
  if (!toasts.length) return null;
  return (
    <div className="rf-toasts" aria-live="polite">
      {toasts.map((t) => (
        <div
          key={t.id}
          className={`rf-toast`}
          style={{
            borderLeft: `4px solid ${
              t.type === "error" ? "var(--danger)" : "var(--success)"
            }`,
          }}
        >
          <span>{t.message}</span>
          <button
            type="button"
            className="rf-btn rf-btn-ghost rf-btn-sm"
            onClick={() => onDismiss(t.id)}
          >
            <X size={14} />
          </button>
        </div>
      ))}
    </div>
  );
}
