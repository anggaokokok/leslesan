# Platform SaaS Kursus Olahraga & Musik — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Membangun platform SaaS multi-tenant untuk kursus olahraga dan musik dengan pencatatan penilaian cepat oleh pelatih, config kenaikan level per tenant, konsol owner, dan monitoring wali murid.

**Architecture:** Satu codebase Next.js App Router melayani PWA pelatih/wali dan web admin/owner. PostgreSQL via Prisma menyimpan event penilaian append-only dan policy JSON per tenant. Evaluator murni menghasilkan proyeksi ter-index yang dipakai semua tampilan; JSON tidak pernah di-query langsung.

**Tech Stack:** Next.js 15 (App Router), TypeScript strict, Prisma + PostgreSQL, Zod, Vitest + Testing Library, Tailwind CSS.

**Spec:** `docs/superpowers/specs/2026-11-27-saas-kursus-olahraga-musik-design.md`

> **Catatan cakupan:** Checklist di bawah menandai item **dalam rencana ini** sebagai selesai. Item di luar rencana — user provisioning, PWA, writer `EXAM`/`POINTS`, dan UI `createSession`/koreksi — adalah gap terpisah yang dikerjakan setelah rencana ini, bukan bagian dari checklist ini.

## Global Constraints

- Satu tenant = satu mekanisme (`EXAM` | `POINTS` | `MANUAL`) dan satu aturan approver; tangga level dan checklist per program.
- `approver(COACH)` wajib menjadi node terakhir; kenaikan level tidak pernah otomatis.
- Nilai disimpan sebagai angka; predikat dihitung dari config, tidak disimpan sebagai data.
- Riwayat append-only; koreksi adalah event baru dengan `supersedesId`, bukan edit di tempat.
- Setiap event menyimpan `policyVersion`; event lama tidak dievaluasi ulang dengan policy baru.
- Poin dihitung per jenjang dan reset setelah promosi; ujian memakai skor terbaik.
- Tenant `EXPIRED`/`SUSPENDED` bersifat read-only; kuota paket belum memblokir input di v1.
- Owner tidak mengakses data murid dan penilaian di dalam tenant.
- Daftar murid sesi berasal dari `Enrollment`, bukan pemilihan manual.

## Review Focus

- Cross-tenant leakage — admin tenant tidak boleh melihat data tenant lain → diuji di Task 2.
- Owner mengintip data murid — owner hanya boleh mengelola akun/langganan tenant → diuji di Task 2.
- Policy baru mengubah predikat historis — event lama harus tetap memakai `policyVersion` saat kejadian → diuji di Task 11.
- Koreksi menyebabkan poin dobel — koreksi harus menggantikan nilai, bukan menambah → diuji di Task 8.
- Tenant expired masih bisa input — input penilaian harus ditolak → diuji di Task 4.

---

## Fase 1 — Fondasi Multi-Tenant

### Task 1: Skema tenant, plan, user, dan role

**Files:**
- Create: `prisma/schema.prisma`
- Create: `prisma/migrations/20261127000000_init/migration.sql`
- Test: `tests/db/schema.test.ts`

**Interfaces:**
- Produces: `Tenant { id, name, slug, status, planId, expiresAt, createdAt }`, `Plan { id, name, maxStudents, maxCoaches }`, `User { id, email, role, tenantId }`, enum `TenantStatus { TRIAL ACTIVE EXPIRED SUSPENDED }`, enum `Role { OWNER ADMIN COACH PARENT }`.

- [x] **Step 1: Tulis test gagal**

```ts
it('membuat tenant TRIAL dan user ADMIN yang terhubung', async () => {
  const tenant = await db.tenant.create({ data: { name: 'Les Bintang', slug: 'les-bintang' } })
  const user = await db.user.create({ data: { email: 'admin@bintang.test', role: 'ADMIN', tenantId: tenant.id } })
  expect(tenant.status).toBe('TRIAL')
  expect(user.tenantId).toBe(tenant.id)
})
```

- [x] **Step 2: Jalankan test untuk memastikan gagal**

Run: `npx vitest run tests/db/schema.test.ts`
Expected: FAIL — tabel belum ada.

- [x] **Step 3: Definisikan model di `prisma/schema.prisma`**

Jalankan `npx prisma migrate dev --name init` untuk menghasilkan migration. `Tenant.status` default `TRIAL`; `User.tenantId` nullable hanya untuk `OWNER`.

