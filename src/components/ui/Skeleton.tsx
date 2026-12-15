import type { HTMLAttributes } from "react";

interface SkeletonProps extends HTMLAttributes<HTMLDivElement> {
  height?: number;
  width?: string;
  label?: string;
}

export default function Skeleton({ height = 16, width = "100%", label = "Loading", className = "", style, ...rest }: SkeletonProps) {
  return <div className={`skeleton ${className}`.trim()} style={{ height, width, ...style }} role="status" aria-busy="true" aria-label={label} {...rest} />;
}