import { useCallback, useEffect, useState } from "react";
import {
  LayoutDashboard,
  Building2,
  DoorOpen,
  Users,
  KeyRound,
  Receipt,
  Wallet,
  TrendingDown,
  BarChart3,
  MessageSquare,
  History,
  Settings,
  ShieldCheck,
  DatabaseBackup,
  Sun,
  Moon,
  LogOut,
  RefreshCw,
  Menu,
} from "lucide-react";
import { apiRequest, setCsrfToken } from "./lib/api";
import { ToastStack } from "./components/ui";
import LoginPage from "./pages/LoginPage";
import DashboardPage from "./pages/DashboardPage";
import PropertiesPage from "./pages/PropertiesPage";
import RoomsPage from "./pages/RoomsPage";
import TenantsPage from "./pages/TenantsPage";
import OccupanciesPage from "./pages/OccupanciesPage";
import BillingPage from "./pages/BillingPage";
import PaymentsPage from "./pages/PaymentsPage";
import ExpensesPage from "./pages/ExpensesPage";
import ReportsPage from "./pages/ReportsPage";
import {
  NotificationsPage,
  MessageHistoryPage,
} from "./pages/CommunicationPages";
import {
  SettingsPage,
  AuditLogPage,
  BackupRestorePage,
} from "./pages/SystemPages";

const NAV_GROUPS = [
  {
    title: "Overview",
    items: [{ id: "Dashboard", label: "Dashboard", icon: LayoutDashboard }],
  },
  {
    title: "Property Management",
    items: [
      { id: "Properties", label: "Properties", icon: Building2 },
      { id: "Rooms", label: "Rooms", icon: DoorOpen },
      { id: "Tenants", label: "Tenants", icon: Users },
      { id: "Occupancies", label: "Occupancies", icon: KeyRound },
    ],
  },
  {
    title: "Financial Management",
    items: [
      { id: "Billing", label: "Billing", icon: Receipt },
      { id: "Payments", label: "Payments", icon: Wallet },
      { id: "Expenses", label: "Expenses", icon: TrendingDown },
      { id: "Reports", label: "Reports", icon: BarChart3 },
    ],
  },
  {
    title: "Communication",
    items: [
      { id: "Notifications", label: "Notifications", icon: MessageSquare },
      { id: "Message History", label: "Message History", icon: History },
    ],
  },
  {
    title: "System",
    items: [
      { id: "Settings", label: "Settings", icon: Settings },
      { id: "Audit Log", label: "Audit Log", icon: ShieldCheck },
      { id: "Backup & Restore", label: "Backup & Restore", icon: DatabaseBackup },
    ],
  },
];