- [x] **Step 4: Jalankan test untuk memastikan lulus**

Run: `npx vitest run tests/db/schema.test.ts`
Expected: PASS

- [x] **Step 5: Commit**

```bash
git add prisma/ tests/db/schema.test.ts
git commit -m "feat: add tenant, plan, user schema"
```

### Task 2: Tenant context dan authorization guards

**Files:**
- Create: `src/lib/auth/session.ts`
- Create: `src/lib/tenant/context.ts`
- Test: `tests/lib/auth/guards.test.ts`

**Interfaces:**
- Consumes: `Role`, `TenantStatus` dari Task 1.
- Produces: `type SessionUser = { id: string; role: Role; tenantId: string | null }`, `getSession(): Promise<SessionUser | null>`, `requireRole(...roles: Role[]): Promise<SessionUser>`, `requireTenant(): Promise<{ userId: string; tenantId: string }>`, `assertTenantAccess(user: SessionUser, tenantId: string): void`.

- [x] **Step 1: Tulis test gagal**

```ts
it('menolak admin mengakses tenant lain', () => {
  const user: SessionUser = { id: 'u1', role: 'ADMIN', tenantId: 'tenant-a' }
  expect(() => assertTenantAccess(user, 'tenant-b')).toThrow('FORBIDDEN')
})

it('owner tidak bisa mengakses data assessment tenant', async () => {
  const user: SessionUser = { id: 'o1', role: 'OWNER', tenantId: null }
  await expect(requireTenant()).rejects.toThrow('FORBIDDEN')
})
```

- [x] **Step 2: Jalankan test untuk memastikan gagal**

Run: `npx vitest run tests/lib/auth/guards.test.ts`
Expected: FAIL — fungsi belum ada.

- [x] **Step 3: Implementasi guards di `src/lib/auth/session.ts` dan `src/lib/tenant/context.ts`**

`assertTenantAccess` melempar `FORBIDDEN` bila `user.tenantId !== tenantId` dan role bukan `OWNER`. `requireTenant` melempar `FORBIDDEN` bila `tenantId === null`.

- [x] **Step 4: Jalankan test untuk memastikan lulus**

Run: `npx vitest run tests/lib/auth/guards.test.ts`
Expected: PASS

- [x] **Step 5: Commit**

```bash
git add src/lib/auth/session.ts src/lib/tenant/context.ts tests/lib/auth/guards.test.ts
git commit -m "feat: add tenant scoping and role guards"
```

### Task 3: Konsol owner — daftar tenant dan status langganan

**Files:**
- Create: `src/server/actions/tenant.ts`
- Create: `src/app/(platform)/tenants/page.tsx`
- Test: `tests/server/actions/tenant.test.ts`

**Interfaces:**
- Consumes: `requireRole`, `assertTenantAccess` dari Task 2.
- Produces: `listTenants(): Promise<Tenant[]>`, `createTenant(input: { name: string; slug: string }): Promise<Tenant>`, `setTenantStatus(tenantId: string, status: TenantStatus): Promise<Tenant>`, `assignPlan(tenantId: string, planId: string, expiresAt: Date): Promise<Tenant>`.

- [x] **Step 1: Tulis test gagal**

```ts
it('owner melihat semua tenant', async () => {
  const tenants = await listTenants(asOwner)
  expect(tenants.length).toBeGreaterThan(1)
})

it('admin ditolak saat memanggil listTenants', async () => {
  await expect(listTenants(asAdmin)).rejects.toThrow('FORBIDDEN')
})
```

- [x] **Step 2: Jalankan test untuk memastikan gagal**

Run: `npx vitest run tests/server/actions/tenant.test.ts`
Expected: FAIL — action belum ada.

- [x] **Step 3: Implementasi action dan halaman**

`listTenants` memanggil `requireRole('OWNER')`. Halaman menampilkan tabel tenant dengan kolom status, paket, kuota murid/pelatih, dan tanggal berakhir, serta tombol ubah status dan tombol buat tenant baru. Kuota v1 hanya ditampilkan, tidak memblokir input.

- [x] **Step 4: Jalankan test untuk memastikan lulus**

Run: `npx vitest run tests/server/actions/tenant.test.ts`
Expected: PASS

- [x] **Step 5: Commit**

