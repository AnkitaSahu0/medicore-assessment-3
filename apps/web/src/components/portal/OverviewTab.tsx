'use client';

import { useQuery } from '@tanstack/react-query';
import { CalendarDays, CreditCard, FlaskConical, ShieldCheck, Stethoscope } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import type { AuthUser } from '@/lib/auth-context';
import type { PortalTabId } from './PortalShell';

export function OverviewTab({
  user,
  onNavigate,
}: {
  user: AuthUser;
  onNavigate: (tab: PortalTabId) => void;
}) {
  const apptQuery = useQuery({
    queryKey: ['appointments'],
    queryFn: () => apiFetch<{ success: boolean; data: any[] }>('/appointments'),
    enabled: ['patient', 'receptionist', 'doctor', 'nurse', 'admin'].includes(user.role),
  });

  const labsQuery = useQuery({
    queryKey: ['lab-orders'],
    queryFn: () => apiFetch<{ success: boolean; data: any[] }>('/labs/orders'),
    enabled: ['patient', 'doctor', 'nurse', 'lab_technician', 'admin'].includes(user.role),
  });

  const invoicesQuery = useQuery({
    queryKey: ['invoices'],
    queryFn: () => apiFetch<{ success: boolean; data: any[] }>('/billing/invoices'),
    enabled: ['patient', 'billing_officer', 'admin'].includes(user.role),
  });

  const encountersQuery = useQuery({
    queryKey: ['encounters'],
    queryFn: () => apiFetch<{ success: boolean; data: any[] }>('/encounters'),
    enabled: ['patient', 'doctor', 'nurse', 'admin'].includes(user.role),
  });

  const appts = apptQuery.data?.data ?? [];
  const labs = labsQuery.data?.data ?? [];
  const invoices = invoicesQuery.data?.data ?? [];
  const encounters = encountersQuery.data?.data ?? [];

  const outstandingCents = invoices.reduce(
    (sum, i) => (i.status !== 'void' ? sum + Math.max(0, i.totalCents - i.paidCents) : sum),
    0
  );

  return (
    <div className="space-y-6">
      <div className="clinic-card p-6 bg-surface flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-forest-700">
            Session Ready
          </p>
          <h2 className="font-serif text-2xl font-semibold text-forest-900 mt-1">
            Welcome back, {user.fullName}
          </h2>
          <p className="text-sm text-inkMuted mt-1">
            Your workspace displays only the modules and patient records authorized for{' '}
            <span className="font-mono text-xs bg-surfaceMuted px-1.5 py-0.5 rounded">
              {user.role}
            </span>
            .
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {['patient', 'receptionist', 'doctor', 'admin'].includes(user.role) && (
            <button
              type="button"
              onClick={() => onNavigate('appointments')}
              className="clinic-btn-primary"
            >
              Manage Appointments
            </button>
          )}
          {user.role === 'lab_technician' && (
            <button type="button" onClick={() => onNavigate('labs')} className="clinic-btn-primary">
              Open Lab Queue
            </button>
          )}
          {user.role === 'billing_officer' && (
            <button
              type="button"
              onClick={() => onNavigate('billing')}
              className="clinic-btn-primary"
            >
              Open Billing Ledger
            </button>
          )}
        </div>
      </div>

      {/* Role-scoped KPI Grid */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {['patient', 'receptionist', 'doctor', 'nurse', 'admin'].includes(user.role) && (
          <div className="clinic-card p-5 space-y-2">
            <div className="flex items-center justify-between text-inkMuted">
              <span className="text-xs font-medium uppercase tracking-wider">Appointments</span>
              <CalendarDays className="h-4 w-4 text-forest-700" />
            </div>
            <p className="font-serif text-3xl font-semibold text-forest-900">{appts.length}</p>
            <p className="text-xs text-inkMuted">
              {appts.filter((a) => a.status === 'scheduled' || a.status === 'checked_in').length}{' '}
              upcoming / active
            </p>
          </div>
        )}

        {['patient', 'doctor', 'nurse', 'admin'].includes(user.role) && (
          <div className="clinic-card p-5 space-y-2">
            <div className="flex items-center justify-between text-inkMuted">
              <span className="text-xs font-medium uppercase tracking-wider">Encounters</span>
              <Stethoscope className="h-4 w-4 text-forest-700" />
            </div>
            <p className="font-serif text-3xl font-semibold text-forest-900">
              {encounters.length}
            </p>
            <p className="text-xs text-inkMuted">
              {encounters.filter((e) => e.status !== 'completed' && e.status !== 'cancelled').length}{' '}
              in progress
            </p>
          </div>
        )}

        {['patient', 'doctor', 'nurse', 'lab_technician', 'admin'].includes(user.role) && (
          <div className="clinic-card p-5 space-y-2">
            <div className="flex items-center justify-between text-inkMuted">
              <span className="text-xs font-medium uppercase tracking-wider">Lab Orders</span>
              <FlaskConical className="h-4 w-4 text-forest-700" />
            </div>
            <p className="font-serif text-3xl font-semibold text-forest-900">{labs.length}</p>
            <p className="text-xs text-inkMuted">
              {labs.filter((l) => l.status !== 'verified' && l.status !== 'cancelled').length}{' '}
              awaiting verification
            </p>
          </div>
        )}

        {['patient', 'billing_officer', 'admin'].includes(user.role) && (
          <div className="clinic-card p-5 space-y-2">
            <div className="flex items-center justify-between text-inkMuted">
              <span className="text-xs font-medium uppercase tracking-wider">
                Balance Due
              </span>
              <CreditCard className="h-4 w-4 text-forest-700" />
            </div>
            <p className="font-serif text-3xl font-semibold text-forest-900">
              ${(outstandingCents / 100).toFixed(2)}
            </p>
            <p className="text-xs text-inkMuted">{invoices.length} total invoices</p>
          </div>
        )}

        <div className="clinic-card p-5 space-y-2">
          <div className="flex items-center justify-between text-inkMuted">
            <span className="text-xs font-medium uppercase tracking-wider">Security Posture</span>
            <ShieldCheck className="h-4 w-4 text-forest-700" />
          </div>
          <p className="font-serif text-xl font-semibold text-forest-900">Consent Enforced</p>
          <p className="text-xs text-inkMuted">
            Server-side RBAC, IDOR checks &amp; audit logging active
          </p>
        </div>
      </div>

      {/* Upcoming Appointments Preview */}
      {appts.length > 0 && (
        <div className="clinic-card overflow-hidden">
          <div className="px-5 py-4 border-b border-borderHair flex items-center justify-between">
            <h3 className="font-semibold text-sm text-forest-900">Recent &amp; Scheduled Visits</h3>
            <button
              type="button"
              onClick={() => onNavigate('appointments')}
              className="text-xs font-semibold text-forest-800 hover:underline"
            >
              View all →
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-canvas text-xs uppercase tracking-wider text-inkMuted">
                <tr>
                  <th className="px-5 py-3">Patient</th>
                  <th className="px-5 py-3">Provider</th>
                  <th className="px-5 py-3">Time (UTC)</th>
                  <th className="px-5 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-borderHair">
                {appts.slice(0, 5).map((a) => (
                  <tr key={a.id} className="hover:bg-canvas/50">
                    <td className="px-5 py-3 font-medium">
                      {a.patientFirstName} {a.patientLastName}{' '}
                      <span className="font-mono text-xs text-inkMuted">({a.patientMrn})</span>
                    </td>
                    <td className="px-5 py-3 text-inkMuted">{a.providerName}</td>
                    <td className="px-5 py-3 font-mono text-xs">
                      {new Date(a.startsAt).toISOString().slice(0, 16).replace('T', ' ')}
                    </td>
                    <td className="px-5 py-3">
                      <span className="inline-flex rounded-full bg-forest-50 border border-borderHair px-2.5 py-0.5 text-xs font-medium text-forest-800">
                        {a.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
