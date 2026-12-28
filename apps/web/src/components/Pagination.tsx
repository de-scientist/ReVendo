import Link from 'next/link';

interface PaginationProps {
  page: number;
  pageSize: number;
  total: number;
  basePath: string;
  searchParams: Record<string, string | undefined>;
}

export function Pagination({
  page,
  pageSize,
  total,
  basePath,
  searchParams,
}: PaginationProps) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  if (total === 0 || totalPages <= 1) return null;

  const buildHref = (targetPage: number) => {
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries(searchParams)) {
      if (v !== undefined && v !== '' && k !== 'page') {
        params.set(k, v);
      }
    }
    if (targetPage > 1) {
      params.set('page', String(targetPage));
    }
    const qs = params.toString();
    return qs ? `${basePath}?${qs}` : basePath;
  };

  const start = (page - 1) * pageSize + 1;
  const end = Math.min(page * pageSize, total);

  const pages: number[] = [];
  const windowStart = Math.max(1, page - 2);
  const windowEnd = Math.min(totalPages, page + 2);
  for (let i = windowStart; i <= windowEnd; i += 1) {
    pages.push(i);
  }

  return (
    <nav className="pagination" aria-label="Pagination">
      <p className="pagination-summary">
        Showing {start}–{end} of {total} results
      </p>
      <div className="pagination-controls">
        {page > 1 ? (
          <Link href={buildHref(page - 1)} className="page-btn">
            Previous
          </Link>
        ) : (
          <span className="page-btn disabled" aria-disabled="true">
            Previous
          </span>
        )}

        {windowStart > 1 && (
          <>
            <Link href={buildHref(1)} className="page-btn">
              1
            </Link>
            {windowStart > 2 && <span className="page-ellipsis">…</span>}
          </>
        )}

        {pages.map((p) =>
          p === page ? (
            <span key={p} className="page-btn active" aria-current="page">
              {p}
            </span>
          ) : (
            <Link key={p} href={buildHref(p)} className="page-btn">
              {p}
            </Link>
          ),
        )}

        {windowEnd < totalPages && (
          <>
            {windowEnd < totalPages - 1 && <span className="page-ellipsis">…</span>}
            <Link href={buildHref(totalPages)} className="page-btn">
              {totalPages}
            </Link>
          </>
        )}

        {page < totalPages ? (
          <Link href={buildHref(page + 1)} className="page-btn">
            Next
          </Link>
        ) : (
          <span className="page-btn disabled" aria-disabled="true">
            Next
          </span>
        )}
      </div>
    </nav>
  );
}
