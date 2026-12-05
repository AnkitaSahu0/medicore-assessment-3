'use client';

import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { BarChart3, FileCode2 } from 'lucide-react';
import { apiFetch, ApiClientError } from '@/lib/api';

export function InteropAnalyticsTab() {
  const [selectedPatientId, setSelectedPatientId] = useState('');
  const [fhirJson, setFhirJson] = useState<string>('');
  const [fhirError, setFhirError] = useState<string | null>(null);

  const analyticsQuery = useQuery({
    queryKey: ['admin-analytics'],
    queryFn: () => apiFetch<{ success: boolean; data: any }>('/admin/analytics/overview'),
  });

  const patientsQuery = useQuery({
    queryKey: ['patients'],
    queryFn: () => apiFetch<{ success: boolean; data: any[] }>('/patients'),
  });

  const syncLogsQuery = useQuery({
    queryKey: ['fhir-logs'],
    queryFn: () => apiFetch<{ success: boolean; data: any[] }>('/fhir/exchange/logs'),
  });

  const exportFhir = useMutation({
    mutationFn: (patientId: string) => apiFetch(`/fhir/Patient/${patientId}`),
    onSuccess: (data) => {
      setFhirError(null);
      setFhirJson(JSON.stringify(data, null, 2));
    },
    onError: (e) => {
      setFhirJson('');
      setFhirError(e instanceof ApiClientError ? e.message : 'FHIR export failed');
    },
  });

  const analytics = analyticsQuery.data?.data;
  const patients = patientsQuery.data?.data ?? [];
  const syncLogs = syncLogsQuery.data?.data ?? [];

  return (
    <div className="space-y-6">
      {/* Operational Analytics */}
      <div className="clinic-card p-6 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <BarChart3 className="h-5 w-5 text-forest-800" />
            <h2 className="font-serif text-xl font-semibold text-forest-900">
              Operational Analytics (Non-Diagnostic Telemetry)
            </h2>
          </div>
          {analytics && (
            <span className="font-mono text-xs px-2.5 py-1 rounded bg-surfaceMuted text-inkMuted">
              source: {analytics.analyticsSource}
            </span>
          )}
        </div>

        {analytics && (
          <div className="grid gap-4 sm:grid-cols-3 lg:grid-cols-6">
            <div className="rounded-lg border border-borderHair bg-canvas/50 p-3.5">
              <p className="text-[11px] uppercase text-inkMuted">Appointments</p>
              <p className="font-serif text-2xl font-semibold text-forest-900">
                {analytics.counts.totalAppointments}
              </p>
            </div>
            <div className="rounded-lg border border-borderHair bg-canvas/50 p-3.5">
              <p className="text-[11px] uppercase text-inkMuted">Active Encounters</p>
              <p className="font-serif text-2xl font-semibold text-forest-900">
                {analytics.counts.activeEncounters}
              </p>
            </div>
            <div className="rounded-lg border border-borderHair bg-canvas/50 p-3.5">
              <p className="text-[11px] uppercase text-inkMuted">Pending Labs</p>
              <p className="font-serif text-2xl font-semibold text-forest-900">
                {analytics.counts.pendingLabOrders}
              </p>
            </div>
            <div className="rounded-lg border border-borderHair bg-canvas/50 p-3.5">
              <p className="text-[11px] uppercase text-inkMuted">Total Billed</p>
              <p className="font-serif text-2xl font-semibold text-forest-900">
                ${(analytics.counts.totalBilledCents / 100).toFixed(0)}
              </p>
            </div>
            <div className="rounded-lg border border-borderHair bg-canvas/50 p-3.5">
              <p className="text-[11px] uppercase text-inkMuted">Collected</p>
              <p className="font-serif text-2xl font-semibold text-forest-900">
                ${(analytics.counts.totalCollectedCents / 100).toFixed(0)}
              </p>
            </div>
            <div className="rounded-lg border border-borderHair bg-canvas/50 p-3.5">
              <p className="text-[11px] uppercase text-inkMuted">Blocked Accesses</p>
              <p className="font-serif text-2xl font-semibold text-terracotta-600">
                {analytics.counts.deniedAccessAttempts}
              </p>
            </div>
          </div>
        )}
      </div>

      {/* HL7 FHIR R4 Export & Sync */}
      <div className="clinic-card p-6 space-y-4">
        <div className="flex items-center gap-2">
          <FileCode2 className="h-5 w-5 text-forest-800" />
          <h3 className="font-serif text-xl font-semibold text-forest-900">
            HL7 FHIR R4 Resource Exchange (Consent-Gated)
          </h3>
        </div>
        <div className="flex flex-col sm:flex-row gap-3">
          <select
            className="clinic-input sm:max-w-sm"
            value={selectedPatientId}
            onChange={(e) => setSelectedPatientId(e.target.value)}
          >
            <option value="">Select patient for FHIR R4 export...</option>
            {patients.map((p) => (
              <option key={p.id} value={p.id}>
                {p.firstName} {p.lastName} ({p.mrn})
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={!selectedPatientId}
            onClick={() => exportFhir.mutate(selectedPatientId)}
            className="clinic-btn-primary"
          >
            Export FHIR Patient Resource
          </button>
        </div>

        {fhirError && (
          <div className="rounded-lg border border-terracotta-600/30 bg-terracotta-100 px-4 py-3 text-sm text-terracotta-600">
            {fhirError}
          </div>
        )}

        {fhirJson && (
          <pre className="rounded-lg bg-forest-900 text-forest-100 p-4 text-xs font-mono overflow-x-auto">
            {fhirJson}
          </pre>
        )}

        {syncLogs.length > 0 && (
          <div className="pt-2">
            <p className="text-xs font-semibold uppercase tracking-wider text-inkMuted mb-2">
              Recent FHIR Sync Events ({syncLogs.length})
            </p>
            <div className="space-y-1.5 text-xs font-mono">
              {syncLogs.slice(0, 5).map((l) => (
                <div key={l.id} className="flex justify-between rounded bg-canvas px-3 py-2">
                  <span>
                    {l.resourceType} · {l.localResourceId}
                  </span>
                  <span>{l.status}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