export default function App() {
  const [user, setUser] = useState(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [page, setPage] = useState("Dashboard");
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [theme, setTheme] = useState(() => {
    return localStorage.getItem("rf_theme") || "light";
  });

  const [properties, setProperties] = useState([]);
  const [rooms, setRooms] = useState([]);
  const [tenants, setTenants] = useState([]);
  const [settings, setSettings] = useState({
    currency: "INR",
    defaultElectricityRate: 8,
  });
  const [toasts, setToasts] = useState([]);
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    localStorage.setItem("rf_theme", theme);
  }, [theme]);

  const notify = useCallback((message, type = "success") => {
    const id = `${Date.now()}-${Math.random()}`;
    setToasts((prev) => [...prev, { id, message, type }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const loadCoreData = useCallback(async () => {
    try {
      const [p, r, t, s] = await Promise.all([
        apiRequest("/properties"),
        apiRequest("/rooms"),
        apiRequest("/tenants"),
        apiRequest("/settings"),
      ]);
      setProperties(p);
      setRooms(r);
      setTenants(t);
      setSettings(s);
    } catch (err) {
      if (err.status === 401) {
        setUser(null);
      } else {
        notify(err.message, "error");
      }
    }
  }, [notify]);

  useEffect(() => {
    let active = true;
    apiRequest("/auth/me")
      .then((res) => {
        if (!active) return;
        setCsrfToken(res.csrfToken);
        setUser(res.user);
      })
      .catch(() => {
        if (active) setUser(null);
      })
      .finally(() => {
        if (active) setAuthChecked(true);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!user) return;
    let active = true;
    Promise.all([
      apiRequest("/properties"),
      apiRequest("/rooms"),
      apiRequest("/tenants"),
      apiRequest("/settings"),
    ])
      .then(([p, r, t, s]) => {
        if (!active) return;
        setProperties(p);
        setRooms(r);
        setTenants(t);
        setSettings(s);
      })
      .catch((err) => {
        if (active && err.status !== 401) notify(err.message, "error");
      });
    return () => {
      active = false;
    };
  }, [user, refreshKey, notify]);

  async function handleLogout() {
    try {
      await apiRequest("/auth/logout", { method: "POST" });
    } catch {
      // Clear local session regardless
    }
    setCsrfToken("");
    setUser(null);
  }

  if (!authChecked) {
    return (
      <div className="rf-login-wrap">
        <div style={{ color: "var(--text-muted)" }}>Loading RentFlow...</div>
      </div>
    );
  }

  if (!user) {
    return (
      <LoginPage
        onSuccess={(loggedInUser) => {
          setUser(loggedInUser);
        }}
      />
    );
  }

  const currency = settings.currency || "INR";

  return (
    <div className="rf-shell">
      <aside className={`rf-sidebar ${mobileNavOpen ? "open" : ""}`}>
        <div className="rf-brand">
          <div className="rf-brand-mark">R</div>
          <div>
            <div className="rf-brand-title">RentFlow</div>
            <div className="rf-brand-sub">Rental & Financial OS</div>
          </div>
        </div>

        <nav className="rf-nav" aria-label="Primary Navigation">
          {NAV_GROUPS.map((group) => (
            <div key={group.title}>
              <div className="rf-nav-group-title">{group.title}</div>
              {group.items.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={`rf-nav-item ${page === item.id ? "active" : ""}`}
                    onClick={() => {
                      setPage(item.id);
                      setMobileNavOpen(false);
                    }}
                  >
                    <Icon size={16} />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>
          ))}
        </nav>

        <div className="rf-sidebar-footer">
          <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>
            {user.email}
          </span>
          <button
            type="button"
            className="rf-btn rf-btn-ghost rf-btn-sm"
            style={{ color: "var(--text-sidebar)" }}
            onClick={handleLogout}
            title="Sign out"
          >
            <LogOut size={14} />
          </button>
        </div>
      </aside>

      <div className="rf-content">
        <header className="rf-topbar">
          <div className="rf-topbar-left">
            <button
              type="button"
              className="rf-btn rf-btn-secondary rf-btn-sm rf-mobile-toggle"
              onClick={() => setMobileNavOpen((o) => !o)}
              aria-label="Toggle navigation"
            >
              <Menu size={16} />
            </button>
            <h1 className="rf-topbar-title">{page}</h1>
          </div>

          <div className="rf-topbar-actions">
            <button
              type="button"
              className="rf-btn rf-btn-secondary rf-btn-sm"
              onClick={() => {
                setRefreshKey((k) => k + 1);
                loadCoreData();
              }}
            >
              <RefreshCw size={14} /> Refresh
            </button>
            <button
              type="button"
              className="rf-btn rf-btn-secondary rf-btn-sm"
              onClick={() =>
                setTheme((prev) => (prev === "light" ? "dark" : "light"))
              }
              aria-label="Toggle color theme"
            >
              {theme === "light" ? <Moon size={14} /> : <Sun size={14} />}
              {theme === "light" ? "Dark" : "Light"}
            </button>
          </div>
        </header>

        <main className="rf-main">
          {page === "Dashboard" && (
            <DashboardPage
              key={`dash-${refreshKey}`}
              properties={properties}
              currency={currency}
              onNavigate={setPage}
            />
          )}
          {page === "Properties" && (
            <PropertiesPage
              properties={properties}
              currency={currency}
              defaultRate={settings.defaultElectricityRate}
              onReload={loadCoreData}
              notify={notify}
            />
          )}
          {page === "Rooms" && (
            <RoomsPage
              properties={properties}
              rooms={rooms}
              currency={currency}
              defaultRate={settings.defaultElectricityRate}
              onReload={loadCoreData}
              notify={notify}
            />
          )}
          {page === "Tenants" && (
            <TenantsPage
              tenants={tenants}
              rooms={rooms}
              currency={currency}
              onReload={loadCoreData}
              notify={notify}
            />
          )}
          {page === "Occupancies" && (
            <OccupanciesPage
              tenants={tenants}
              rooms={rooms}
              currency={currency}
              onReload={loadCoreData}
              notify={notify}
            />
          )}
          {page === "Billing" && (
            <BillingPage
              properties={properties}
              rooms={rooms}
              tenants={tenants}
              currency={currency}
              settings={settings}
              onReload={loadCoreData}
              notify={notify}
            />
          )}
          {page === "Payments" && (
            <PaymentsPage
              currency={currency}
              settings={settings}
              onReload={loadCoreData}
              notify={notify}
            />
          )}
          {page === "Expenses" && (
            <ExpensesPage
              properties={properties}
              currency={currency}
              notify={notify}
            />
          )}
          {page === "Reports" && (
            <ReportsPage
              properties={properties}
              currency={currency}
              notify={notify}
            />
          )}
          {page === "Notifications" && (
            <NotificationsPage
              currency={currency}
              settings={settings}
              notify={notify}
            />
          )}
          {page === "Message History" && <MessageHistoryPage notify={notify} />}
          {page === "Settings" && (
            <SettingsPage
              key={settings.updatedAt || "settings"}
              settings={settings}
              onReload={loadCoreData}
              notify={notify}
            />
          )}
          {page === "Audit Log" && <AuditLogPage notify={notify} />}
          {page === "Backup & Restore" && (
            <BackupRestorePage onReload={loadCoreData} notify={notify} />
          )}
        </main>
      </div>

      <ToastStack
        toasts={toasts}
        onDismiss={(id) =>
          setToasts((prev) => prev.filter((t) => t.id !== id))
        }
      />
    </div>
  );
}
