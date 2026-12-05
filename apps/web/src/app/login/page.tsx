'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Eye, EyeOff, Lock, ArrowLeft, AlertCircle } from 'lucide-react';
import { apiFetch, ApiClientError } from '@/lib/api';
import { useAuth, type AuthUser } from '@/lib/auth-context';

const loginSchema = z.object({
  email: z.string().email('Enter a valid hospital or patient email address'),
  password: z.string().min(1, 'Password is required'),
});

type LoginFormValues = z.infer<typeof loginSchema>;

export default function LoginPage() {
  const router = useRouter();
  const { setSession } = useAuth();
  const [showPassword, setShowPassword] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
  });

  const onSubmit = async (values: LoginFormValues) => {
    setServerError(null);
    try {
      const res = await apiFetch<{
        success: boolean;
        data: { user: AuthUser; accessToken: string };
      }>('/auth/login', {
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
        setServerError('Unable to reach the MediCore API server. Please try again.');
      }
    }
  };

  return (
    <div className="min-h-screen bg-canvas flex flex-col justify-center px-4 py-12 sm:px-6 lg:px-8">
      <div className="mx-auto w-full max-w-md space-y-6">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-inkMuted hover:text-forest-900 transition"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to MediCore Home
        </Link>

        <div className="clinic-card p-7 sm:p-9 space-y-6">
          <div className="space-y-2">
            <div className="inline-flex h-10 w-10 items-center justify-center rounded-lg bg-forest-900 text-canvas">
              <Lock className="h-4 w-4" />
            </div>
            <h1 className="font-serif text-3xl font-semibold text-forest-900">Sign in to MediCore</h1>
            <p className="text-sm text-inkMuted">
              Enter your assigned credentials to open your role-authorized care portal.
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

          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
            <div>
              <label htmlFor="email" className="block text-sm font-medium text-ink mb-1.5">
                Email address
              </label>
              <input
                id="email"
                type="email"
                autoComplete="email"
                placeholder="name@medicore.hospital"
                className="clinic-input"
                {...register('email')}
              />
              {errors.email && (
                <p className="mt-1 text-xs text-terracotta-600">{errors.email.message}</p>
              )}
            </div>

            <div>
              <label htmlFor="password" className="block text-sm font-medium text-ink mb-1.5">
                Password
              </label>
              <div className="relative">
                <input
                  id="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  placeholder="Enter your password"
                  className="clinic-input pr-10"
                  {...register('password')}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute inset-y-0 right-0 flex items-center pr-3 text-inkMuted hover:text-ink"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              {errors.password && (
                <p className="mt-1 text-xs text-terracotta-600">{errors.password.message}</p>
              )}
            </div>

            <button type="submit" disabled={isSubmitting} className="clinic-btn-primary w-full py-2.5">
              {isSubmitting ? 'Signing in...' : 'Sign In'}
            </button>
          </form>

          <div className="pt-4 border-t border-borderHair text-center text-sm text-inkMuted">
            New patient?{' '}
            <Link href="/register" className="font-semibold text-forest-800 hover:underline">
              Create a patient record
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
