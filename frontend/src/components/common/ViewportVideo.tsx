import { useEffect, useRef, type VideoHTMLAttributes } from 'react';

interface ViewportVideoProps extends VideoHTMLAttributes<HTMLVideoElement> {
  sources?: Array<{ src: string; type?: string }>;
}

/**
 * Plays video smoothly only while visible in the viewport (via IntersectionObserver)
 * and pauses automatically off-screen / when tab is hidden to keep page scrolling at 60fps.
 */
export function ViewportVideo({
  sources,
  preload = 'metadata',
  muted = true,
  loop = true,
  playsInline = true,
  className = '',
  children,
  ...rest
}: ViewportVideoProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) {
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
        inView = Boolean(entry?.isIntersecting);
        syncPlayback();
      },
      { rootMargin: '120px 0px', threshold: 0.05 }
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
      preload={preload}
      className={className}
      {...rest}
    >
      {sources?.map((s) => (
        <source key={s.src} src={s.src} type={s.type || 'video/mp4'} />
      ))}
      {children}
    </video>
  );
}
