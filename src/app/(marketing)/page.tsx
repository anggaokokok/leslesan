import Link from 'next/link'
import { Section } from '@/components/marketing/Section'
import { PRICING_DISCLAIMER, PRICING_TIERS } from '@/lib/marketing/pricing'

/**
 * Static marketing landing for Les Lesan.
 *
 * No Prisma / no session — default static generation applies. All copy is
 * Indonesian and only claims features that exist in the product today.
 */

const HERO_BADGES = ['Multi-tenant', 'Penilaian append-only', 'Aturan kenaikan level'] as const

const STEPS = [
  {
    title: 'Buat ruang les',
    body: 'Daftarkan tenant les Anda — olahraga, musik, atau keduanya — dalam satu ruang kerja multi-tenant.',
  },
  {
    title: 'Atur kelas & murid',
    body: 'Susun program (SPORT/MUSIC), level, checklist, kelas, dan roster enrollment murid.',
  },
  {
    title: 'Nilai & naikkan level',
    body: 'Catat penilaian append-only, jalankan policy, dan naikkan level setelah approval pelatih.',
  },
] as const

const FEATURES = [
  {
    title: 'Multi-tenant & role',
    body: 'Pisahkan data per les. Role OWNER, ADMIN, COACH, dan PARENT — plus status langganan tiap tenant.',
  },
  {
    title: 'Program & kelas',
    body: 'Program SPORT/MUSIC dengan hierarki level dan checklist item yang bisa disusun per angkatan.',
  },
  {
    title: 'Sesi & roster',
    body: 'Jadwalkan sesi latihan, kelola kelas, dan enrollment murid ke kelas yang tepat.',
  },
  {
    title: 'Penilaian append-only',
    body: 'Setiap penilaian ditulis sebagai event. Koreksi tidak menimpa — menjadi event baru yang bisa diaudit.',
  },
  {
    title: 'Policy engine ber-versi',
    body: 'Uji aturan kenaikan level dengan dry-run, lalu publish ber-versi agar kebijakan terlacak.',
  },
  {
    title: 'Kenaikan level + approval',
    body: 'Kenaikan level mengikuti aturan policy dan butuh approval pelatih sebelum final.',
  },
  {
    title: 'Progres wali murid',
    body: 'Halaman progres khusus wali murid untuk melihat perkembangan anak tanpa membuka dashboard admin.',
  },
  {
    title: 'Read-only saat expired',
    body: 'Tenant yang expired atau suspended tetap bisa dibaca, tetapi penulisan data diblokir.',
  },
] as const

const AUDIENCES = [
  {
    title: 'Admin',
    body: 'Atur program, kelas, murid, dan policy dari satu konsol tenant.',
  },
  {
    title: 'Pelatih',
    body: 'Catat penilaian di sesi, review checklist, dan approve kenaikan level.',
  },
  {
    title: 'Wali murid',
    body: 'Pantau progres anak lewat halaman ringkas tanpa akses operasional.',
  },
  {
    title: 'Owner platform',
    body: 'Kelola daftar tenant dan status langganan lintas les.',
  },
] as const

const FAQS = [
  {
    q: 'Apakah ini untuk kursus olahraga saja?',
    a: 'Tidak. Les Lesan mendukung program olahraga (SPORT) dan musik (MUSIC) dalam satu platform multi-tenant.',
  },
  {
    q: 'Bagaimana koreksi nilai bekerja?',
    a: 'Penilaian bersifat append-only. Koreksi tidak menghapus atau menimpa data lama — dicatat sebagai event baru sehingga riwayat tetap utuh.',
  },
  {
    q: 'Siapa yang menyetujui kenaikan level?',
    a: 'Kenaikan level mengikuti policy kenaikan yang dipublish admin, dan membutuhkan approval pelatih (COACH) sebelum diterapkan.',
  },
  {
    q: 'Sudah ada pembayaran online?',
    a: 'Belum. Harga di halaman ini masih contoh dan belum terhubung ke sistem tagihan.',
  },
  {
    q: 'Apa yang terjadi saat langganan tenant habis?',
    a: 'Status tenant menjadi read-only: data tetap bisa dilihat, tetapi penulisan (termasuk penilaian dan perubahan setup) diblokir sampai langganan aktif kembali.',
  },
] as const

