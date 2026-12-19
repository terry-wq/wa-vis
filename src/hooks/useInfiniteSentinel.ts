import { useEffect, useRef } from 'react';

interface UseInfiniteSentinelOptions {
  hasMore: boolean;
  loading: boolean;
  onLoadMore: () => void;
  root?: Element | null;
  rootMargin?: string;
}

/**
 * Observa un elemento centinela dentro de un contenedor scrollable
 * para disparar la carga incremental cuando se acerca al borde.
 */
export function useInfiniteSentinel<T extends HTMLElement = HTMLDivElement>({
  hasMore,
  loading,
  onLoadMore,
  root = null,
  rootMargin = '180px',
}: UseInfiniteSentinelOptions) {
  const ref = useRef<T | null>(null);
  const onLoadMoreRef = useRef(onLoadMore);

  useEffect(() => {
    onLoadMoreRef.current = onLoadMore;
  }, [onLoadMore]);

  useEffect(() => {
    const node = ref.current;
    if (!node || !hasMore || loading) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          onLoadMoreRef.current();
        }
      },
      {
        root,
        rootMargin,
        threshold: 0.01,
      }
    );

    observer.observe(node);
    return () => observer.disconnect();
  }, [hasMore, loading, root, rootMargin]);

  return ref;
}
