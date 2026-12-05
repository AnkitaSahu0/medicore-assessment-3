'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FlaskConical } from 'lucide-react';
import { apiFetch, ApiClientError } from '@/lib/api';
import type { AuthUser } from '@/lib/auth-context';

export function LabsTab({ user }: { user: AuthUser }) {
  const qc = useQueryClient();
  const [selectedOrder, setSelectedOrder] = useState<any | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [newOrder, setNewOrder] = useState({
    encounterId: '',
    testCode: 'CBC',
    testName: 'Complete Blood Count',
    specimenType: 'Whole Blood EDTA',
    priority: 'routine',
  });
  const [resultForm, setResultForm] = useState({
    valueNumeric: '',
    valueText: '',
    unit: 'mg/dL',
    referenceLow: '',
    referenceHigh: '',
    technicianNotes: '',
  });

  const ordersQuery = useQuery({
    queryKey: ['lab-orders'],
    queryFn: () => apiFetch<{ success: boolean; data: any[] }>('/labs/orders'),
  });

  const encQuery = useQuery({
    queryKey: ['encounters'],
    queryFn: () => apiFetch<{ success: boolean; data: any[] }>('/encounters'),
    enabled: user.role === 'doctor',
  });

  const createOrder = useMutation({
    mutationFn: () => apiFetch('/labs/orders', { method: 'POST', body: JSON.stringify(newOrder) }),
    onSuccess: () => {
      setMsg('Laboratory order submitted.');
      void qc.invalidateQueries({ queryKey: ['lab-orders'] });
    },
    onError: (e) => setMsg(e instanceof ApiClientError ? e.message : 'Order failed'),
  });

  const updateStatus = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      apiFetch(`/labs/orders/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status }) }),
    onSuccess: () => {
      setMsg('Specimen status updated.');
      void qc.invalidateQueries({ queryKey: ['lab-orders'] });
    },
    onError: (e) => setMsg(e instanceof ApiClientError ? e.message : 'Update failed'),
  });

  const submitResult = useMutation({
    mutationFn: () =>
      apiFetch(`/labs/orders/${selectedOrder.id}/results`, {
        method: 'POST',
        body: JSON.stringify({
          patientId: selectedOrder.patientId,
          valueNumeric: resultForm.valueNumeric ? Number(resultForm.valueNumeric) : undefined,
          valueText: resultForm.valueText,
          unit: resultForm.unit,
          referenceLow: resultForm.referenceLow ? Number(resultForm.referenceLow) : undefined,
          referenceHigh: resultForm.referenceHigh ? Number(resultForm.referenceHigh) : undefined,
          technicianNotes: resultForm.technicianNotes,
          verifyNow: true,
        }),
      }),
    onSuccess: () => {
      setMsg('Lab result verified and patient notified.');
      setSelectedOrder(null);
      void qc.invalidateQueries({ queryKey: ['lab-orders'] });
    },
    onError: (e) => setMsg(e instanceof ApiClientError ? e.message : 'Verification failed'),
  });

  const orders = ordersQuery.data?.data ?? [];
  const encounters = encQuery.data?.data ?? [];

  return (
    <div className="space-y-6">
      {msg && (
        <div className="rounded-lg border border-borderHair bg-forest-50 px-4 py-3 text-sm text-forest-900">
          {msg}
        </div>
      )}

      {user.role === 'doctor' && (
        <div className="clinic-card p-5 space-y-3">
          <h3 className="font-semibold text-sm text-forest-900">Place Laboratory Order</h3>
          <div className="grid gap-3 sm:grid-cols-4">
            <select
              className="clinic-input"
              value={newOrder.encounterId}
              onChange={(e) => setNewOrder({ ...newOrder, encounterId: e.target.value })}
            >
              <option value="">Encounter...</option>
              {encounters.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.patientFirstName} {e.patientLastName} — {e.chiefComplaint.slice(0, 24)}
                </option>
              ))}
            </select>
            <input
              placeholder="Test code (e.g. CMP)"
              className="clinic-input font-mono"
              value={newOrder.testCode}
              onChange={(e) => setNewOrder({ ...newOrder, testCode: e.target.value })}
            />
            <input
              placeholder="Test name"
              className="clinic-input"
              value={newOrder.testName}
              onChange={(e) => setNewOrder({ ...newOrder, testName: e.target.value })}
            />
            <button
              type="button"
              disabled={!newOrder.encounterId}
              onClick={() => createOrder.mutate()}
              className="clinic-btn-primary"
            >
              Order Lab
            </button>
          </div>
        </div>
      )}

      <div className="clinic-card overflow-hidden">
        <div className="px-5 py-4 border-b border-borderHair flex items-center gap-2">
          <FlaskConical className="h-4 w-4 text-forest-700" />
          <h3 className="font-semibold text-sm text-forest-900">Laboratory Orders &amp; Verified Results</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-canvas text-xs uppercase tracking-wider text-inkMuted">
              <tr>
                <th className="px-4 py-3">Test</th>
                <th className="px-4 py-3">Patient</th>
                <th className="px-4 py-3">Priority</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Result</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-borderHair">
              {orders.map((o) => (
                <tr key={o.id}>
                  <td className="px-4 py-3">
                    <span className="font-mono text-xs font-semibold mr-1.5">{o.testCode}</span>
                    {o.testName}
                  </td>
                  <td className="px-4 py-3 text-xs">
                    {o.patientFirstName} {o.patientLastName}
                  </td>
                  <td className="px-4 py-3 uppercase text-xs font-semibold">{o.priority}</td>
                  <td className="px-4 py-3">
                    <span className="inline-flex rounded-full bg-forest-50 border border-borderHair px-2.5 py-0.5 text-xs font-medium text-forest-800">
                      {o.status}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-xs font-mono">
                    {o.resultValueText ? `${o.resultValueText} (${o.abnormalFlag})` : '—'}
                  </td>
                  <td className="px-4 py-3 text-right space-x-2">
                    {['lab_technician', 'nurse', 'admin'].includes(user.role) && o.status === 'ordered' && (
                      <button
                        type="button"
                        onClick={() => updateStatus.mutate({ id: o.id, status: 'collected' })}
                        className="text-xs font-semibold text-forest-800 hover:underline"
                      >
                        Mark Collected
                      </button>
                    )}
                    {['lab_technician', 'admin'].includes(user.role) &&
                      o.status !== 'verified' &&
                      o.status !== 'cancelled' && (
                        <button
                          type="button"
                          onClick={() => setSelectedOrder(o)}
                          className="text-xs font-semibold text-forest-800 hover:underline"
                        >
                          Enter Result
                        </button>
                      )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {selectedOrder && (
        <div className="clinic-card p-5 space-y-4">
          <h4 className="font-semibold text-sm text-forest-900">
            Verify Result for {selectedOrder.testName} ({selectedOrder.patientFirstName}{' '}
            {selectedOrder.patientLastName})
          </h4>
          <div className="grid gap-3 sm:grid-cols-3">
            <input
              placeholder="Numeric value"
              type="number"
              className="clinic-input"
              value={resultForm.valueNumeric}
              onChange={(e) => setResultForm({ ...resultForm, valueNumeric: e.target.value })}
            />
            <input
              placeholder="Formatted result text"
              className="clinic-input"
              value={resultForm.valueText}
              onChange={(e) => setResultForm({ ...resultForm, valueText: e.target.value })}
            />
            <input
              placeholder="Unit (e.g. mg/dL)"
              className="clinic-input"
              value={resultForm.unit}
              onChange={(e) => setResultForm({ ...resultForm, unit: e.target.value })}
            />
            <input
              placeholder="Ref Low"
              type="number"
              className="clinic-input"
              value={resultForm.referenceLow}
              onChange={(e) => setResultForm({ ...resultForm, referenceLow: e.target.value })}
            />
            <input
              placeholder="Ref High"
              type="number"
              className="clinic-input"
              value={resultForm.referenceHigh}
              onChange={(e) => setResultForm({ ...resultForm, referenceHigh: e.target.value })}
            />
            <input
              placeholder="QC / Technician notes"
              className="clinic-input"
              value={resultForm.technicianNotes}
              onChange={(e) => setResultForm({ ...resultForm, technicianNotes: e.target.value })}
            />
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={!resultForm.valueText || !resultForm.unit}
              onClick={() => submitResult.mutate()}
              className="clinic-btn-primary"
            >
              Verify &amp; Publish Result
            </button>
            <button
              type="button"
              onClick={() => setSelectedOrder(null)}
              className="clinic-btn-secondary"
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
