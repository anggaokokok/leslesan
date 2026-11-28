'use client'

import { useState } from 'react'
import { login } from '@/server/actions/auth'

/**
 * Credentials login form (email + password).
 *
 * Server action `login` establishes the signed httpOnly cookie and redirects
 * by role. Client only surfaces validation/rate-limit errors.
 */
export default function LoginPage() {
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  async function handleSubmit(formData: FormData): Promise<void> {
    setPending(true)
    setError(null)
    try {
      const result = await login(
        String(formData.get('email') ?? ''),
        String(formData.get('password') ?? ''),
      )
      if (result?.error) {
        setError(result.error)
        setPending(false)
      }
      // On success login() calls redirect() which throws — leave pending true.
    } catch (err) {
      // Re-throw Next.js redirect errors so navigation still completes.
      if (
        err !== null &&
        typeof err === 'object' &&
        'digest' in err &&
        typeof (err as { digest?: unknown }).digest === 'string' &&
        (err as { digest: string }).digest.startsWith('NEXT_REDIRECT')
      ) {
        throw err
      }
      setError(err instanceof Error ? err.message : 'Login gagal. Coba lagi.')
      setPending(false)
    }
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-sm flex-col justify-center p-6">
      <h1 className="mb-1 text-2xl font-semibold">Masuk — Les Lesan</h1>
      <p className="mb-4 text-sm text-gray-600">Gunakan email dan password akun Anda.</p>

      <form action={handleSubmit} className="flex flex-col gap-3">
        <label className="flex flex-col gap-1 text-sm">
          Email
          <input
            name="email"
            type="email"
            autoComplete="email"
            required
            className="rounded border px-3 py-2"
            placeholder="nama@contoh.com"
          />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Password
          <input
            name="password"
            type="password"
            autoComplete="current-password"
            required
            className="rounded border px-3 py-2"
            placeholder="••••••••"
          />
        </label>
        <button
          type="submit"
          disabled={pending}
          className="rounded bg-blue-600 px-3 py-2 text-white disabled:opacity-60"
        >
          {pending ? 'Masuk…' : 'Masuk'}
        </button>
      </form>

      {error !== null && (
        <p role="alert" className="mt-3 text-sm text-red-600">
          {error}
        </p>
      )}
    </main>
  )
}