```bash
git add src/server/actions/tenant.ts src/app/'(platform)'/tenants/page.tsx tests/server/actions/tenant.test.ts
git commit -m "feat: add owner tenant console"
```

### Task 4: Enforcement read-only tenant expired

**Files:**
- Create: `src/lib/subscription/guard.ts`
- Test: `tests/lib/subscription/guard.test.ts`

**Interfaces:**
- Consumes: `TenantStatus` dari Task 1.
- Produces: `assertTenantWritable(tenantId: string): Promise<void>` — melempar `TENANT_READ_ONLY` bila status `EXPIRED` atau `SUSPENDED`.

- [x] **Step 1: Tulis test gagal**

```ts
it('menolak input saat tenant expired', async () => {
  await expect(assertTenantWritable('tenant-expired')).rejects.toThrow('TENANT_READ_ONLY')
})

it('mengizinkan input saat tenant aktif', async () => {
  await expect(assertTenantWritable('tenant-active')).resolves.toBeUndefined()
})
```

- [x] **Step 2: Jalankan test untuk memastikan gagal**

Run: `npx vitest run tests/lib/subscription/guard.test.ts`
Expected: FAIL — guard belum ada.

- [x] **Step 3: Implementasi guard dan pasang di semua action penulisan**

`assertTenantWritable` membaca status tenant dari DB. Action di Task 7, 8, 10, 12 harus memanggilnya sebelum menulis.

- [x] **Step 4: Jalankan test untuk memastikan lulus**

Run: `npx vitest run tests/lib/subscription/guard.test.ts`
Expected: PASS

- [x] **Step 5: Commit**

```bash
git add src/lib/subscription/guard.ts tests/lib/subscription/guard.test.ts
git commit -m "feat: enforce read-only on expired tenants"
```

## Fase 2 — Input Pelatih

### Task 5: Skema program, kelas, level, dan checklist

**Files:**
- Modify: `prisma/schema.prisma`
- Create: `prisma/migrations/20261127010000_domain/migration.sql`
- Test: `tests/db/domain.test.ts`

**Interfaces:**
- Produces: `Program { id, tenantId, name, kind }`, enum `ProgramKind { SPORT MUSIC }`, `Kelas { id, tenantId, programId, name }`, `Enrollment { id, kelasId, studentId }`, `Student { id, tenantId, name, parentId }`, `ClassSession { id, kelasId, coachId, heldAt }`, `Level { id, programId, name, order }`, `ChecklistItem { id, programId, levelId, name, order }`.

- [x] **Step 1: Tulis test gagal**

```ts
it('program renang punya level dan checklist sendiri', async () => {
  const program = await db.program.create({ data: { tenantId: 't1', name: 'Renang', kind: 'SPORT' } })
  const level = await db.level.create({ data: { programId: program.id, name: 'Pemula 1', order: 1 } })
  const item = await db.checklistItem.create({ data: { programId: program.id, levelId: level.id, name: 'Gaya bebas', order: 1 } })
  expect(item.levelId).toBe(level.id)
})
```

- [x] **Step 2: Jalankan test untuk memastikan gagal**

Run: `npx vitest run tests/db/domain.test.ts`
Expected: FAIL — model belum ada.

- [x] **Step 3: Tambahkan model ke schema dan jalankan migrasi**

Run: `npx prisma migrate dev --name domain`

- [x] **Step 4: Jalankan test untuk memastikan lulus**

Run: `npx vitest run tests/db/domain.test.ts`
Expected: PASS

- [x] **Step 5: Commit**

```bash
git add prisma/ tests/db/domain.test.ts
git commit -m "feat: add program, class, level, checklist schema"
```

### Task 6: Setup program dan kelas oleh admin

**Files:**
- Create: `src/server/actions/program.ts`
- Create: `src/app/(tenant)/admin/programs/page.tsx`
- Test: `tests/server/actions/program.test.ts`

**Interfaces:**
- Consumes: `requireTenant`, `assertTenantAccess` dari Task 2, `assertTenantWritable` dari Task 4.
- Produces: `createProgram(input: { name: string; kind: ProgramKind }): Promise<Program>`, `addLevel(programId: string, name: string, order: number): Promise<Level>`, `addChecklistItem(programId: string, levelId: string, name: string, order: number): Promise<ChecklistItem>`, `createKelas(input: { programId: string; name: string }): Promise<Kelas>`, `enrollStudent(kelasId: string, studentId: string): Promise<Enrollment>`.

