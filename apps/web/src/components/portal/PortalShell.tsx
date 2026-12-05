'use client';

import Link from 'next/link';
import { useState } from 'react';
import {
  Activity,
  CalendarDays,
  CreditCard,
  FileCode2,
  FlaskConical,
  Home,
  LogOut,
  Menu,
  ShieldAlert,
  Stethoscope,
  Users,
  X,
} from 'lucide-react';
import type { AuthUser, UserRole } from '@/lib/auth-context';

export type PortalTabId =
  | 'overview'
  | 'appointments'
  | 'patients'
  | 'clinical'
  | 'labs'
  | 'billing'
  | 'interop'
  | 'governance';

interface NavItem {
  id: PortalTabId;
  label: string;
  roles: UserRole[];
  icon: React.ComponentType<{ className?: string }>;
}

const NAV_ITEMS: NavItem[] = [
  {
    id: 'overview',
    label: 'Overview',
    roles: ['patient', 'receptionist', 'doctor', 'nurse', 'lab_technician', 'billing_officer', 'admin'],
    icon: Activity,
  },
  {
    id: 'appointments',
    label: 'Appointments & Waitlist',
    roles: ['patient', 'receptionist', 'doctor', 'nurse', 'admin'],
    icon: CalendarDays,
  },
  {
    id: 'patients',
    label: 'Patients & Consent',
    roles: ['patient', 'receptionist', 'doctor', 'nurse', 'lab_technician', 'billing_officer', 'admin'],
    icon: Users,
  },
  {
    id: 'clinical',
    label: 'Encounters & Rx',
    roles: ['patient', 'doctor', 'nurse', 'admin'],
    icon: Stethoscope,
  },
  {
    id: 'labs',
    label: 'Laboratory',
    roles: ['patient', 'doctor', 'nurse', 'lab_technician', 'admin'],
    icon: FlaskConical,
  },
  {
    id: 'billing',
    label: 'Billing & Invoices',
    roles: ['patient', 'billing_officer', 'admin'],
    icon: CreditCard,
  },
  {
    id: 'interop',
    label: 'FHIR & Analytics',
    roles: ['doctor', 'lab_technician', 'billing_officer', 'receptionist', 'admin'],
    icon: FileCode2,
  },
  {
    id: 'governance',
    label: 'Audit & Admin',
    roles: ['admin', 'receptionist'],
    icon: ShieldAlert,
  },
];

const ROLE_LABELS: Record<UserRole, string> = {
  patient: 'Patient Portal',
  receptionist: 'Front Desk & Scheduling',
  doctor: 'Attending Physician',
  nurse: 'Clinical Nursing & Triage',
  lab_technician: 'Laboratory Pathology',
  billing_officer: 'Revenue & Billing',
  admin: 'Hospital Administrator',
};

export function PortalShell({
  user,
  activeTab,
  onSelectTab,
  onLogout,
  children,
}: {
  user: AuthUser;
  activeTab: PortalTabId;
  onSelectTab: (tab: PortalTabId) => void;
  onLogout: () => void;
  children: React.ReactNode;
}) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const allowedNav = NAV_ITEMS.filter((item) => item.roles.includes(user.role));

  const sidebarContent = (
    <div className="flex h-full min-h-0 flex-col bg-forest-900 text-canvas p-4">
      <div className="flex-1 min-h-0 overflow-y-auto space-y-5 pr-0.5">
        <div className="flex items-center justify-between px-2 pt-1">
          <Link href="/" className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-md bg-white text-forest-900">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path d="M10 3h4v7h7v4h-7v7h-4v-7H3v-4h7V3z" fill="currentColor" />
              </svg>
            </span>
            <span className="font-serif text-lg font-semibold text-white">MediCore</span>
          </Link>
          <button
            type="button"
            onClick={() => setDrawerOpen(false)}
            className="lg:hidden rounded p-1 text-forest-100 hover:bg-white/10"
            aria-label="Close sidebar"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="rounded-lg bg-forest-800/80 border border-white/10 p-3 space-y-1">
          <p className="text-[11px] uppercase tracking-wider text-forest-100/70 font-medium">
            {ROLE_LABELS[user.role]}
          </p>
          <p className="text-sm font-semibold text-white truncate">{user.fullName}</p>
          {user.mrn && (
            <p className="font-mono text-[11px] text-forest-100/80">{user.mrn}</p>
          )}
          {user.specialty && (
            <p className="text-[11px] text-forest-100/80 truncate">{user.specialty}</p>
          )}
        </div>

        <nav className="space-y-1" aria-label="Portal sections">
          {allowedNav.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onSelectTab(item.id);
                  setDrawerOpen(false);
                }}
                className={`w-full flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition ${
                  active
                    ? 'bg-white text-forest-900 shadow-sm'
                    : 'text-forest-100/85 hover:bg-white/10 hover:text-white'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      <div className="shrink-0 space-y-2 pt-4 mt-3 border-t border-white/10">
        <Link
          href="/"
          className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-forest-100/80 hover:bg-white/10 hover:text-white transition"
        >
          <Home className="h-4 w-4" />
          Hospital Home Page
        </Link>
        <button
          type="button"
          onClick={onLogout}
          className="w-full flex items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-terracotta-100 hover:bg-terracotta-600/30 transition"
        >
          <LogOut className="h-4 w-4" />
          Sign Out
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-canvas flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex h-[100dvh]">
          <div className="w-72 max-w-[85vw] h-full shadow-xl">{sidebarContent}</div>
          <div
            className="flex-1 bg-black/40"
            onClick={() => setDrawerOpen(false)}
            aria-hidden="true"
          />
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 border-b border-borderHair bg-surface/95 backdrop-blur px-4 sm:px-6 lg:px-8 py-3.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="lg:hidden shrink-0 rounded-lg border border-borderHair bg-white p-2 text-ink"
              aria-label="Open navigation"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <h1 className="font-serif text-lg sm:text-2xl font-semibold text-forest-900 truncate">
                {allowedNav.find((n) => n.id === activeTab)?.label ?? 'Care Portal'}
              </h1>
              <p className="text-xs text-inkMuted truncate">
                Signed in as <span className="font-medium text-ink">{user.email}</span> ·{' '}
                <span className="font-mono uppercase text-[11px]">{user.role}</span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="hidden sm:inline-flex items-center gap-1.5 rounded-full bg-forest-50 border border-borderHair px-3 py-1 text-xs font-medium text-forest-800">
              <span className="h-1.5 w-1.5 rounded-full bg-forest-700" />
              RBAC &amp; Audit Active
            </span>
            <button
              type="button"
              onClick={onLogout}
              className="lg:hidden inline-flex items-center gap-1.5 rounded-lg border border-borderHair bg-white px-2.5 py-1.5 text-xs font-semibold text-terracotta-600 hover:bg-terracotta-100 transition"
              aria-label="Sign Out"
            >
              <LogOut className="h-3.5 w-3.5 shrink-0" />
              <span>Sign Out</span>
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">{children}</main>
      </div>
    </div>
  );
}
