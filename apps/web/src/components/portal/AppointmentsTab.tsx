'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, CalendarPlus, CheckCircle2, Clock } from 'lucide-react';
import { apiFetch, ApiClientError } from '@/lib/api';
import type { AuthUser } from '@/lib/auth-context';

export function AppointmentsTab({ user }: { user: AuthUser }) {
  const qc = useQueryClient();
  const [selectedProvider, setSelectedProvider] = useState('');
  const [selectedPatient, setSelectedPatient] = useState(user.patientId ?? '');
  const [selectedDate, setSelectedDate] = useState(
    new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
  );
  const [selectedSlot, setSelectedSlot] = useState<{ startsAt: string; endsAt: string } | null>(
    null
  );
  const [reason, setReason] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const providersQuery = useQuery({
    queryKey: ['providers'],
    queryFn: () => apiFetch<{ success: boolean; data: any[] }>('/providers', { skipAuth: true }),
  });

  const patientsQuery = useQuery({
    queryKey: ['patients'],
    queryFn: () => apiFetch<{ success: boolean; data: any[] }>('/patients'),
  });

  const apptsQuery = useQuery({
    queryKey: ['appointments'],
    queryFn: () => apiFetch<{ success: boolean; data: any[] }>('/appointments'),
  });

  const waitlistQuery = useQuery({
    queryKey: ['waiting-list'],
    queryFn: () => apiFetch<{ success: boolean; data: any[] }>('/appointments/waiting-list'),
  });

  const availabilityQuery = useQuery({
    queryKey: ['availability', selectedProvider, selectedDate],
    queryFn: () =>
      apiFetch<{ success: boolean; data: { slots: any[]; timezone: string } }>(
        `/appointments/availability?providerId=${selectedProvider}&date=${selectedDate}`
      ),
    enabled: Boolean(selectedProvider && selectedDate),
  });

  const bookMutation = useMutation({
    mutationFn: (payload: {
      patientId: string;
      providerId: string;
      startsAt: string;
      endsAt: string;
      reason: string;
      idempotencyKey: string;
    }) => apiFetch('/appointments', { method: 'POST', body: JSON.stringify(payload) }),
    onSuccess: () => {
      setFeedback({ type: 'ok', text: 'Appointment booked and confirmation email queued.' });
      setSelectedSlot(null);
      setReason('');
      void qc.invalidateQueries({ queryKey: ['appointments'] });
      void qc.invalidateQueries({ queryKey: ['availability'] });
    },
    onError: (err) => {
      setFeedback({
        type: 'err',
        text: err instanceof ApiClientError ? err.message : 'Could not book appointment.',
      });
    },
  });

  const statusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      apiFetch<{ success: boolean; waitlistOffered?: any }>(`/appointments/${id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      }),
    onSuccess: (res) => {
      const extra = res.waitlistOffered
        ? ' Next waitlisted patient has been notified of the opening.'
        : '';
      setFeedback({ type: 'ok', text: `Appointment status updated.${extra}` });
      void qc.invalidateQueries({ queryKey: ['appointments'] });
      void qc.invalidateQueries({ queryKey: ['waiting-list'] });
      void qc.invalidateQueries({ queryKey: ['availability'] });
    },
    onError: (err) => {
      setFeedback({
        type: 'err',
        text: err instanceof ApiClientError ? err.message : 'Status update failed.',
      });
    },
  });

  const waitlistMutation = useMutation({
    mutationFn: (payload: { patientId: string; providerId: string; preferredDate: string }) =>
      apiFetch('/appointments/waiting-list', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      setFeedback({ type: 'ok', text: 'Added patient to provider waiting list.' });
      void qc.invalidateQueries({ queryKey: ['waiting-list'] });
    },
    onError: (err) => {
      setFeedback({
        type: 'err',
        text: err instanceof ApiClientError ? err.message : 'Could not add to waiting list.',
      });
    },
  });

  const providers = (providersQuery.data?.data ?? []).filter((p) => p.isAcceptingPatients);
  const patients = patientsQuery.data?.data ?? [];
  const appts = apptsQuery.data?.data ?? [];
  const waitlist = waitlistQuery.data?.data ?? [];
  const slots = availabilityQuery.data?.data?.slots ?? [];

  const effectivePatientId = user.role === 'patient' ? (user.patientId ?? '') : selectedPatient;

  return (
    <div className="space-y-6">
      {feedback && (
        <div
          role="status"
          className={`flex items-start gap-2.5 rounded-lg border px-4 py-3 text-sm ${
            feedback.type === 'ok'
              ? 'border-forest-700/30 bg-forest-50 text-forest-900'
              : 'border-terracotta-600/30 bg-terracotta-100 text-terracotta-600'
          }`}
        >
          {feedback.type === 'ok' ? (
            <CheckCircle2 className="h-4 w-4 mt-0.5 shrink-0" />
          ) : (
            <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Booking Panel */}
      <div className="clinic-card p-6 space-y-5">
        <div className="flex items-center gap-2">
          <CalendarPlus className="h-5 w-5 text-forest-800" />
          <h2 className="font-serif text-xl font-semibold text-forest-900">
            Schedule Outpatient Visit (Overlap-Protected)
          </h2>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          {user.role !== 'patient' && (
            <div>
              <label className="block text-xs font-medium uppercase tracking-wider text-inkMuted mb-1.5">
                Patient
              </label>
              <select
                className="clinic-input"
                value={selectedPatient}
                onChange={(e) => setSelectedPatient(e.target.value)}
              >
                <option value="">Select patient...</option>
                {patients.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.firstName} {p.lastName} ({p.mrn})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium uppercase tracking-wider text-inkMuted mb-1.5">
              Attending Provider
            </label>
            <select
              className="clinic-input"
              value={selectedProvider}
              onChange={(e) => {
                setSelectedProvider(e.target.value);
                setSelectedSlot(null);
              }}
            >
              <option value="">Select specialist...</option>
              {providers.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.fullName} — {p.specialty}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium uppercase tracking-wider text-inkMuted mb-1.5">
              Clinic Date (UTC)
            </label>
            <input
              type="date"
              className="clinic-input"
              value={selectedDate}
              onChange={(e) => {
                setSelectedDate(e.target.value);
                setSelectedSlot(null);
              }}
            />
          </div>
        </div>

        {selectedProvider && (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold uppercase tracking-wider text-inkMuted">
                Available Slots
              </p>
              {effectivePatientId && (
                <button
                  type="button"
                  onClick={() =>
                    waitlistMutation.mutate({
                      patientId: effectivePatientId,
                      providerId: selectedProvider,
                      preferredDate: selectedDate,
                    })
                  }
                  className="text-xs font-semibold text-forest-800 hover:underline"
                >
                  + Join Waiting List for this Date
                </button>
              )}
            </div>

            {availabilityQuery.isLoading ? (
              <p className="text-xs text-inkMuted">Loading provider schedule...</p>
            ) : slots.length === 0 ? (
              <p className="text-xs text-inkMuted">No configured clinic hours on this day.</p>
            ) : (
              <div className="grid grid-cols-3 sm:grid-cols-6 lg:grid-cols-8 gap-2">
                {slots.map((s) => {
                  const timeLabel = new Date(s.startsAt).toISOString().slice(11, 16);
                  const isSelected = selectedSlot?.startsAt === s.startsAt;
                  return (
                    <button
                      key={s.startsAt}
                      type="button"
                      disabled={!s.available}
                      onClick={() => setSelectedSlot({ startsAt: s.startsAt, endsAt: s.endsAt })}
                      className={`rounded-lg border px-2 py-2 text-xs font-mono transition ${
                        !s.available
                          ? 'bg-surfaceMuted text-inkMuted/50 border-borderHair line-through cursor-not-allowed'
                          : isSelected
                          ? 'bg-forest-900 text-white border-forest-900'
                          : 'bg-white text-ink border-borderHair hover:border-forest-700'
                      }`}
                    >
                      {timeLabel}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {selectedSlot && (
          <div className="pt-3 border-t border-borderHair flex flex-col sm:flex-row gap-3 items-end">
            <div className="flex-1 w-full">
              <label className="block text-xs font-medium text-inkMuted mb-1">
                Visit Reason
              </label>
              <input
                className="clinic-input"
                placeholder="e.g. Blood pressure follow-up or acute consultation"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </div>
            <button
              type="button"
              disabled={!effectivePatientId || reason.trim().length < 3 || bookMutation.isPending}
              onClick={() =>
                bookMutation.mutate({
                  patientId: effectivePatientId,
                  providerId: selectedProvider,
                  startsAt: selectedSlot.startsAt,
                  endsAt: selectedSlot.endsAt,
                  reason,
                  idempotencyKey: `ui-${effectivePatientId}-${selectedProvider}-${selectedSlot.startsAt}`,
                })
              }
              className="clinic-btn-primary w-full sm:w-auto shrink-0"
            >
              {bookMutation.isPending ? 'Locking slot...' : 'Confirm Booking'}
            </button>
          </div>
        )}
      </div>

      {/* Appointments Table */}
      <div className="clinic-card overflow-hidden">
        <div className="px-5 py-4 border-b border-borderHair flex items-center justify-between">
          <h3 className="font-semibold text-sm text-forest-900">Appointments Ledger</h3>
          <span className="text-xs text-inkMuted">{appts.length} records</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-canvas text-xs uppercase tracking-wider text-inkMuted">
              <tr>
                <th className="px-4 py-3">Patient</th>
                <th className="px-4 py-3">Provider &amp; Dept</th>
                <th className="px-4 py-3">Window (UTC)</th>
                <th className="px-4 py-3">Reason</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-borderHair">
              {appts.map((a) => (
                <tr key={a.id} className="hover:bg-canvas/50">
                  <td className="px-4 py-3 font-medium">
                    {a.patientFirstName} {a.patientLastName}
                    <div className="font-mono text-[11px] text-inkMuted">{a.patientMrn}</div>
                  </td>
                  <td className="px-4 py-3">
                    <div>{a.providerName}</div>
                    <div className="text-xs text-inkMuted">{a.departmentName}</div>
                  </td>
                  <td className="px-4 py-3 font-mono text-xs whitespace-nowrap">
                    {new Date(a.startsAt).toISOString().slice(0, 16).replace('T', ' ')}
                  </td>
                  <td className="px-4 py-3 text-xs text-inkMuted max-w-xs truncate">{a.reason}</td>
                  <td className="px-4 py-3">
                    <span className="inline-flex rounded-full bg-forest-50 border border-borderHair px-2.5 py-0.5 text-xs font-medium text-forest-800">
                      {a.status}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right space-x-2 whitespace-nowrap">
                    {user.role !== 'patient' && a.status === 'scheduled' && (
                      <button
                        type="button"
                        onClick={() => statusMutation.mutate({ id: a.id, status: 'checked_in' })}
                        className="text-xs font-semibold text-forest-800 hover:underline"
                      >
                        Check In
                      </button>
                    )}
                    {(a.status === 'scheduled' || a.status === 'checked_in') && (
                      <button
                        type="button"
                        onClick={() => statusMutation.mutate({ id: a.id, status: 'cancelled' })}
                        className="text-xs font-semibold text-terracotta-600 hover:underline"
                      >
                        Cancel
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Waiting List */}
      <div className="clinic-card overflow-hidden">
        <div className="px-5 py-4 border-b border-borderHair flex items-center gap-2">
          <Clock className="h-4 w-4 text-forest-700" />
          <h3 className="font-semibold text-sm text-forest-900">Active Waiting List</h3>
        </div>
        {waitlist.length === 0 ? (
          <p className="p-5 text-sm text-inkMuted">No patients currently waiting for slots.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-canvas text-xs uppercase tracking-wider text-inkMuted">
                <tr>
                  <th className="px-4 py-3">Patient</th>
                  <th className="px-4 py-3">Provider</th>
                  <th className="px-4 py-3">Preferred Date</th>
                  <th className="px-4 py-3">Priority</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-borderHair">
                {waitlist.map((w) => (
                  <tr key={w.id}>
                    <td className="px-4 py-3 font-medium">{w.patientName}</td>
                    <td className="px-4 py-3 text-inkMuted">{w.providerName}</td>
                    <td className="px-4 py-3 font-mono text-xs">{w.preferredDate}</td>
                    <td className="px-4 py-3 uppercase text-xs font-semibold">{w.priority}</td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${
                          w.status === 'offered'
                            ? 'bg-amberClinic-100 text-amberClinic-600'
                            : 'bg-surfaceMuted text-inkMuted'
                        }`}
                      >
                        {w.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
