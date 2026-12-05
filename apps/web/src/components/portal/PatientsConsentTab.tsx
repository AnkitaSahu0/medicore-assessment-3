'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ShieldCheck, ShieldOff, UserPlus } from 'lucide-react';
import { apiFetch, ApiClientError } from '@/lib/api';
import type { AuthUser } from '@/lib/auth-context';

const CONSENT_SCOPES = [
  { id: 'clinical_records', label: 'Clinical Encounters & Notes' },
  { id: 'lab_results', label: 'Laboratory Orders & Results' },
  { id: 'prescriptions', label: 'Medications & Prescriptions' },
  { id: 'fhir_exchange', label: 'HL7 FHIR R4 Exchange' },
  { id: 'billing_details', label: 'Billing & Insurance Details' },
] as const;

export function PatientsConsentTab({ user }: { user: AuthUser }) {
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const [selectedPatientId, setSelectedPatientId] = useState<string>(user.patientId ?? '');
  const [showNewForm, setShowNewForm] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const [newPatient, setNewPatient] = useState({
    firstName: '',
    lastName: '',
    email: '',
    dateOfBirth: '1992-05-10',
    gender: 'female',
    phone: '',
    address: '',
    emergencyContactName: '',
    emergencyContactPhone: '',
    allergies: 'None reported',
  });

  const patientsQuery = useQuery({
    queryKey: ['patients', search],
    queryFn: () =>
      apiFetch<{ success: boolean; data: any[] }>(
        `/patients${search ? `?q=${encodeURIComponent(search)}` : ''}`
      ),
  });

  const consentsQuery = useQuery({
    queryKey: ['consents', selectedPatientId],
    queryFn: () =>
      apiFetch<{ success: boolean; data: any[] }>(`/patients/${selectedPatientId}/consents`),
    enabled: Boolean(selectedPatientId),
  });

  const consentMutation = useMutation({
    mutationFn: ({
      patientId,
      scope,
      status,
    }: {
      patientId: string;
      scope: string;
      status: 'granted' | 'revoked';
    }) =>
      apiFetch(`/patients/${patientId}/consents`, {
        method: 'POST',
        body: JSON.stringify({
          scope,
          status,
          purpose: `Patient portal ${status} decision for ${scope}`,
        }),
      }),
    onSuccess: () => {
      setMsg('Consent policy updated and recorded in audit log.');
      void qc.invalidateQueries({ queryKey: ['consents', selectedPatientId] });
    },
    onError: (err) => {
      setMsg(err instanceof ApiClientError ? err.message : 'Consent update failed');
    },
  });

  const createPatientMutation = useMutation({
    mutationFn: () =>
      apiFetch('/patients', { method: 'POST', body: JSON.stringify(newPatient) }),
    onSuccess: () => {
      setMsg('New patient registered with MRN.');
      setShowNewForm(false);
      void qc.invalidateQueries({ queryKey: ['patients'] });
    },
    onError: (err) => {
      setMsg(err instanceof ApiClientError ? err.message : 'Could not register patient');
    },
  });

  const patients = patientsQuery.data?.data ?? [];
  const consents = consentsQuery.data?.data ?? [];

  const getLatestScopeStatus = (scope: string) => {
    const match = consents.find((c) => c.scope === scope);
    return match?.status ?? 'not_set';
  };

  return (
    <div className="space-y-6">
      {msg && (
        <div className="rounded-lg border border-forest-700/30 bg-forest-50 px-4 py-3 text-sm text-forest-900">
          {msg}
        </div>
      )}

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        {user.role !== 'patient' ? (
          <input
            type="search"
            placeholder="Search patient name or MRN..."
            className="clinic-input sm:max-w-xs"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        ) : (
          <h2 className="font-serif text-xl font-semibold text-forest-900">
            My Patient Profile &amp; Data Consents
          </h2>
        )}

        {(user.role === 'receptionist' || user.role === 'admin') && (
          <button
            type="button"
            onClick={() => setShowNewForm((p) => !p)}
            className="clinic-btn-primary"
          >
            <UserPlus className="h-4 w-4" />
            {showNewForm ? 'Close Form' : 'Register Walk-In Patient'}
          </button>
        )}
      </div>

      {showNewForm && (
        <div className="clinic-card p-6 space-y-4">
          <h3 className="font-semibold text-base text-forest-900">Register New Patient</h3>
          <div className="grid gap-3 sm:grid-cols-3">
            <input
              placeholder="First name"
              className="clinic-input"
              value={newPatient.firstName}
              onChange={(e) => setNewPatient({ ...newPatient, firstName: e.target.value })}
            />
            <input
              placeholder="Last name"
              className="clinic-input"
              value={newPatient.lastName}
              onChange={(e) => setNewPatient({ ...newPatient, lastName: e.target.value })}
            />
            <input
              placeholder="Email"
              type="email"
              className="clinic-input"
              value={newPatient.email}
              onChange={(e) => setNewPatient({ ...newPatient, email: e.target.value })}
            />
            <input
              type="date"
              className="clinic-input"
              value={newPatient.dateOfBirth}
              onChange={(e) => setNewPatient({ ...newPatient, dateOfBirth: e.target.value })}
            />
            <input
              placeholder="Phone"
              className="clinic-input"
              value={newPatient.phone}
              onChange={(e) => setNewPatient({ ...newPatient, phone: e.target.value })}
            />
            <input
              placeholder="Address"
              className="clinic-input"
              value={newPatient.address}
              onChange={(e) => setNewPatient({ ...newPatient, address: e.target.value })}
            />
            <input
              placeholder="Emergency Contact Name"
              className="clinic-input"
              value={newPatient.emergencyContactName}
              onChange={(e) =>
                setNewPatient({ ...newPatient, emergencyContactName: e.target.value })
              }
            />
            <input
              placeholder="Emergency Contact Phone"
              className="clinic-input"
              value={newPatient.emergencyContactPhone}
              onChange={(e) =>
                setNewPatient({ ...newPatient, emergencyContactPhone: e.target.value })
              }
            />
          </div>
          <button
            type="button"
            onClick={() => createPatientMutation.mutate()}
            disabled={createPatientMutation.isPending}
            className="clinic-btn-primary"
          >
            Create Patient Record
          </button>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="lg:col-span-7 clinic-card overflow-hidden">
          <div className="px-5 py-3.5 border-b border-borderHair text-sm font-semibold text-forest-900">
            Patient Directory ({patients.length})
          </div>
          <div className="divide-y divide-borderHair">
            {patients.map((p) => {
              const active = selectedPatientId === p.id;
              return (
                <div
                  key={p.id}
                  onClick={() => setSelectedPatientId(p.id)}
                  className={`p-4 cursor-pointer transition flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                    active ? 'bg-forest-50' : 'hover:bg-canvas/60'
                  }`}
                >
                  <div>
                    <div className="font-semibold text-ink">
                      {p.firstName} {p.lastName}
                    </div>
                    <div className="text-xs text-inkMuted flex flex-wrap gap-3 mt-0.5">
                      <span className="font-mono">{p.mrn}</span>
                      <span>DOB: {p.dateOfBirth}</span>
                      <span>{p.phone}</span>
                    </div>
                    {p.allergies && (
                      <p className="text-xs text-terracotta-600 mt-1">Allergies: {p.allergies}</p>
                    )}
                  </div>
                  <span className="text-xs font-semibold text-forest-800 shrink-0">
                    {active ? 'Selected' : 'Inspect →'}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Consent Management Panel */}
        <div className="lg:col-span-5 clinic-card p-5 space-y-4">
          <div>
            <h3 className="font-serif text-lg font-semibold text-forest-900">
              Consent-Aware Access Controls
            </h3>
            <p className="text-xs text-inkMuted mt-0.5">
              Revoking a scope immediately blocks clinical staff or FHIR access on the server.
            </p>
          </div>

          {!selectedPatientId ? (
            <p className="text-sm text-inkMuted">Select a patient to view consent scopes.</p>
          ) : (
            <div className="space-y-3">
              {CONSENT_SCOPES.map((s) => {
                const status = getLatestScopeStatus(s.id);
                const isGranted = status === 'granted';
                const canToggle = user.role === 'patient' || user.role === 'admin';
                return (
                  <div
                    key={s.id}
                    className="rounded-lg border border-borderHair bg-canvas/50 p-3 flex items-center justify-between gap-3"
                  >
                    <div>
                      <p className="text-sm font-medium text-ink">{s.label}</p>
                      <p className="text-[11px] font-mono text-inkMuted">
                        scope: {s.id} ·{' '}
                        <span className={isGranted ? 'text-forest-700 font-semibold' : 'text-terracotta-600 font-semibold'}>
                          {status}
                        </span>
                      </p>
                    </div>
                    {canToggle && (
                      <button
                        type="button"
                        onClick={() =>
                          consentMutation.mutate({
                            patientId: selectedPatientId,
                            scope: s.id,
                            status: isGranted ? 'revoked' : 'granted',
                          })
                        }
                        className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-semibold transition ${
                          isGranted
                            ? 'bg-terracotta-100 text-terracotta-600 hover:bg-terracotta-600 hover:text-white'
                            : 'bg-forest-100 text-forest-800 hover:bg-forest-900 hover:text-white'
                        }`}
                      >
                        {isGranted ? (
                          <>
                            <ShieldOff className="h-3.5 w-3.5" /> Revoke
                          </>
                        ) : (
                          <>
                            <ShieldCheck className="h-3.5 w-3.5" /> Grant
                          </>
                        )}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
