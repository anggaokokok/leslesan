import type { Page } from '@playwright/test'
import { ADMIN_EMAIL, COACH_EMAIL, E2E_PASSWORD, OWNER_EMAIL } from './fixtures'

/**
 * Fill and submit the login form, then wait for post-login navigation.
 *
 * Args:
 *   page: Playwright page.
 *   email: Account email.
 *   password: Account password (defaults to the shared E2E password).
 *
 * Raises:
 *   AssertionError: When login does not leave /login.
 */
export async function loginAs(
  page: Page,
  email: string,
  password: string = E2E_PASSWORD,
): Promise<void> {
  await page.goto('/login')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Masuk', exact: true }).click()
  await page.waitForURL((url) => !url.pathname.startsWith('/login'), { timeout: 20_000 })
}

/** Login as the seeded ADMIN account. */
export async function loginAdmin(page: Page): Promise<void> {
  await loginAs(page, ADMIN_EMAIL)
}

/** Login as the seeded OWNER account. */
export async function loginOwner(page: Page): Promise<void> {
  await loginAs(page, OWNER_EMAIL)
}

/** Login as the seeded COACH account. */
export async function loginCoach(page: Page): Promise<void> {
  await loginAs(page, COACH_EMAIL)
}