/**
 * Marketing landing page (static).
 *
 * Returns:
 *   Full landing sections: hero, cara kerja, fitur, audiens, harga, FAQ, CTA.
 */
export default function LandingPage() {
  return (
    <>
      <Hero />
      <HowItWorks />
      <Features />
      <Audiences />
      <Pricing />
      <Faq />
      <FinalCta />
    </>
  )
}

function Hero() {
  return (
    <section className="border-b border-gray-100 bg-gradient-to-b from-blue-50 to-white">
      <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6 sm:py-28">
        <div className="max-w-3xl">
          <div className="mb-6 flex flex-wrap gap-2">
            {HERO_BADGES.map((badge) => (
              <span
                key={badge}
                className="rounded-full border border-blue-200 bg-white px-3 py-1 text-xs font-medium text-blue-700"
              >
                {badge}
              </span>
            ))}
          </div>

          <h1 className="text-4xl font-bold tracking-tight text-gray-900 sm:text-5xl">
            Kelola kursus olahraga &amp; musik dalam satu platform
          </h1>

          <p className="mt-5 max-w-2xl text-lg text-gray-600">
            Les Lesan membantu les Anda merapikan program, kelas, penilaian, dan kenaikan level —
            dari pelatih di lapangan sampai wali murid yang ingin tahu progres anak.
          </p>

          <div className="mt-8 flex flex-wrap items-center gap-4">
            <Link
              href="/login"
              className="rounded bg-blue-600 px-6 py-3 text-base font-medium text-white hover:bg-blue-700"
            >
              Masuk
            </Link>
            <a
              href="#cara-kerja"
              className="text-base font-medium text-blue-700 hover:text-blue-800"
            >
              Lihat cara kerja →
            </a>
          </div>
        </div>
      </div>
    </section>
  )
}

function HowItWorks() {
  return (
    <Section
      id="cara-kerja"
      eyebrow="Cara kerja"
      title="Tiga langkah untuk mulai"
      lead="Alur singkat dari ruang les baru sampai murid naik level."
    >
      <ol className="grid gap-6 sm:grid-cols-3">
        {STEPS.map((step, index) => (
          <li
            key={step.title}
            className="rounded-lg border border-gray-200 bg-white p-6 shadow-sm"
          >
            <span className="mb-4 inline-flex h-8 w-8 items-center justify-center rounded-full bg-blue-600 text-sm font-bold text-white">
              {index + 1}
            </span>
            <h3 className="text-lg font-semibold text-gray-900">{step.title}</h3>
            <p className="mt-2 text-sm leading-relaxed text-gray-600">{step.body}</p>
          </li>
        ))}
      </ol>
    </Section>
  )
}

function Features() {
  return (
    <Section
      id="fitur"
      bandClassName="bg-gray-50"
      eyebrow="Fitur"
      title="Yang sudah bisa dipakai hari ini"
      lead="Hanya kemampuan yang benar-benar ada di produk — tanpa janji fitur yang belum dibangun."
    >
      <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
        {FEATURES.map((feature) => (
          <article
            key={feature.title}
            className="rounded-lg border border-gray-200 bg-white p-5 shadow-sm"
          >
            <h3 className="text-base font-semibold text-gray-900">{feature.title}</h3>
            <p className="mt-2 text-sm leading-relaxed text-gray-600">{feature.body}</p>
          </article>
        ))}
      </div>
    </Section>
  )
}

function Audiences() {
  return (
    <Section
      id="untuk-siapa"
      eyebrow="Untuk siapa"
      title="Dibangun untuk empat peran"
      lead="Setiap peran melihat hanya yang relevan — dari setup tenant sampai progres anak."
    >
      <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
        {AUDIENCES.map((item) => (
          <div key={item.title} className="rounded-lg border border-gray-200 bg-white p-5">
            <h3 className="text-lg font-semibold text-gray-900">{item.title}</h3>
            <p className="mt-2 text-sm text-gray-600">{item.body}</p>
          </div>
        ))}
      </div>
    </Section>
  )
}

