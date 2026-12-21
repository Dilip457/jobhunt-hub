"use client";

import type { CSSProperties } from "react";
import { ROLES } from "@/lib/roles";
import type { RoleSlug } from "@/lib/types";
import { useTracks } from "@/lib/useTracks";

interface Props {
  role: RoleSlug;
  onChange: (role: RoleSlug) => void;
}

export default function RoleSwitcher({ role, onChange }: Props) {
  // Paused tracks get no tab (the current one stays until the page leaves).
  const { paused } = useTracks();
  const roles = ROLES.filter((item) => item.slug === role || !paused.includes(item.slug));
  return (
    <nav className="role-switch" aria-label="Choose a job role">
      {roles.map((item, index) => (
        <button
          key={item.slug}
          type="button"
          className={`role-switch-btn ${item.slug === role ? "is-active" : ""}`}
          onClick={() => onChange(item.slug)}
          aria-pressed={item.slug === role}
          data-sound="tab"
          data-sound-step={index}
          style={{ "--role-accent": item.accent } as CSSProperties}
        >
          <span className="role-switch-dot" aria-hidden />
          <span className="role-switch-label">{item.label}</span>
          <span className="role-switch-short" aria-hidden>{item.shortLabel}</span>
        </button>
      ))}
    </nav>
  );
}