- [x] **Step 1: Tulis test gagal**

```ts
it('admin tidak bisa menambah level ke program tenant lain', async () => {
  await expect(addLevel('program-tenant-b', 'Pemula 1', 1)).rejects.toThrow('FORBIDDEN')
})
```

- [x] **Step 2: Jalankan test untuk memastikan gagal**

Run: `npx vitest run tests/server/actions/program.test.ts`
Expected: FAIL — action belum ada.

- [x] **Step 3: Implementasi action dengan tenant scoping**

Setiap action memanggil `requireTenant()` lalu `assertTenantAccess()` terhadap `tenantId` milik program/kelas yang disasar.

- [x] **Step 4: Jalankan test untuk memastikan lulus**

Run: `npx vitest run tests/server/actions/program.test.ts`
Expected: PASS

- [x] **Step 5: Commit**

```bash
git add src/server/actions/program.ts src/app/'(tenant)'/admin/programs/page.tsx tests/server/actions/program.test.ts
git commit -m "feat: add program and class setup actions"
```

### Task 7: Sesi dan roster murid dari enrollment

**Files:**
- Create: `src/server/actions/session.ts`
- Test: `tests/server/actions/session.test.ts`

**Interfaces:**
- Consumes: `requireTenant`, `assertTenantWritable` dari Task 4.
- Produces: `createSession(kelasId: string, coachId: string, heldAt: Date): Promise<ClassSession>`, `getSessionRoster(sessionId: string): Promise<Student[]>` — murid diambil dari `Enrollment` kelas yang bersangkutan, bukan input manual.

- [x] **Step 1: Tulis test gagal**

```ts
it('roster berasal dari enrollment, bukan daftar manual', async () => {
  const roster = await getSessionRoster('session-1')
  expect(roster.map(s => s.id)).toEqual(['student-1', 'student-2'])
})
```

- [x] **Step 2: Jalankan test untuk memastikan gagal**

Run: `npx vitest run tests/server/actions/session.test.ts`
Expected: FAIL — action belum ada.

- [x] **Step 3: Implementasi action**

`getSessionRoster` meng-query `Enrollment` where `kelasId = session.kelasId` lalu mengambil `Student` terkait.

- [x] **Step 4: Jalankan test untuk memastikan lulus**

Run: `npx vitest run tests/server/actions/session.test.ts`
Expected: PASS

- [x] **Step 5: Commit**

```bash
git add src/server/actions/session.ts tests/server/actions/session.test.ts
git commit -m "feat: add session roster from enrollment"
```

### Task 8: Input penilaian append-only dengan default checklist

**Files:**
- Modify: `prisma/schema.prisma` — tambah `AssessmentEvent`, `AssessmentKind`
- Create: `src/lib/assessment/event.ts`
- Create: `src/app/(tenant)/coach/sessions/[id]/page.tsx`
- Test: `tests/lib/assessment/event.test.ts`

**Interfaces:**
- Consumes: `getSessionRoster` dari Task 7, `assertTenantWritable` dari Task 4.
- Produces: `type AssessmentKind = 'SCORE' | 'CORRECTION' | 'EXAM' | 'POINTS' | 'PROMOTION'`, `recordScore(input: { sessionId, studentId, actorId, items: { checklistItemId: string; value: number }[], note?: string, policyVersion: number }): Promise<AssessmentEvent>`, `recordCorrection(input: { eventId: string; items: { checklistItemId: string; value: number }[]; actorId: string }): Promise<AssessmentEvent>`, `getDefaultScores(studentId: string, checklistItemIds: string[]): Promise<Record<string, number>>`.
- Helper test: sumPoints(studentId: string): Promise<number> — menjumlahkan payload event POINTS untuk student; didefinisikan lokal di file test.

- [x] **Step 1: Tulis test gagal**

```ts
it('koreksi membuat event baru, bukan mengubah event lama', async () => {
  const original = await recordScore(scoreInput)
  const correction = await recordCorrection({ eventId: original.id, items: [{ checklistItemId: 'c1', value: 8 }], actorId: 'coach-1' })
  expect(correction.kind).toBe('CORRECTION')
  expect(correction.supersedesId).toBe(original.id)
  const refetched = await db.assessmentEvent.findUnique({ where: { id: original.id } })
  expect(refetched.payload).toEqual(original.payload)
})

it('koreksi tidak menambah poin ganda', async () => {
  const before = await sumPoints('student-1')
  await recordCorrection({ eventId: 'event-1', items: [{ checklistItemId: 'c1', value: 8 }], actorId: 'coach-1' })
  expect(await sumPoints('student-1')).toBe(before)
})
```

