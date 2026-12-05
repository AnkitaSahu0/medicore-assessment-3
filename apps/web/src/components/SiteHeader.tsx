'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Menu, X, ArrowRight, LogOut } from 'lucide-react';
import { useAuth } from '@/lib/auth-context';

export function SiteHeader() {
  const { user, logout } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <header className="sticky top-0 z-40 border-b border-borderHair bg-canvas/95 backdrop-blur">
      <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3.5 sm:px-6 lg:px-8">
        <Link href="/" className="flex items-center gap-2.5 group">
          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-forest-900 text-canvas transition group-hover:bg-forest-800">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path
                d="M10 3h4v7h7v4h-7v7h-4v-7H3v-4h7V3z"
                fill="currentColor"
              />
            </svg>
          </span>
          <div>
            <span className="block font-serif text-xl font-semibold tracking-tight text-forest-900 leading-none">
              MediCore
            </span>
            <span className="block text-[11px] font-medium tracking-wider uppercase text-inkMuted">
              Clinical Care System
            </span>
          </div>
        </Link>

        <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-inkMuted">
          <a href="#departments" className="hover:text-forest-900 transition">
            Departments
          </a>
          <a href="#specialists" className="hover:text-forest-900 transition">
            Specialists
          </a>
          <a href="#workflows" className="hover:text-forest-900 transition">
            Care Pathways
          </a>
          <a href="#governance" className="hover:text-forest-900 transition">
            Consent &amp; FHIR
          </a>
        </nav>

        <div className="hidden md:flex items-center gap-3">
          {user ? (
            <>
              <Link href="/portal" className="clinic-btn-primary">
                Open Care Portal
                <ArrowRight className="h-4 w-4" />
              </Link>
              <button type="button" onClick={() => void logout()} className="clinic-btn-secondary">
                Sign Out
              </button>
            </>
          ) : (
            <>
              <Link href="/login" className="clinic-btn-secondary">
                Sign In
              </Link>
              <Link href="/register" className="clinic-btn-primary">
                Patient Registration
              </Link>
            </>
          )}
        </div>

        <div className="flex md:hidden items-center gap-2">
          {user && (
            <button
              type="button"
              onClick={() => void logout()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-borderHair bg-white px-2.5 py-2 text-xs font-semibold text-terracotta-600 hover:bg-terracotta-100 transition"
              aria-label="Sign Out"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Sign Out</span>
            </button>
          )}
          <button
            type="button"
            className="rounded-lg border border-borderHair bg-white p-2 text-ink"
            onClick={() => setMobileOpen((prev) => !prev)}
            aria-label="Toggle navigation menu"
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <div className="md:hidden border-t border-borderHair bg-surface px-4 py-4 space-y-3">
          <div className="flex flex-col gap-2 text-sm font-medium text-ink">
            <a href="#departments" onClick={() => setMobileOpen(false)} className="py-1.5">
              Departments
            </a>
            <a href="#specialists" onClick={() => setMobileOpen(false)} className="py-1.5">
              Specialists
            </a>
            <a href="#workflows" onClick={() => setMobileOpen(false)} className="py-1.5">
              Care Pathways
            </a>
            <a href="#governance" onClick={() => setMobileOpen(false)} className="py-1.5">
              Consent &amp; FHIR
            </a>
          </div>
          <div className="pt-2 border-t border-borderHair flex flex-col gap-2">
            {user ? (
              <>
                <Link
                  href="/portal"
                  onClick={() => setMobileOpen(false)}
                  className="clinic-btn-primary w-full"
                >
                  Open Care Portal
                </Link>
                <button
                  type="button"
                  onClick={() => {
                    setMobileOpen(false);
                    void logout();
                  }}
                  className="clinic-btn-secondary w-full"
                >
                  Sign Out
                </button>
              </>
            ) : (
              <>
                <Link
                  href="/login"
                  onClick={() => setMobileOpen(false)}
                  className="clinic-btn-secondary w-full"
                >
                  Sign In
                </Link>
                <Link
                  href="/register"
                  onClick={() => setMobileOpen(false)}
                  className="clinic-btn-primary w-full"
                >
                  Patient Registration
                </Link>
              </>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
