import Link from 'next/link'

export interface BreadcrumbItem {
  label: string
  href?: string
}

interface BreadcrumbProps {
  items: BreadcrumbItem[]
}

/**
 * WAI-ARIA Breadcrumb pattern (APG §breadcrumb):
 *   <nav aria-label="breadcrumb"> > <ol> > <li>
 * - Last item: no href, aria-current="page"
 * - Separator: aria-hidden "›" between items
 * - Renders nothing when fewer than 2 items (single-level pages don't need it)
 */
export default function Breadcrumb({ items }: BreadcrumbProps) {
  if (items.length < 2) return null

  return (
    <nav aria-label="breadcrumb" className="mb-4">
      <ol className="flex flex-wrap items-center gap-1 text-sm text-gray-500">
        {items.map((item, index) => {
          const isLast = index === items.length - 1
          return (
            <li key={index} className="flex items-center gap-1">
              {index > 0 && (
                <span aria-hidden="true" className="select-none text-gray-400">
                  ›
                </span>
              )}
              {isLast || !item.href ? (
                <span
                  aria-current={isLast ? 'page' : undefined}
                  className={isLast ? 'text-gray-800 font-medium' : 'text-gray-500'}
                >
                  {item.label}
                </span>
              ) : (
                <Link
                  href={item.href}
                  className="text-gray-500 hover:underline hover:text-gray-700 transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#D97000] rounded"
                >
                  {item.label}
                </Link>
              )}
            </li>
          )
        })}
      </ol>
    </nav>
  )
}
