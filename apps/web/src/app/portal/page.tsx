'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useAuth } from '@/lib/auth-context';
import { PortalShell, type PortalTabId } from '@/components/portal/PortalShell';
import { OverviewTab } from '@/components/portal/OverviewTab';
import { AppointmentsTab } from '@/components/portal/AppointmentsTab';
import { PatientsConsentTab } from '@/components/portal/PatientsConsentTab';
import { ClinicalTab } from '@/components/portal/ClinicalTab';
import { LabsTab } from '@/components/portal/LabsTab';
import { BillingTab } from '@/components/portal/BillingTab';
import { InteropAnalyticsTab } from '@/components/portal/InteropAnalyticsTab';
import { GovernanceTab } from '@/components/portal/GovernanceTab';

export default function PortalPage() {
  const router = useRouter();
  const { user, loading, logout } = useAuth();
  const [activeTab, setActiveTab] = useState<PortalTabId>('overview');

  useEffect(() => {
    if (!loading && !user) {
      router.replace('/login');
    }
  }, [loading, user, router]);

  if (loading || !user) {
    return (
      <div className="min-h-screen bg-canvas flex items-center justify-center p-6">
        <div className="clinic-card p-6 text-sm text-inkMuted">
          Verifying session and role permissions...
        </div>
      </div>
    );
  }

  return (
    <PortalShell
      user={user}
      activeTab={activeTab}
      onSelectTab={setActiveTab}
      onLogout={async () => {
        await logout();
        router.push('/login');
      }}
    >
      {activeTab === 'overview' && <OverviewTab user={user} onNavigate={setActiveTab} />}
      {activeTab === 'appointments' && <AppointmentsTab user={user} />}
      {activeTab === 'patients' && <PatientsConsentTab user={user} />}
      {activeTab === 'clinical' && <ClinicalTab user={user} />}
      {activeTab === 'labs' && <LabsTab user={user} />}
      {activeTab === 'billing' && <BillingTab user={user} />}
      {activeTab === 'interop' && <InteropAnalyticsTab />}
      {activeTab === 'governance' && <GovernanceTab user={user} />}
    </PortalShell>
  );
}
