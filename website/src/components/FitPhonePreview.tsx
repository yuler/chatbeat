import { useLayoutEffect, useRef, useState, type ReactNode } from "react";

/** Scales the fixed-size phone frame down so it fits the available preview area. */
export function FitPhonePreview({
  enabled,
  className,
  children,
}: {
  enabled: boolean;
  className?: string;
  children: ReactNode;
}) {
  const outerRef = useRef<HTMLDivElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const [box, setBox] = useState({ width: 0, height: 0 });

  useLayoutEffect(() => {
    if (!enabled) {
      setScale(1);
      return;
    }
    const outer = outerRef.current;
    const inner = innerRef.current;
    if (!outer || !inner) return;

    const update = () => {
      const width = inner.offsetWidth;
      const height = inner.offsetHeight;
      if (width <= 0 || height <= 0) return;
      const heightBudget =
        outer.clientHeight > 40 ? outer.clientHeight : Number.POSITIVE_INFINITY;
      const next = Math.min(1, outer.clientWidth / width, heightBudget / height);
      setScale(next);
      setBox({ width: width * next, height: height * next });
    };

    update();
    const observer = new ResizeObserver(update);
    observer.observe(outer);
    observer.observe(inner);
    return () => observer.disconnect();
  }, [enabled]);

  if (!enabled) return <>{children}</>;

  return (
    <div
      ref={outerRef}
      className={className}
      style={{ minHeight: 0, width: "100%" }}
    >
      <div
        className="relative mx-auto"
        style={{
          width: box.width || undefined,
          height: box.height || undefined,
        }}
      >
        <div
          ref={innerRef}
          className="origin-top-left"
          style={{ transform: `scale(${scale})`, width: "max-content" }}
        >
          {children}
        </div>
      </div>
    </div>
  );
}
