'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, ShieldAlert, UserCog } from 'lucide-react';
import { apiFetch, ApiClientError } from '@/lib/api';
import type { AuthUser } from '@/lib/auth-context';

export function GovernanceTab({ user }: { user: AuthUser }) {
  const qc = useQueryClient();
  const [outcomeFilter, setOutcomeFilter] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [staffForm, setStaffForm] = useState({
    fullName: '',
    email: '',
    password: '',
    role: 'doctor',
    specialty: '',
    departmentId: '',
  });

  const auditQuery = useQuery({
    queryKey: ['audit-logs', outcomeFilter],
    queryFn: () =>
      apiFetch<{ success: boolean; data: any[] }>(
        `/admin/audit-logs${outcomeFilter ? `?outcome=${outcomeFilter}` : ''}`
      ),
    enabled: user.role === 'admin',
  });

  const notificationsQuery = useQuery({
    queryKey: ['notifications'],
    queryFn: () => apiFetch<{ success: boolean; data: any[] }>('/admin/notifications'),
  });

  const deptsQuery = useQuery({
    queryKey: ['departments'],
    queryFn: () => apiFetch<{ success: boolean; data: any[] }>('/departments', { skipAuth: true }),
    enabled: user.role === 'admin',
  });

  const retryNotification = useMutation({
    mutationFn: (id: string) => apiFetch(`/admin/notifications/${id}/retry`, { method: 'POST' }),
    onSuccess: () => {
      setMsg('Notification dispatch retried.');
      void qc.invalidateQueries({ queryKey: ['notifications'] });
    },
  });

  const createStaff = useMutation({
    mutationFn: () => apiFetch('/admin/users', { method: 'POST', body: JSON.stringify(staffForm) }),
    onSuccess: () => {
      setMsg('Staff account created.');
      setStaffForm({ fullName: '', email: '', password: '', role: 'doctor', specialty: '', departmentId: '' });
    },
    onError: (e) => setMsg(e instanceof ApiClientError ? e.message : 'Failed to create staff'),
  });

  const audits = auditQuery.data?.data ?? [];
  const notifications = notificationsQuery.data?.data ?? [];
  const departments = deptsQuery.data?.data ?? [];

  return (
    <div className="space-y-6">
      {msg && (
        <div className="rounded-lg border border-borderHair bg-forest-50 px-4 py-3 text-sm text-forest-900">
          {msg}
        </div>
      )}

      {user.role === 'admin' && (
        <>
          {/* Staff Provisioning */}
          <div className="clinic-card p-5 space-y-3">
            <div className="flex items-center gap-2 font-semibold text-sm text-forest-900">
              <UserCog className="h-4 w-4" />
              Provision Hospital Staff Account
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <input
                placeholder="Full name"
                className="clinic-input"
                value={staffForm.fullName}
                onChange={(e) => setStaffForm({ ...staffForm, fullName: e.target.value })}
              />
              <input
                placeholder="Email"
                type="email"
                className="clinic-input"
                value={staffForm.email}
                onChange={(e) => setStaffForm({ ...staffForm, email: e.target.value })}
              />
              <input
                placeholder="Initial password (min 8 chars)"
                type="password"
                className="clinic-input"
                value={staffForm.password}
                onChange={(e) => setStaffForm({ ...staffForm, password: e.target.value })}
              />
              <select
                className="clinic-input"
                value={staffForm.role}
                onChange={(e) => setStaffForm({ ...staffForm, role: e.target.value })}
              >
                <option value="doctor">Doctor</option>
                <option value="nurse">Nurse</option>
                <option value="receptionist">Receptionist</option>
                <option value="lab_technician">Lab Technician</option>
                <option value="billing_officer">Billing Officer</option>
                <option value="admin">Hospital Admin</option>
              </select>
              {staffForm.role === 'doctor' && (
                <>
                  <select
                    className="clinic-input"
                    value={staffForm.departmentId}
                    onChange={(e) => setStaffForm({ ...staffForm, departmentId: e.target.value })}
                  >
                    <option value="">Department...</option>
                    {departments.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                  <input
                    placeholder="Specialty"
                    className="clinic-input"
                    value={staffForm.specialty}
                    onChange={(e) => setStaffForm({ ...staffForm, specialty: e.target.value })}
                  />
                </>
              )}
            </div>
            <button
              type="button"
              disabled={!staffForm.email || !staffForm.password || !staffForm.fullName}
              onClick={() => createStaff.mutate()}
              className="clinic-btn-primary"
            >
              Create Staff Account
            </button>
          </div>

          {/* Audit Logs */}
          <div className="clinic-card overflow-hidden">
            <div className="px-5 py-4 border-b border-borderHair flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <ShieldAlert className="h-4 w-4 text-forest-700" />
                <h3 className="font-semibold text-sm text-forest-900">Immutable Audit Log</h3>
              </div>
              <select
                className="clinic-input w-40 py-1.5 text-xs"
                value={outcomeFilter}
                onChange={(e) => setOutcomeFilter(e.target.value)}
              >
                <option value="">All outcomes</option>
                <option value="allow">Allow only</option>
                <option value="deny">Deny only</option>
              </select>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-canvas uppercase tracking-wider text-inkMuted">
                  <tr>
                    <th className="px-4 py-3">Action</th>
                    <th className="px-4 py-3">Actor Role</th>
                    <th className="px-4 py-3">Outcome</th>
                    <th className="px-4 py-3">Reason</th>
                    <th className="px-4 py-3">Timestamp</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-borderHair">
                  {audits.map((a) => (
                    <tr key={a.id}>
                      <td className="px-4 py-2.5 font-mono font-medium">{a.action}</td>
                      <td className="px-4 py-2.5">{a.actorRole}</td>
                      <td className="px-4 py-2.5">
                        <span
                          className={`inline-flex rounded-full px-2 py-0.5 font-semibold ${
                            a.outcome === 'deny'
                              ? 'bg-terracotta-100 text-terracotta-600'
                              : 'bg-forest-50 text-forest-800'
                          }`}
                        >
                          {a.outcome}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-inkMuted">{a.reason ?? '—'}</td>
                      <td className="px-4 py-2.5 font-mono">
                        {new Date(a.createdAt).toISOString().slice(0, 19).replace('T', ' ')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* Sandbox Notification Outbox */}
      <div className="clinic-card overflow-hidden">
        <div className="px-5 py-4 border-b border-borderHair flex items-center gap-2">
          <Bell className="h-4 w-4 text-forest-700" />
          <h3 className="font-semibold text-sm text-forest-900">Sandbox Email / SMS Notification Outbox</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-canvas uppercase tracking-wider text-inkMuted">
              <tr>
                <th className="px-4 py-3">Channel</th>
                <th className="px-4 py-3">Recipient</th>
                <th className="px-4 py-3">Subject</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-borderHair">
              {notifications.map((n) => (
                <tr key={n.id}>
                  <td className="px-4 py-2.5 uppercase font-mono">{n.channel}</td>
                  <td className="px-4 py-2.5">{n.recipientContact}</td>
                  <td className="px-4 py-2.5">{n.subject}</td>
                  <td className="px-4 py-2.5 font-semibold">{n.status}</td>
                  <td className="px-4 py-2.5 text-right">
                    {n.status !== 'sent' && (
                      <button
                        type="button"
                        onClick={() => retryNotification.mutate(n.id)}
                        className="font-semibold text-forest-800 hover:underline"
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
      </div>
    </div>
  );
}
