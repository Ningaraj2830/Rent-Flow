import { useState } from "react";
import { Lock } from "lucide-react";
import { apiRequest, setCsrfToken } from "../lib/api";
import { Field } from "../components/ui";

export default function LoginPage({ onSuccess }) {
  const [email, setEmail] = useState("admin@rentflow.local");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      const res = await apiRequest("/auth/login", {
        method: "POST",
        body: JSON.stringify({ email, password }),
      });
      setCsrfToken(res.csrfToken);
      onSuccess(res.user);
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="rf-login-wrap">
      <div className="rf-login-card">
        <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 18 }}>
          <div className="rf-brand-mark">R</div>
          <div>
            <h1 style={{ margin: 0, fontSize: 20 }}>RentFlow</h1>
            <div style={{ fontSize: 12.5, color: "var(--text-muted)" }}>
              Property & Financial Operations
            </div>
          </div>
        </div>

        <p style={{ margin: "0 0 18px", fontSize: 13, color: "var(--text-secondary)" }}>
          Sign in with your administrator account to manage properties, billing,
          payments, and tenant records.
        </p>

        {error && (
          <div className="rf-alert rf-alert-error" style={{ marginBottom: 14 }}>
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <Field label="Administrator Email">
            <input
              className="rf-input"
              type="email"
              required
              autoComplete="username"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </Field>

          <Field label="Password">
            <input
              className="rf-input"
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter administrator password"
            />
          </Field>

          <button
            type="submit"
            className="rf-btn rf-btn-primary"
            disabled={submitting}
            style={{ width: "100%", marginTop: 4 }}
          >
            <Lock size={15} />
            {submitting ? "Signing in..." : "Sign in"}
          </button>
        </form>
      </div>
    </div>
  );
}
