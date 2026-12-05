'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowRight,
  Building2,
  CalendarClock,
  FileCheck2,
  FlaskConical,
  LockKeyhole,
  Phone,
  ShieldCheck,
  Stethoscope,
} from 'lucide-react';
import { SiteHeader } from '@/components/SiteHeader';
import { apiFetch, getApiBase } from '@/lib/api';

interface Department {
  id: string;
  code: string;
  name: string;
  description: string;
  floorLocation: string;
  phoneExt: string;
}

interface Provider {
  id: string;
  fullName: string;
  departmentId: string;
  departmentName: string;
  specialty: string;
  licenseNumber: string;
  timezone: string;
  consultationFeeCents: number;
  slotDurationMinutes: number;
  bio: string;
  isAcceptingPatients: boolean;
}

export default function HomePage() {
  const [selectedDept, setSelectedDept] = useState<string>('ALL');

  const deptQuery = useQuery({
    queryKey: ['public-departments'],
    queryFn: () => apiFetch<{ success: boolean; data: Department[] }>('/departments', { skipAuth: true }),
  });

  const provQuery = useQuery({
    queryKey: ['public-providers'],
    queryFn: () => apiFetch<{ success: boolean; data: Provider[] }>('/providers', { skipAuth: true }),
  });

  const departments = deptQuery.data?.data ?? [];
  const providers = (provQuery.data?.data ?? []).filter(
    (p) => p.isAcceptingPatients && (selectedDept === 'ALL' || p.departmentId === selectedDept)
  );

  return (
    <div className="min-h-screen flex flex-col bg-canvas text-ink">
      <SiteHeader />

      <main className="flex-1">
        {/* Editorial Hero */}
        <section className="border-b border-borderHair bg-surface">
          <div className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8 lg:py-20">
            <div className="grid gap-12 lg:grid-cols-12 lg:items-center">
              <div className="lg:col-span-7 space-y-6">
                <div className="inline-flex items-center gap-2 rounded-full border border-borderHair bg-forest-50 px-3.5 py-1 text-xs font-medium text-forest-800">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  Synthetic Clinical Operations &amp; HL7 FHIR R4 Platform
                </div>

                <h1 className="font-serif text-4xl sm:text-5xl lg:text-[3.4rem] font-semibold tracking-tight text-forest-900 leading-[1.08]">
                  Coordinated hospital care, governed by verifiable patient consent.
                </h1>

                <p className="max-w-2xl text-base sm:text-lg text-inkMuted leading-relaxed">
                  MediCore unifies outpatient scheduling, nurse triage, clinician encounters,
                  laboratory verification, and billing in one role-scoped workspace—backed by
                  overlap-proof booking locks and an immutable access audit log.
                </p>

                <div className="flex flex-col sm:flex-row gap-3 pt-2">
                  <Link href="/register" className="clinic-btn-primary px-6 py-3 text-base">
                    Register as a Patient
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                  <Link href="/login" className="clinic-btn-secondary px-6 py-3 text-base">
                    Staff &amp; Patient Sign In
                  </Link>
                </div>

                <dl className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-6 border-t border-borderHair">
                  <div>
                    <dt className="text-xs uppercase tracking-wider text-inkMuted">Care Roles</dt>
                    <dd className="mt-1 font-serif text-2xl font-semibold text-forest-900">7 Portals</dd>
                  </div>
                  <div>
                    <dt className="text-xs uppercase tracking-wider text-inkMuted">Scheduling</dt>
                    <dd className="mt-1 font-serif text-2xl font-semibold text-forest-900">Zero Overlap</dd>
                  </div>
                  <div>
                    <dt className="text-xs uppercase tracking-wider text-inkMuted">Interoperability</dt>
                    <dd className="mt-1 font-serif text-2xl font-semibold text-forest-900">FHIR R4</dd>
                  </div>
                  <div>
                    <dt className="text-xs uppercase tracking-wider text-inkMuted">Compliance</dt>
                    <dd className="mt-1 font-serif text-2xl font-semibold text-forest-900">100% Audited</dd>
                  </div>
                </dl>
              </div>

              {/* Right Column: Live Clinic Desk Summary */}
              <div className="lg:col-span-5">
                <div className="clinic-card p-6 sm:p-7 bg-canvas/70 space-y-5">
                  <div className="flex items-center justify-between border-b border-borderHair pb-4">
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-wider text-forest-700">
                        Outpatient Clinic Desk
                      </p>
                      <h2 className="font-serif text-xl font-semibold text-forest-900 mt-0.5">
                        Active Service Lines
                      </h2>
                    </div>
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-forest-100 px-2.5 py-1 text-xs font-medium text-forest-800">
                      <span className="h-1.5 w-1.5 rounded-full bg-forest-700" />
                      Accepting Patients
                    </span>
                  </div>

                  {deptQuery.isLoading ? (
                    <div className="space-y-3">
                      {[1, 2, 3].map((i) => (
                        <div key={i} className="h-16 rounded-lg bg-surfaceMuted animate-pulse" />
                      ))}
                    </div>
                  ) : departments.length === 0 ? (
                    <p className="text-sm text-inkMuted py-4">
                      Start the MediCore API server on port 4000 to view live clinic directories.
                    </p>
                  ) : (
                    <ul className="space-y-3">
                      {departments.map((dept) => (
                        <li
                          key={dept.id}
                          className="rounded-lg border border-borderHair bg-white p-3.5 flex items-start justify-between gap-3"
                        >
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-[11px] font-semibold px-1.5 py-0.5 rounded bg-surfaceMuted text-forest-900">
                                {dept.code}
                              </span>
                              <span className="text-sm font-semibold text-ink">{dept.name}</span>
                            </div>
                            <p className="mt-1 text-xs text-inkMuted">{dept.floorLocation}</p>
                          </div>
                          <span className="inline-flex items-center gap-1 text-xs font-mono text-inkMuted shrink-0">
                            <Phone className="h-3 w-3" />
                            ext. {dept.phoneExt}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}

                  <div className="pt-2 flex items-center justify-between text-xs text-inkMuted">
                    <span>Need an outpatient visit?</span>
                    <Link href="/login" className="font-semibold text-forest-800 hover:underline">
                      Sign in to book slot →
                    </Link>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Core Workflows Strip */}
        <section id="workflows" className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
          <div className="max-w-2xl mb-10">
            <p className="text-xs font-semibold uppercase tracking-wider text-forest-700">
              End-to-End Clinical Architecture
            </p>
            <h2 className="mt-2 font-serif text-3xl font-semibold text-forest-900">
              Built for every team across the care continuum
            </h2>
          </div>

          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            <article className="clinic-card p-6 space-y-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-forest-50 text-forest-800">
                <CalendarClock className="h-5 w-5" />
              </div>
              <h3 className="font-semibold text-base text-forest-900">Conflict-Free Scheduling</h3>
              <p className="text-sm text-inkMuted leading-relaxed">
                Row-locked provider transactions and database constraints prevent overlapping doctor
                slots while promoting waitlisted patients automatically on cancellation.
              </p>
            </article>

            <article className="clinic-card p-6 space-y-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-forest-50 text-forest-800">
                <Stethoscope className="h-5 w-5" />
              </div>
              <h3 className="font-semibold text-base text-forest-900">Controlled Clinical Care</h3>
              <p className="text-sm text-inkMuted leading-relaxed">
                Structured nurse triage vitals, physician ICD-10 diagnoses, and state-enforced
                prescriptions (<span className="font-mono text-xs">draft → signed → dispensed</span>).
              </p>
            </article>

            <article className="clinic-card p-6 space-y-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-forest-50 text-forest-800">
                <FlaskConical className="h-5 w-5" />
              </div>
              <h3 className="font-semibold text-base text-forest-900">Verified Pathology &amp; Lab</h3>
              <p className="text-sm text-inkMuted leading-relaxed">
                Specimen chain tracking, reference-bound validation via FastAPI, and database
                patient-match guards eliminating cross-patient result misassociation.
              </p>
            </article>

            <article className="clinic-card p-6 space-y-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-forest-50 text-forest-800">
                <LockKeyhole className="h-5 w-5" />
              </div>
              <h3 className="font-semibold text-base text-forest-900">Consent &amp; Audit First</h3>
              <p className="text-sm text-inkMuted leading-relaxed">
                Granular patient consent scopes gate clinical notes, labs, billing, and HL7 FHIR R4
                exports. Every allow and deny decision is recorded server-side.
              </p>
            </article>
          </div>
        </section>

        {/* Departments & Specialists Directory */}
        <section id="departments" className="border-y border-borderHair bg-surface py-16">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-8">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-forest-700">
                  Hospital Directory
                </p>
                <h2 className="mt-1 font-serif text-3xl font-semibold text-forest-900" id="specialists">
                  Departments &amp; Attending Specialists
                </h2>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedDept('ALL')}
                  className={`rounded-full px-3.5 py-1.5 text-xs font-medium border transition ${
                    selectedDept === 'ALL'
                      ? 'bg-forest-900 text-white border-forest-900'
                      : 'bg-canvas text-inkMuted border-borderHair hover:text-ink'
                  }`}
                >
                  All Departments
                </button>
                {departments.map((d) => (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => setSelectedDept(d.id)}
                    className={`rounded-full px-3.5 py-1.5 text-xs font-medium border transition ${
                      selectedDept === d.id
                        ? 'bg-forest-900 text-white border-forest-900'
                        : 'bg-canvas text-inkMuted border-borderHair hover:text-ink'
                    }`}
                  >
                    {d.code} · {d.name.split('&')[0].trim()}
                  </button>
                ))}
              </div>
            </div>

            {provQuery.isLoading ? (
              <div className="grid gap-5 md:grid-cols-2">
                {[1, 2].map((i) => (
                  <div key={i} className="h-44 rounded-xl bg-surfaceMuted animate-pulse" />
                ))}
              </div>
            ) : (
              <div className="grid gap-5 md:grid-cols-2">
                {providers.map((prov) => (
                  <div key={prov.id} className="clinic-card p-6 flex flex-col justify-between gap-4">
                    <div className="space-y-2">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <span className="text-xs font-semibold uppercase tracking-wider text-forest-700">
                            {prov.departmentName}
                          </span>
                          <h3 className="font-serif text-2xl font-semibold text-forest-900">
                            {prov.fullName}
                          </h3>
                          <p className="text-sm font-medium text-inkMuted">{prov.specialty}</p>
                        </div>
                        <span className="font-mono text-xs px-2.5 py-1 rounded-md bg-canvas border border-borderHair text-ink">
                          {prov.licenseNumber}
                        </span>
                      </div>
                      <p className="text-sm text-inkMuted leading-relaxed pt-1">{prov.bio}</p>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-borderHair text-xs text-inkMuted">
                      <div className="flex items-center gap-4">
                        <span>
                          Slot: <strong className="text-ink">{prov.slotDurationMinutes} min</strong>
                        </span>
                        <span>
                          Consult:{' '}
                          <strong className="text-ink">
                            ${(prov.consultationFeeCents / 100).toFixed(2)}
                          </strong>
                        </span>
                        <span className="font-mono">{prov.timezone}</span>
                      </div>
                      <Link href="/login" className="font-semibold text-forest-800 hover:underline">
                        Schedule Visit →
                      </Link>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* Governance & Interoperability Band */}
        <section id="governance" className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
          <div className="rounded-2xl bg-forest-900 text-canvas p-8 sm:p-12 grid gap-8 lg:grid-cols-12 items-center">
            <div className="lg:col-span-8 space-y-4">
              <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-forest-100">
                <FileCheck2 className="h-4 w-4" />
                Interoperability &amp; Data Integrity
              </div>
              <h2 className="font-serif text-3xl font-semibold text-white">
                Designed for transparent hospital engineering and audit readiness.
              </h2>
              <p className="text-sm sm:text-base text-forest-100/85 max-w-2xl leading-relaxed">
                MediCore separates its Next.js presentation layer, Express transactional business
                API, PostgreSQL relational ledger, and FastAPI non-diagnostic analytics engine.
                Synthetic data only—never store real patient PHI in assessment environments.
              </p>
            </div>
            <div className="lg:col-span-4 flex flex-col sm:flex-row lg:flex-col gap-3">
              <Link
                href="/login"
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-white px-5 py-3 text-sm font-semibold text-forest-900 hover:bg-canvas transition"
              >
                Access Role Portal
                <ArrowRight className="h-4 w-4" />
              </Link>
              <a
                href={`${getApiBase()}/docs`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center justify-center gap-2 rounded-lg border border-white/25 px-5 py-3 text-sm font-medium text-white hover:bg-white/10 transition"
              >
                <Building2 className="h-4 w-4" />
                OpenAPI / Swagger Spec
              </a>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-borderHair bg-surface py-8">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-inkMuted">
          <div>
            <span className="font-serif text-sm font-semibold text-forest-900">MediCore</span> ·
            Hospital, Appointment &amp; Patient Care Management Platform (Synthetic Assessment Data)
          </div>
          <div className="flex items-center gap-5">
            <Link href="/login" className="hover:text-ink">
              Sign In
            </Link>
            <Link href="/register" className="hover:text-ink">
              Patient Registration
            </Link>
            <Link href="/portal" className="hover:text-ink">
              Care Portal
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
