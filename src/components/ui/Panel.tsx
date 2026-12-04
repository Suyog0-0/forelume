import { useId, type ReactNode, type HTMLAttributes } from "react";

interface PanelProps extends Omit<HTMLAttributes<HTMLElement>, "title"> {
  id?: string;
  title: ReactNode;
  description?: string;
  actions?: ReactNode;
  toolbar?: ReactNode;
  flush?: boolean;
  className?: string;
  children?: ReactNode;
}

export default function Panel({ id, title, description, actions, toolbar, flush = false, className = "", children, ...rest }: PanelProps) {
  const titleId = useId();
  return (
    <section id={id} className={`panel ${className}`.trim()} aria-labelledby={titleId} {...rest}>
      <header className="panel-head"><div className="panel-heading"><h2 id={titleId}>{title}</h2>{description && <p className="panel-description">{description}</p>}</div>{actions && <div className="panel-actions">{actions}</div>}</header>
      {toolbar && <div className="panel-toolbar">{toolbar}</div>}
      <div className={`panel-body${flush ? " flush" : ""}`}>{children}</div>
    </section>
  );
}
