import type { ReactNode } from "react";
import { Link } from "react-router";
import { explain, page } from "../glossary";
import { Explained } from "./Explained";

export interface BreadcrumbItem {
  label: string;
  to?: string;
}

export interface PageHeaderProps {
  title: string;
  subtitle?: string;
  glossaryKey?: string;
  breadcrumbs?: BreadcrumbItem[];
  badges?: ReactNode;
  actions?: ReactNode;
}

export function PageHeader({
  title,
  subtitle,
  glossaryKey,
  breadcrumbs,
  badges,
  actions,
}: PageHeaderProps) {
  const glossaryText = glossaryKey ? (explain(glossaryKey) ?? page(glossaryKey)) : page(title);

  return (
    <header className="page-header stack-xs">
      {breadcrumbs && breadcrumbs.length > 0 ? (
        <nav aria-label="Breadcrumb" className="page-breadcrumbs">
          <ol className="page-breadcrumbs-list">
            {breadcrumbs.map((crumb, index) => {
              const isCurrent = index === breadcrumbs.length - 1 || !crumb.to;
              return (
                <li
                  key={`${crumb.label}-${crumb.to ?? "current"}`}
                  className="page-breadcrumbs-item"
                >
                  {index > 0 ? (
                    <span className="page-breadcrumbs-sep" aria-hidden="true">
                      /
                    </span>
                  ) : null}
                  {crumb.to && !isCurrent ? (
                    <Link to={crumb.to} className="page-breadcrumbs-link">
                      {crumb.label}
                    </Link>
                  ) : (
                    <span
                      className="page-breadcrumbs-current"
                      aria-current={index === breadcrumbs.length - 1 ? "page" : undefined}
                    >
                      {crumb.label}
                    </span>
                  )}
                </li>
              );
            })}
          </ol>
        </nav>
      ) : null}
      <div className="page-header-row">
        <div className="page-header-main stack-xs">
          <div className="page-header-title-row">
            <h1 className="page-header-title m-0">
              {glossaryText ? <Explained text={glossaryText}>{title}</Explained> : title}
            </h1>
            {badges ? <div className="m3-badge-row">{badges}</div> : null}
          </div>
          {subtitle ? <p className="page-header-subtitle muted m-0">{subtitle}</p> : null}
        </div>
        {actions ? <div className="inline-actions page-header-actions">{actions}</div> : null}
      </div>
    </header>
  );
}
