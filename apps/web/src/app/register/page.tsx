'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { ArrowLeft, AlertCircle, UserPlus } from 'lucide-react';
import { apiFetch, ApiClientError } from '@/lib/api';
import { useAuth, type AuthUser } from '@/lib/auth-context';

const registerSchema = z.object({
  firstName: z.string().trim().min(1, 'First name is required'),
  lastName: z.string().trim().min(1, 'Last name is required'),
  email: z.string().email('Valid email required'),
  password: z
    .string()
    .min(8, 'Minimum 8 characters')
    .regex(/[A-Z]/, 'Must include at least one uppercase letter')
    .regex(/[0-9]/, 'Must include at least one number'),
  dateOfBirth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD'),
  gender: z.enum(['female', 'male', 'non_binary', 'prefer_not_to_say']),
  bloodGroup: z.string().max(12).optional(),
  phone: z.string().trim().min(7, 'Phone number required'),
  address: z.string().trim().min(5, 'Residential address required'),
  emergencyContactName: z.string().trim().min(2, 'Emergency contact name required'),
  emergencyContactPhone: z.string().trim().min(7, 'Emergency contact phone required'),
  allergies: z.string().optional(),
  insuranceProvider: z.string().optional(),
  insurancePolicyNo: z.string().optional(),
});

type RegisterValues = z.infer<typeof registerSchema>;

export default function RegisterPage() {
  const router = useRouter();
  const { setSession } = useAuth();
  const [serverError, setServerError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<RegisterValues>({
    resolver: zodResolver(registerSchema),
    defaultValues: {
      gender: 'prefer_not_to_say',
    },
  });

  const onSubmit = async (values: RegisterValues) => {
    setServerError(null);
    try {
      const res = await apiFetch<{
        success: boolean;
        data: { user: AuthUser; accessToken: string };
      }>('/auth/register', {
        method: 'POST',
        skipAuth: true,
        body: JSON.stringify(values),
      });

      setSession(res.data.user, res.data.accessToken);
      router.push('/portal');
    } catch (err) {
      if (err instanceof ApiClientError) {
        setServerError(err.message);
      } else {
        setServerError('Registration failed. Please verify the API connection.');
      }
    }
  };

  return (
    <div className="min-h-screen bg-canvas py-10 px-4 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-3xl space-y-6">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-inkMuted hover:text-forest-900 transition"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to MediCore Home
        </Link>

        <div className="clinic-card p-6 sm:p-10 space-y-6">
          <div className="space-y-1.5 border-b border-borderHair pb-5">
            <div className="inline-flex h-10 w-10 items-center justify-center rounded-lg bg-forest-900 text-canvas">
              <UserPlus className="h-4 w-4" />
            </div>
            <h1 className="font-serif text-3xl font-semibold text-forest-900">
              Patient Registration
            </h1>
            <p className="text-sm text-inkMuted">
              Create your synthetic patient profile and Medical Record Number (MRN). Initial care
              and billing consents can be adjusted anytime inside your portal.
            </p>
          </div>

          {serverError && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-lg border border-terracotta-600/30 bg-terracotta-100 px-3.5 py-3 text-sm text-terracotta-600"
            >
              <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
              <span>{serverError}</span>
            </div>
          )}

          <form onSubmit={handleSubmit(onSubmit)} className="space-y-5" noValidate>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-sm font-medium mb-1">First Name</label>
                <input className="clinic-input" {...register('firstName')} />
                {errors.firstName && (
                  <p className="mt-1 text-xs text-terracotta-600">{errors.firstName.message}</p>
                )}
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">Last Name</label>
                <input className="clinic-input" {...register('lastName')} />
                {errors.lastName && (
                  <p className="mt-1 text-xs text-terracotta-600">{errors.lastName.message}</p>
                )}
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-sm font-medium mb-1">Email</label>
                <input type="email" className="clinic-input" {...register('email')} />
                {errors.email && (
                  <p className="mt-1 text-xs text-terracotta-600">{errors.email.message}</p>
                )}
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">Password</label>
                <input
                  type="password"
                  placeholder="Min 8 chars, 1 uppercase, 1 digit"
                  className="clinic-input"
                  {...register('password')}
                />
                {errors.password && (
                  <p className="mt-1 text-xs text-terracotta-600">{errors.password.message}</p>
                )}
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <div>
                <label className="block text-sm font-medium mb-1">Date of Birth</label>
                <input type="date" className="clinic-input" {...register('dateOfBirth')} />
                {errors.dateOfBirth && (
                  <p className="mt-1 text-xs text-terracotta-600">{errors.dateOfBirth.message}</p>
                )}
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">Gender</label>
                <select className="clinic-input" {...register('gender')}>
                  <option value="female">Female</option>
                  <option value="male">Male</option>
                  <option value="non_binary">Non-binary</option>
                  <option value="prefer_not_to_say">Prefer not to say</option>
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">Blood Group (optional)</label>
                <input placeholder="e.g. O+" className="clinic-input" {...register('bloodGroup')} />
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-sm font-medium mb-1">Phone</label>
                <input className="clinic-input" {...register('phone')} />
                {errors.phone && (
                  <p className="mt-1 text-xs text-terracotta-600">{errors.phone.message}</p>
                )}
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">Allergies (optional)</label>
                <input
                  placeholder="e.g. Penicillin or None reported"
                  className="clinic-input"
                  {...register('allergies')}
                />
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium mb-1">Address</label>
              <input className="clinic-input" {...register('address')} />
              {errors.address && (
                <p className="mt-1 text-xs text-terracotta-600">{errors.address.message}</p>
              )}
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-sm font-medium mb-1">Emergency Contact Name</label>
                <input className="clinic-input" {...register('emergencyContactName')} />
                {errors.emergencyContactName && (
                  <p className="mt-1 text-xs text-terracotta-600">
                    {errors.emergencyContactName.message}
                  </p>
                )}
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">Emergency Contact Phone</label>
                <input className="clinic-input" {...register('emergencyContactPhone')} />
                {errors.emergencyContactPhone && (
                  <p className="mt-1 text-xs text-terracotta-600">
                    {errors.emergencyContactPhone.message}
                  </p>
                )}
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-sm font-medium mb-1">
                  Insurance Provider (optional)
                </label>
                <input className="clinic-input" {...register('insuranceProvider')} />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">Policy Number (optional)</label>
                <input className="clinic-input" {...register('insurancePolicyNo')} />
              </div>
            </div>

            <div className="pt-2 flex flex-col sm:flex-row items-center justify-between gap-4">
              <p className="text-xs text-inkMuted">
                Already registered?{' '}
                <Link href="/login" className="font-semibold text-forest-800 hover:underline">
                  Sign in here
                </Link>
              </p>
              <button
                type="submit"
                disabled={isSubmitting}
                className="clinic-btn-primary w-full sm:w-auto px-6 py-2.5"
              >
                {isSubmitting ? 'Creating record...' : 'Complete Registration'}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
