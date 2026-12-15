import { useEffect, useRef, useState, type VideoHTMLAttributes } from 'react';

interface ViewportVideoProps extends VideoHTMLAttributes<HTMLVideoElement> {
  sources?: Array<{ src: string; type?: string }>;
}

function shouldConserveBandwidth(): boolean {
  if (typeof navigator === 'undefined') return false;
  const conn = (navigator as unknown as { connection?: { saveData?: boolean; effectiveType?: string } })
    .connection;
  return Boolean(
    conn?.saveData || conn?.effectiveType === '2g' || conn?.effectiveType === 'slow-2g'
  );
}

/**
 * Streams video only when near/inside the viewport and pauses automatically off-screen
 * or when tab is hidden so initial page paint and navigation stay ultra-fast.
 */
export function ViewportVideo({
  sources,
  preload = 'none',
  muted = true,
  loop = true,
  playsInline = true,
  className = '',
  children,
  ...rest
}: ViewportVideoProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [sourcesAttached, setSourcesAttached] = useState(false);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced || shouldConserveBandwidth()) {
      el.pause();
      return;
    }

    let inView = false;
    const syncPlayback = () => {
      if (inView && !document.hidden) {
        const p = el.play();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      } else {
        el.pause();
      }
    };

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        const visible = Boolean(entry?.isIntersecting);
        if (visible) {
          setSourcesAttached(true);
        }
        inView = visible;
        syncPlayback();
      },
      { rootMargin: '220px 0px', threshold: 0.01 }
    );

    observer.observe(el);
    document.addEventListener('visibilitychange', syncPlayback);

    return () => {
      observer.disconnect();
      document.removeEventListener('visibilitychange', syncPlayback);
      el.pause();
    };
  }, []);

  return (
    <video
      ref={videoRef}
      muted={muted}
      loop={loop}
      playsInline={playsInline}
      preload={sourcesAttached ? preload : 'none'}
      className={className}
      {...rest}
    >
      {sourcesAttached &&
        sources?.map((s) => (
          <source key={s.src} src={s.src} type={s.type || 'video/mp4'} />
        ))}
      {children}
    </video>
  );
}
