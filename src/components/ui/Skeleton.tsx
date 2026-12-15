interface SkeletonProps { height?: number; width?: string; label?: string }
export default function Skeleton({ height = 16, width = "100%", label = "Loading" }: SkeletonProps) {
  return <div className="skeleton" style={{ height, width }} role="status" aria-busy="true" aria-label={label} />;
}
