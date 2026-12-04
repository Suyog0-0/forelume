import type { ReactNode } from "react";
interface TableWrapProps { label: string; children: ReactNode }
export default function TableWrap({ label, children }: TableWrapProps) {
  return <div className="table-wrap" role="region" aria-label={label} tabIndex={0}>{children}</div>;
}