- [x] **Step 2: Jalankan test untuk memastikan gagal**

Run: `npx vitest run tests/lib/assessment/event.test.ts`
Expected: FAIL — modul belum ada.

- [x] **Step 3: Implementasi event store**

`recordScore` menulis event `SCORE` dengan `payload` berisi array nilai dan `policyVersion`. `recordCorrection` menulis event `CORRECTION` dengan `supersedesId`. `getDefaultScores` mengambil nilai terakhir per checklist item dari event `SCORE` sebelumnya.

- [x] **Step 4: Jalankan test untuk memastikan lulus**

Run: `npx vitest run tests/lib/assessment/event.test.ts`
Expected: PASS

- [x] **Step 5: Commit**

```bash
git add prisma/ src/lib/assessment/event.ts src/app/'(tenant)'/coach/sessions/'[id]'/page.tsx tests/lib/assessment/event.test.ts
git commit -m "feat: add append-only assessment events"
```

## Fase 3 — Engine Policy

### Task 9: Skema policy tertutup dan validator

**Files:**
- Create: `src/lib/policy/schema.ts`
- Test: `tests/lib/policy/schema.test.ts`

**Interfaces:**
- Produces: `type PolicyNode = { type: 'threshold'; source: 'checklist_average' | 'exam_score'; min: number } | { type: 'sum'; source: 'points'; min: number } | { type: 'approver'; role: 'COACH' } | { type: 'and'; nodes: PolicyNode[] } | { type: 'or'; nodes: PolicyNode[] }`, `type PolicyDocument = { mechanism: 'EXAM' | 'POINTS' | 'MANUAL'; rule: PolicyNode; predicates: { label: string; min: number }[] }`, `policySchema: ZodType<PolicyDocument>`.

- [x] **Step 1: Tulis test gagal**

```ts
it('menolak node type yang tidak dikenal', () => {
  expect(() => policySchema.parse({ mechanism: 'POINTS', rule: { type: 'javascript', code: 'return true' }, predicates: [] })).toThrow()
})

it('menolak policy tanpa approver di akhir', () => {
  const doc = { mechanism: 'POINTS', rule: { type: 'sum', source: 'points', min: 60 }, predicates: [] }
  expect(() => policySchema.parse(doc)).toThrow()
})

it('menerima ketiga mekanisme', () => {
  for (const mechanism of ['EXAM', 'POINTS', 'MANUAL']) {
    expect(() => policySchema.parse({ mechanism, rule: { type: 'approver', role: 'COACH' }, predicates: [] })).not.toThrow()
  }
})
```

- [x] **Step 2: Jalankan test untuk memastikan gagal**

Run: `npx vitest run tests/lib/policy/schema.test.ts`
Expected: FAIL — schema belum ada.

- [x] **Step 3: Implementasi Zod schema**

Gunakan `z.discriminatedUnion` untuk `PolicyNode`. Tambahkan `.refine` yang memastikan node `approver` dengan `role: 'COACH'` muncul sebagai node terakhir pada cabang terdalam.

- [x] **Step 4: Jalankan test untuk memastikan lulus**

Run: `npx vitest run tests/lib/policy/schema.test.ts`
Expected: PASS

- [x] **Step 5: Commit**

```bash
git add src/lib/policy/schema.ts tests/lib/policy/schema.test.ts
git commit -m "feat: add closed policy schema"
```

### Task 10: Publish policy dan dry-run

**Files:**
- Modify: `prisma/schema.prisma` — tambah `Policy`
- Create: `src/lib/policy/publish.ts`
- Create: `src/app/(tenant)/admin/policy/page.tsx`
- Test: `tests/lib/policy/publish.test.ts`

**Interfaces:**
- Consumes: `policySchema` dari Task 9, `assertTenantWritable` dari Task 4.
- Produces: `validatePolicy(doc: unknown): PolicyDocument`, `dryRunPolicy(tenantId: string, doc: PolicyDocument): Promise<{ studentId: string; before: boolean; after: boolean }[]>`, `publishPolicy(tenantId: string, doc: PolicyDocument, effectiveFrom: Date): Promise<Policy>`.

