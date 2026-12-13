import { useEffect, useRef, useState, type ReactNode } from "react";
import Panel from "./Panel";
import Skeleton from "./Skeleton";

interface DeferredSectionProps {
  id?: string;
  title: string;
  description?: string;
  minHeight?: number;
  forceActive?: boolean;
  children: ReactNode;
}

export default function DeferredSection({
  id,
  title,
  description,
  minHeight = 280,
  forceActive = false,
  children,
}: DeferredSectionProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [activated, setActivated] = useState(forceActive);

  useEffect(() => {
    if (forceActive) setActivated(true);
  }, [forceActive]);

  useEffect(() => {
    if (activated) return;
    const node = containerRef.current;
    if (!node || typeof IntersectionObserver === "undefined") {
      setActivated(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setActivated(true);
          observer.disconnect();
        }
      },
      { rootMargin: "320px 0px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [activated]);

  return (
    <div ref={containerRef} id={activated ? undefined : id} style={{ minHeight }}>
      {activated ? (
        children
      ) : (
        <Panel title={title} description={description}>
          <Skeleton height={Math.max(120, minHeight - 110)} label={`Preparing ${title.toLowerCase()}`} />
        </Panel>
      )}
    </div>
  );
}
