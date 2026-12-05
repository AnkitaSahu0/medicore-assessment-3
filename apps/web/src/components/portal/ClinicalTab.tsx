'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pill, Stethoscope, ClipboardPlus } from 'lucide-react';
import { apiFetch, ApiClientError } from '@/lib/api';
import type { AuthUser } from '@/lib/auth-context';

export function ClinicalTab({ user }: { user: AuthUser }) {
  const qc = useQueryClient();
  const [selectedEncounterId, setSelectedEncounterId] = useState('');
  const [msg, setMsg] = useState<string | null>(null);

  const [newEnc, setNewEnc] = useState({ patientId: '', providerId: '', chiefComplaint: '' });
  const [triage, setTriage] = useState({ bp: '120/80', hr: '76', temp: '36.8', spo2: '99', notes: '' });
  const [diag, setDiag] = useState({ icd10Code: '', description: '', severity: 'moderate' });
  const [rx, setRx] = useState({
    medicationName: '',
    dosage: '',
    frequency: '',
    durationDays: '30',
    quantity: '30',
    status: 'draft',
  });

  const encQuery = useQuery({
    queryKey: ['encounters'],
    queryFn: () => apiFetch<{ success: boolean; data: any[] }>('/encounters'),
  });
  const rxQuery = useQuery({
    queryKey: ['prescriptions'],
    queryFn: () => apiFetch<{ success: boolean; data: any[] }>('/prescriptions'),
  });
  const patientsQuery = useQuery({
    queryKey: ['patients'],
    queryFn: () => apiFetch<{ success: boolean; data: any[] }>('/patients'),
    enabled: user.role !== 'patient',
  });
  const providersQuery = useQuery({
    queryKey: ['providers'],
    queryFn: () => apiFetch<{ success: boolean; data: any[] }>('/providers', { skipAuth: true }),
    enabled: user.role !== 'patient',
  });

  const createEnc = useMutation({
    mutationFn: () => apiFetch('/encounters', { method: 'POST', body: JSON.stringify(newEnc) }),
    onSuccess: () => {
      setMsg('Clinical encounter created.');
      setNewEnc({ patientId: '', providerId: '', chiefComplaint: '' });
      void qc.invalidateQueries({ queryKey: ['encounters'] });
    },
    onError: (e) => setMsg(e instanceof ApiClientError ? e.message : 'Failed to create encounter'),
  });

  const submitTriage = useMutation({
    mutationFn: () =>
      apiFetch(`/encounters/${selectedEncounterId}/triage`, {
        method: 'PATCH',
        body: JSON.stringify({
          vitals: {
            bloodPressure: triage.bp,
            heartRateBpm: Number(triage.hr),
            temperatureC: Number(triage.temp),
            spo2Pct: Number(triage.spo2),
          },
          triageNotes: triage.notes,
        }),
      }),
    onSuccess: () => {
      setMsg('Nurse triage vitals saved.');
      void qc.invalidateQueries({ queryKey: ['encounters'] });
    },
    onError: (e) => setMsg(e instanceof ApiClientError ? e.message : 'Triage failed'),
  });

  const submitDiag = useMutation({
    mutationFn: () =>
      apiFetch(`/encounters/${selectedEncounterId}/diagnoses`, {
        method: 'POST',
        body: JSON.stringify(diag),
      }),
    onSuccess: () => {
      setMsg('ICD-10 diagnosis recorded.');
      setDiag({ icd10Code: '', description: '', severity: 'moderate' });
    },
    onError: (e) => setMsg(e instanceof ApiClientError ? e.message : 'Diagnosis failed'),
  });

  const createRx = useMutation({
    mutationFn: () =>
      apiFetch('/prescriptions', {
        method: 'POST',
        body: JSON.stringify({
          encounterId: selectedEncounterId,
          medicationName: rx.medicationName,
          dosage: rx.dosage,
          frequency: rx.frequency,
          durationDays: Number(rx.durationDays),
          quantity: Number(rx.quantity),
          status: rx.status,
        }),
      }),
    onSuccess: () => {
      setMsg('Prescription created.');
      setRx({ medicationName: '', dosage: '', frequency: '', durationDays: '30', quantity: '30', status: 'draft' });
      void qc.invalidateQueries({ queryKey: ['prescriptions'] });
    },
    onError: (e) => setMsg(e instanceof ApiClientError ? e.message : 'Prescription failed'),
  });

  const transitionRx = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      apiFetch(`/prescriptions/${id}/transition`, { method: 'PATCH', body: JSON.stringify({ status }) }),
    onSuccess: () => {
      setMsg('Prescription state transitioned.');
      void qc.invalidateQueries({ queryKey: ['prescriptions'] });
    },
    onError: (e) => setMsg(e instanceof ApiClientError ? e.message : 'Transition blocked'),
  });

  const encounters = encQuery.data?.data ?? [];
  const prescriptions = rxQuery.data?.data ?? [];
  const patients = patientsQuery.data?.data ?? [];
  const providers = (providersQuery.data?.data ?? []).filter((p) => p.isAcceptingPatients);

  return (
    <div className="space-y-6">
      {msg && (
        <div className="rounded-lg border border-borderHair bg-forest-50 px-4 py-3 text-sm text-forest-900">
          {msg}
        </div>
      )}

      {user.role !== 'patient' && (
        <div className="clinic-card p-5 space-y-3">
          <div className="flex items-center gap-2 font-semibold text-sm text-forest-900">
            <ClipboardPlus className="h-4 w-4" />
            Start New Clinical Encounter
          </div>
          <div className="grid gap-3 sm:grid-cols-4">
            <select
              className="clinic-input"
              value={newEnc.patientId}
              onChange={(e) => setNewEnc({ ...newEnc, patientId: e.target.value })}
            >
              <option value="">Patient...</option>
              {patients.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.firstName} {p.lastName}
                </option>
              ))}
            </select>
            <select
              className="clinic-input"
              value={newEnc.providerId}
              onChange={(e) => setNewEnc({ ...newEnc, providerId: e.target.value })}
            >
              <option value="">Attending Doctor...</option>
              {providers.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.fullName}
                </option>
              ))}
            </select>
            <input
              placeholder="Chief complaint"
              className="clinic-input"
              value={newEnc.chiefComplaint}
              onChange={(e) => setNewEnc({ ...newEnc, chiefComplaint: e.target.value })}
            />
            <button
              type="button"
              disabled={!newEnc.patientId || !newEnc.providerId || !newEnc.chiefComplaint}
              onClick={() => createEnc.mutate()}
              className="clinic-btn-primary"
            >
              Open Encounter
            </button>
          </div>
        </div>
      )}

      {/* Encounters List */}
      <div className="clinic-card overflow-hidden">
        <div className="px-5 py-4 border-b border-borderHair flex items-center gap-2">
          <Stethoscope className="h-4 w-4 text-forest-700" />
          <h3 className="font-semibold text-sm text-forest-900">Clinical Encounters</h3>
        </div>
        <div className="divide-y divide-borderHair">
          {encounters.map((enc) => (
            <div
              key={enc.id}
              onClick={() => setSelectedEncounterId(enc.id)}
              className={`p-4 cursor-pointer transition flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                selectedEncounterId === enc.id ? 'bg-forest-50' : 'hover:bg-canvas/50'
              }`}
            >
              <div>
                <div className="font-semibold text-sm text-ink">
                  {enc.patientFirstName} {enc.patientLastName}{' '}
                  <span className="font-mono text-xs text-inkMuted">({enc.patientMrn})</span>
                </div>
                <p className="text-xs text-inkMuted mt-0.5">
                  Provider: {enc.providerName} · Complaint: {enc.chiefComplaint}
                </p>
                {enc.vitalsJson && (
                  <p className="font-mono text-[11px] text-forest-800 mt-1">
                    BP {enc.vitalsJson.bloodPressure} · HR {enc.vitalsJson.heartRateBpm} bpm · SpO2{' '}
                    {enc.vitalsJson.spo2Pct}%
                  </p>
                )}
              </div>
              <span className="inline-flex rounded-full bg-white border border-borderHair px-2.5 py-0.5 text-xs font-medium text-forest-800 self-start sm:self-center">
                {enc.status}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Encounter Clinical Actions */}
      {selectedEncounterId && (user.role === 'nurse' || user.role === 'doctor') && (
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="clinic-card p-5 space-y-3">
            <h4 className="font-semibold text-sm text-forest-900">Nurse Triage &amp; Vitals</h4>
            <div className="grid grid-cols-2 gap-3">
              <input
                placeholder="BP (e.g. 120/80)"
                className="clinic-input"
                value={triage.bp}
                onChange={(e) => setTriage({ ...triage, bp: e.target.value })}
              />
              <input
                placeholder="Heart Rate (bpm)"
                className="clinic-input"
                value={triage.hr}
                onChange={(e) => setTriage({ ...triage, hr: e.target.value })}
              />
              <input
                placeholder="Temp (°C)"
                className="clinic-input"
                value={triage.temp}
                onChange={(e) => setTriage({ ...triage, temp: e.target.value })}
              />
              <input
                placeholder="SpO2 (%)"
                className="clinic-input"
                value={triage.spo2}
                onChange={(e) => setTriage({ ...triage, spo2: e.target.value })}
              />
            </div>
            <input
              placeholder="Triage assessment notes"
              className="clinic-input"
              value={triage.notes}
              onChange={(e) => setTriage({ ...triage, notes: e.target.value })}
            />
            <button type="button" onClick={() => submitTriage.mutate()} className="clinic-btn-primary">
              Save Triage Vitals
            </button>
          </div>

          {user.role === 'doctor' && (
            <div className="clinic-card p-5 space-y-4">
              <div className="space-y-2">
                <h4 className="font-semibold text-sm text-forest-900">Record ICD-10 Diagnosis</h4>
                <div className="grid grid-cols-3 gap-2">
                  <input
                    placeholder="ICD-10 (e.g. I10)"
                    className="clinic-input font-mono"
                    value={diag.icd10Code}
                    onChange={(e) => setDiag({ ...diag, icd10Code: e.target.value })}
                  />
                  <input
                    placeholder="Clinical description"
                    className="clinic-input col-span-2"
                    value={diag.description}
                    onChange={(e) => setDiag({ ...diag, description: e.target.value })}
                  />
                </div>
                <button type="button" onClick={() => submitDiag.mutate()} className="clinic-btn-secondary">
                  Add Diagnosis
                </button>
              </div>

              <div className="pt-3 border-t border-borderHair space-y-2">
                <h4 className="font-semibold text-sm text-forest-900">New Medication Order</h4>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    placeholder="Medication name"
                    className="clinic-input"
                    value={rx.medicationName}
                    onChange={(e) => setRx({ ...rx, medicationName: e.target.value })}
                  />
                  <input
                    placeholder="Dosage (e.g. 10 mg)"
                    className="clinic-input"
                    value={rx.dosage}
                    onChange={(e) => setRx({ ...rx, dosage: e.target.value })}
                  />
                  <input
                    placeholder="Frequency"
                    className="clinic-input"
                    value={rx.frequency}
                    onChange={(e) => setRx({ ...rx, frequency: e.target.value })}
                  />
                  <select
                    className="clinic-input"
                    value={rx.status}
                    onChange={(e) => setRx({ ...rx, status: e.target.value })}
                  >
                    <option value="draft">Save as Draft</option>
                    <option value="signed">Sign Immediately</option>
                  </select>
                </div>
                <button type="button" onClick={() => createRx.mutate()} className="clinic-btn-primary">
                  Issue Prescription
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Controlled Prescriptions Table */}
      <div className="clinic-card overflow-hidden">
        <div className="px-5 py-4 border-b border-borderHair flex items-center gap-2">
          <Pill className="h-4 w-4 text-forest-700" />
          <h3 className="font-semibold text-sm text-forest-900">
            Prescriptions (Controlled Workflow: draft → signed → dispensed)
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-canvas text-xs uppercase tracking-wider text-inkMuted">
              <tr>
                <th className="px-4 py-3">Medication</th>
                <th className="px-4 py-3">Patient</th>
                <th className="px-4 py-3">Regimen</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Workflow</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-borderHair">
              {prescriptions.map((item) => (
                <tr key={item.id}>
                  <td className="px-4 py-3 font-medium">
                    {item.medicationName} <span className="text-xs text-inkMuted">{item.dosage}</span>
                  </td>
                  <td className="px-4 py-3 text-xs">
                    {item.patientFirstName} {item.patientLastName}
                  </td>
                  <td className="px-4 py-3 text-xs text-inkMuted">
                    {item.frequency} · {item.durationDays}d
                  </td>
                  <td className="px-4 py-3">
                    <span className="inline-flex rounded-full bg-forest-50 border border-borderHair px-2.5 py-0.5 text-xs font-medium text-forest-800">
                      {item.status}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right space-x-2">
                    {user.role === 'doctor' && item.status === 'draft' && (
                      <button
                        type="button"
                        onClick={() => transitionRx.mutate({ id: item.id, status: 'signed' })}
                        className="text-xs font-semibold text-forest-800 hover:underline"
                      >
                        Sign Rx
                      </button>
                    )}
                    {['nurse', 'doctor', 'admin'].includes(user.role) && item.status === 'signed' && (
                      <button
                        type="button"
                        onClick={() => transitionRx.mutate({ id: item.id, status: 'dispensed' })}
                        className="text-xs font-semibold text-forest-800 hover:underline"
                      >
                        Dispense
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
