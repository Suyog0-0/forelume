import type { ReactNode, HTMLAttributes } from "react";
type NoticeTone = "info" | "warn";
interface NoticeProps extends HTMLAttributes<HTMLDivElement> { tone?: NoticeTone; title: string; children?: ReactNode }
export default function Notice({ tone = "info", title, children, role = "status", ...rest }: NoticeProps) {
  return <div className={`notice notice-${tone}`} role={role} {...rest}><strong>{title}</strong>{children && <span>{children}</span>}</div>;
}
