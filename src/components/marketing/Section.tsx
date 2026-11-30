import type { ReactNode } from 'react'

/**
 * Marketing section: optional full-bleed band + constrained content column.
 *
 * Args:
 *   id: Optional in-page anchor id.
 *   children: Section body.
 *   className: Classes for the inner content column (layout/spacing).
 *   bandClassName: Classes for the outer full-width band (background).
 *   eyebrow / title / lead: Optional heading block above children.
 */
export function Section({
  id,
  children,
  className = '',
  bandClassName = '',
  eyebrow,
  title,
  lead,
}: {
  id?: string
  children: ReactNode
  className?: string
  bandClassName?: string
  eyebrow?: string
  title?: string
  lead?: string
}) {
  return (
    <section id={id} className={bandClassName.trim()}>
      <div className={`mx-auto max-w-6xl px-4 py-16 sm:px-6 ${className}`.trim()}>
        {(title !== undefined || lead !== undefined) && (
          <div className="mb-10 max-w-2xl">
            {eyebrow !== undefined && (
              <p className="mb-2 text-sm font-semibold uppercase tracking-wide text-blue-600">
                {eyebrow}
              </p>
            )}
            {title !== undefined && (
              <h2 className="text-3xl font-bold tracking-tight text-gray-900">{title}</h2>
            )}
            {lead !== undefined && <p className="mt-3 text-base text-gray-600">{lead}</p>}
          </div>
        )}
        {children}
      </div>
    </section>
  )
}
