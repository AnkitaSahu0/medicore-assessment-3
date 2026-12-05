'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CreditCard } from 'lucide-react';
import { apiFetch, ApiClientError } from '@/lib/api';
import type { AuthUser } from '@/lib/auth-context';

export function BillingTab({ user }: { user: AuthUser }) {
  const qc = useQueryClient();
  const [msg, setMsg] = useState<string | null>(null);
  const [newInv, setNewInv] = useState({
    patientId: '',
    description: 'Outpatient Consultation',
    category: 'consultation',
    unitPriceDollars: '150.00',
    dueDate: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
  });

  const invoicesQuery = useQuery({
    queryKey: ['invoices'],
    queryFn: () => apiFetch<{ success: boolean; data: any[] }>('/billing/invoices'),
  });

  const patientsQuery = useQuery({
    queryKey: ['patients'],
    queryFn: () => apiFetch<{ success: boolean; data: any[] }>('/patients'),
    enabled: user.role !== 'patient',
  });

  const createInvoice = useMutation({
    mutationFn: () =>
      apiFetch('/billing/invoices', {
        method: 'POST',
        body: JSON.stringify({
          patientId: newInv.patientId,
          dueDate: newInv.dueDate,
          items: [
            {
              description: newInv.description,
              category: newInv.category,
              quantity: 1,
              unitPriceCents: Math.round(Number(newInv.unitPriceDollars) * 100),
            },
          ],
        }),
      }),
    onSuccess: () => {
      setMsg('Invoice issued and patient notification queued.');
      void qc.invalidateQueries({ queryKey: ['invoices'] });
    },
    onError: (e) => setMsg(e instanceof ApiClientError ? e.message : 'Failed to issue invoice'),
  });

  const payInvoice = useMutation({
    mutationFn: ({ id, amountCents }: { id: string; amountCents: number }) =>
      apiFetch(`/billing/invoices/${id}/payments`, {
        method: 'POST',
        body: JSON.stringify({
          amountCents,
          method: 'card_sandbox',
          idempotencyKey: `pay-${id}-${amountCents}`,
        }),
      }),
    onSuccess: () => {
      setMsg('Sandbox payment recorded and invoice settled.');
      void qc.invalidateQueries({ queryKey: ['invoices'] });
    },
    onError: (e) => setMsg(e instanceof ApiClientError ? e.message : 'Payment failed'),
  });

  const invoices = invoicesQuery.data?.data ?? [];
  const patients = patientsQuery.data?.data ?? [];

  return (
    <div className="space-y-6">
      {msg && (
        <div className="rounded-lg border border-borderHair bg-forest-50 px-4 py-3 text-sm text-forest-900">
          {msg}
        </div>
      )}

      {(user.role === 'billing_officer' || user.role === 'admin') && (
        <div className="clinic-card p-5 space-y-3">
          <h3 className="font-semibold text-sm text-forest-900">Issue Patient Invoice</h3>
          <div className="grid gap-3 sm:grid-cols-4">
            <select
              className="clinic-input"
              value={newInv.patientId}
              onChange={(e) => setNewInv({ ...newInv, patientId: e.target.value })}
            >
              <option value="">Patient...</option>
              {patients.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.firstName} {p.lastName}
                </option>
              ))}
            </select>
            <input
              placeholder="Line item description"
              className="clinic-input"
              value={newInv.description}
              onChange={(e) => setNewInv({ ...newInv, description: e.target.value })}
            />
            <input
              placeholder="Amount ($)"
              type="number"
              step="0.01"
              className="clinic-input"
              value={newInv.unitPriceDollars}
              onChange={(e) => setNewInv({ ...newInv, unitPriceDollars: e.target.value })}
            />
            <button
              type="button"
              disabled={!newInv.patientId}
              onClick={() => createInvoice.mutate()}
              className="clinic-btn-primary"
            >
              Issue Invoice
            </button>
          </div>
        </div>
      )}

      <div className="clinic-card overflow-hidden">
        <div className="px-5 py-4 border-b border-borderHair flex items-center gap-2">
          <CreditCard className="h-4 w-4 text-forest-700" />
          <h3 className="font-semibold text-sm text-forest-900">Billing &amp; Payments Ledger</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-canvas text-xs uppercase tracking-wider text-inkMuted">
              <tr>
                <th className="px-4 py-3">Invoice #</th>
                <th className="px-4 py-3">Patient</th>
                <th className="px-4 py-3">Total</th>
                <th className="px-4 py-3">Paid</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-borderHair">
              {invoices.map((inv) => {
                const balance = Math.max(0, inv.totalCents - inv.paidCents);
                return (
                  <tr key={inv.id}>
                    <td className="px-4 py-3 font-mono text-xs font-semibold">{inv.invoiceNumber}</td>
                    <td className="px-4 py-3 text-xs">
                      {inv.patientFirstName} {inv.patientLastName}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs">${(inv.totalCents / 100).toFixed(2)}</td>
                    <td className="px-4 py-3 font-mono text-xs">${(inv.paidCents / 100).toFixed(2)}</td>
                    <td className="px-4 py-3">
                      <span className="inline-flex rounded-full bg-forest-50 border border-borderHair px-2.5 py-0.5 text-xs font-medium text-forest-800">
                        {inv.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      {balance > 0 && inv.status !== 'void' && (
                        <button
                          type="button"
                          onClick={() => payInvoice.mutate({ id: inv.id, amountCents: balance })}
                          className="text-xs font-semibold text-forest-800 hover:underline"
                        >
                          Pay ${(balance / 100).toFixed(2)} (Sandbox)
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