- [x] **Step 1: Tulis test gagal**

```ts
it('dry-run menunjukkan perubahan tanpa menulis policy', async () => {
  const diff = await dryRunPolicy('tenant-1', validDoc)
  expect(diff.some(d => d.before !== d.after)).toBe(true)
  expect(await db.policy.count({ where: { tenantId: 'tenant-1' } })).toBe(0)
})

it('publish menaikkan versi', async () => {
  const p1 = await publishPolicy('tenant-1', validDoc, new Date())
  const p2 = await publishPolicy('tenant-1', validDoc, new Date())
  expect(p2.version).toBe(p1.version + 1)
})
```

- [x] **Step 2: Jalankan test untuk memastikan gagal**

Run: `npx vitest run tests/lib/policy/publish.test.ts`
Expected: FAIL — modul belum ada.

- [x] **Step 3: Implementasi publish dan dry-run**

`dryRunPolicy` mengevaluasi event historis dengan policy lama dan policy baru lalu membandingkan hasilnya, tanpa menulis. `publishPolicy` menyimpan `version = max(version) + 1`, `effectiveFrom`, dan `publishedAt`.

- [x] **Step 4: Jalankan test untuk memastikan lulus**

Run: `npx vitest run tests/lib/policy/publish.test.ts`
Expected: PASS

- [x] **Step 5: Commit**

```bash
git add prisma/ src/lib/policy/publish.ts src/app/'(tenant)'/admin/policy/page.tsx tests/lib/policy/publish.test.ts
git commit -m "feat: add policy publish and dry-run"
```

### Task 11: Evaluator dan proyeksi

**Files:**
- Create: `src/lib/policy/evaluator.ts`
- Create: `src/lib/policy/projection.ts`
- Test: `tests/lib/policy/evaluator.test.ts`

**Interfaces:**
- Consumes: `PolicyDocument`, `PolicyNode` dari Task 9, `AssessmentEvent` dari Task 8.
- Produces: `type EvaluationInput = { events: AssessmentEvent[]; policy: PolicyDocument; policyVersion: number; currentLevelId: string }`, `evaluatePolicy(input: EvaluationInput): { eligible: boolean; evidence: { type: string; passed: boolean; actual: number | boolean }[] }`, `buildProgress(input: EvaluationInput): { points: number; percent: number | null; status: 'ON_TRACK' | 'EXAM_PENDING' | 'AWAITING_COACH' | 'ELIGIBLE' }`, `predicateFor(value: number, policy: PolicyDocument): string`.

- [x] **Step 1: Tulis test gagal**

```ts
it('event lama tetap memakai policyVersion saat kejadian', () => {
  const result = evaluatePolicy({ events: [oldEvent], policy: newPolicy, policyVersion: oldEvent.policyVersion, currentLevelId: 'l1' })
  expect(result.eligible).toBe(true)
})

it('poin reset setelah promosi', () => {
  const progress = buildProgress({ events: eventsAfterPromotion, policy, policyVersion: 2, currentLevelId: 'l2' })
  expect(progress.points).toBeLessThan(60)
})

it('ujian memakai skor terbaik', () => {
  const progress = buildProgress({ events: examEvents70And85, policy, policyVersion: 1, currentLevelId: 'l1' })
  expect(progress.percent).toBe(85)
})

it('predikat dihitung dari config, bukan disimpan', () => {
  expect(predicateFor(7, policyWithBaikAt7)).toBe('Baik')
})
```

- [x] **Step 2: Jalankan test untuk memastikan gagal**

Run: `npx vitest run tests/lib/policy/evaluator.test.ts`
Expected: FAIL — evaluator belum ada.

- [x] **Step 3: Implementasi evaluator murni**

Evaluator tidak mengakses DB. `sum` menjumlahkan event `POINTS` setelah event `PROMOTION` terakhir. `threshold` memakai rata-rata `SCORE` atau skor `EXAM` terbaik. `approver` selalu lolos hanya bila ada event `PROMOTION` dengan `actorId` ber-role `COACH`. `buildProgress` menentukan `status` dari mekanisme policy.

- [x] **Step 4: Jalankan test untuk memastikan lulus**

