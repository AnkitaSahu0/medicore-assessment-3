import type { Metadata } from 'next';
import './globals.css';
import { QueryProvider } from '@/components/QueryProvider';
import { AuthProvider } from '@/lib/auth-context';

export const metadata: Metadata = {
  title: 'MediCore — Clinical Operations & Patient Care Platform',
  description:
    'Coordinated hospital scheduling, encounters, diagnostics, billing, consent governance, and HL7 FHIR R4 interoperability.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-canvas text-ink antialiased">
        <QueryProvider>
          <AuthProvider>{children}</AuthProvider>
        </QueryProvider>
      </body>
    </html>
  );
}