function Pricing() {
  return (
    <Section
      id="harga"
      bandClassName="bg-gray-50"
      eyebrow="Harga"
      title="Paket sederhana"
      lead="Tiga tier untuk mengukur kebutuhan les Anda."
    >
      <div className="grid gap-6 lg:grid-cols-3">
        {PRICING_TIERS.map((tier) => (
          <div
            key={tier.id}
            className={`relative flex flex-col rounded-xl border bg-white p-6 shadow-sm ${
              tier.highlighted ? 'border-blue-600 ring-2 ring-blue-600' : 'border-gray-200'
            }`}
          >
            {tier.highlighted && (
              <span className="absolute -top-3 left-6 rounded-full bg-blue-600 px-3 py-0.5 text-xs font-semibold text-white">
                Paling Populer
              </span>
            )}

            <h3 className="text-lg font-semibold text-gray-900">{tier.name}</h3>
            <p className="mt-3 flex items-baseline gap-1">
              <span className="text-3xl font-bold tracking-tight text-gray-900">
                {tier.priceLabel}
              </span>
              <span className="text-sm text-gray-500">{tier.periodLabel}</span>
            </p>
            <p className="mt-3 text-sm text-gray-600">{tier.blurb}</p>

            <ul className="mt-5 flex-1 space-y-2 text-sm text-gray-700">
              {tier.features.map((feature) => (
                <li key={feature} className="flex gap-2">
                  <span aria-hidden="true" className="text-blue-600">
                    ✓
                  </span>
                  <span>{feature}</span>
                </li>
              ))}
            </ul>

            <Link
              href="/login"
              className={`mt-6 rounded px-4 py-2.5 text-center text-sm font-medium ${
                tier.highlighted
                  ? 'bg-blue-600 text-white hover:bg-blue-700'
                  : 'border border-gray-300 bg-white text-gray-800 hover:bg-gray-50'
              }`}
            >
              Masuk
            </Link>
          </div>
        ))}
      </div>

      <p className="mt-8 text-sm text-gray-500">{PRICING_DISCLAIMER}</p>
    </Section>
  )
}

function Faq() {
  return (
    <Section
      id="faq"
      eyebrow="FAQ"
      title="Pertanyaan yang sering muncul"
      lead="Jawaban singkat — tanpa basa-basi."
    >
      <div className="max-w-3xl divide-y divide-gray-200 rounded-lg border border-gray-200 bg-white">
        {FAQS.map((item) => (
          <details key={item.q} className="group px-5 py-4">
            <summary className="cursor-pointer list-none text-base font-medium text-gray-900 marker:hidden">
              <span className="flex items-start justify-between gap-4">
                {item.q}
                <span
                  aria-hidden="true"
                  className="mt-0.5 text-gray-400 transition-transform group-open:rotate-45"
                >
                  +
                </span>
              </span>
            </summary>
            <p className="mt-3 text-sm leading-relaxed text-gray-600">{item.a}</p>
          </details>
        ))}
      </div>
    </Section>
  )
}

function FinalCta() {
  return (
    <section className="border-t border-gray-200 bg-blue-700">
      <div className="mx-auto flex max-w-6xl flex-col items-start gap-6 px-4 py-16 sm:px-6 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-2xl font-bold text-white sm:text-3xl">
            Siap merapikan les Anda?
          </h2>
          <p className="mt-2 max-w-xl text-blue-100">
            Masuk ke Les Lesan dan mulai dari ruang les Anda sendiri — program, kelas, penilaian,
            dan level dalam satu tempat.
          </p>
        </div>
        <Link
          href="/login"
          className="shrink-0 rounded bg-white px-6 py-3 text-base font-semibold text-blue-700 hover:bg-blue-50"
        >
          Masuk
        </Link>
      </div>
    </section>
  )
}