Run: `npx vitest run tests/lib/policy/evaluator.test.ts`
Expected: PASS

- [x] **Step 5: Commit**

```bash
git add src/lib/policy/evaluator.ts src/lib/policy/projection.ts tests/lib/policy/evaluator.test.ts
git commit -m "feat: add policy evaluator and projections"
```

### Task 12: Keputusan kenaikan level

**Files:**
- Modify: `prisma/schema.prisma` — tambah `PromotionDecision`, `LevelProgress`
- Create: `src/server/actions/promotion.ts`
- Test: `tests/server/actions/promotion.test.ts`

**Interfaces:**
- Consumes: `evaluatePolicy` dari Task 11, `requireTenant`, `assertTenantWritable`.
- Produces: `requestPromotion(input: { studentId: string; toLevelId: string }): Promise<{ eligible: boolean; evidence: unknown[] }>`, `approvePromotion(input: { studentId: string; fromLevelId: string; toLevelId: string; approverId: string; policyVersion: number }): Promise<PromotionDecision>`.

- [x] **Step 1: Tulis test gagal**

```ts
it('promosi ditolak tanpa approver COACH', async () => {
  await expect(approvePromotion({ studentId: 's1', fromLevelId: 'l1', toLevelId: 'l2', approverId: 'admin-1', policyVersion: 1 })).rejects.toThrow('APPROVER_REQUIRED')
})

it('promosi mencatat basis dan policyVersion', async () => {
  const decision = await approvePromotion(validInput)
  expect(decision.basis).toBeDefined()
  expect(decision.policyVersion).toBe(1)
})
```

- [x] **Step 2: Jalankan test untuk memastikan gagal**

Run: `npx vitest run tests/server/actions/promotion.test.ts`
Expected: FAIL — action belum ada.

- [x] **Step 3: Implementasi action**

`approvePromotion` memverifikasi role `COACH` dari `approverId`, menulis event `PROMOTION`, `PromotionDecision`, dan memperbarui `LevelProgress` untuk jenjang baru.

- [x] **Step 4: Jalankan test untuk memastikan lulus**

Run: `npx vitest run tests/server/actions/promotion.test.ts`
Expected: PASS

- [x] **Step 5: Commit**

```bash
git add prisma/ src/server/actions/promotion.ts tests/server/actions/promotion.test.ts
git commit -m "feat: add promotion decision with coach approval"
```

## Fase 4 — Monitoring Wali Murid

### Task 13: Tampilan progres sadar-mekanisme

**Files:**
- Create: `src/lib/parent/format.ts`
- Create: `src/app/(tenant)/parent/progress/page.tsx`
- Test: `tests/lib/parent/format.test.ts`

**Interfaces:**
- Consumes: `buildProgress`, `predicateFor` dari Task 11, `PolicyDocument` dari Task 9.
- Produces: `formatProgress(progress: ReturnType<typeof buildProgress>, policy: PolicyDocument): { headline: string; detail: string; predicate: string }`.

- [x] **Step 1: Tulis test gagal**

```ts
it('tenant poin menampilkan persentase', () => {
  expect(formatProgress(pointsProgress, pointsPolicy).headline).toContain('%')
})

it('tenant ujian menampilkan status ujian', () => {
  expect(formatProgress(examProgress, examPolicy).headline).toContain('ujian')
})

it('tenant manual menampilkan menunggu pelatih', () => {
  expect(formatProgress(manualProgress, manualPolicy).headline).toContain('pelatih')
})
```

- [x] **Step 2: Jalankan test untuk memastikan gagal**

Run: `npx vitest run tests/lib/parent/format.test.ts`
Expected: FAIL — formatter belum ada.

- [x] **Step 3: Implementasi formatter dan halaman**

`formatProgress` bercabang pada `policy.mechanism`. Predikat selalu dihitung dari `predicateFor`, bukan dari data tersimpan. Halaman menampilkan headline, detail, predikat per komponen checklist, dan catatan pelatih.

- [x] **Step 4: Jalankan test untuk memastikan lulus**

Run: `npx vitest run tests/lib/parent/format.test.ts`
Expected: PASS

- [x] **Step 5: Commit**

```bash
git add src/lib/parent/format.ts src/app/'(tenant)'/parent/progress/page.tsx tests/lib/parent/format.test.ts
git commit -m "feat: add mechanism-aware parent progress view"
```
