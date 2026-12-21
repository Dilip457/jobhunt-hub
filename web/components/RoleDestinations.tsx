"use client";

import type { CSSProperties } from "react";
import { activeRoles } from "@/lib/tracks";
import type { RoleSlug } from "@/lib/types";
import { useTracks } from "@/lib/useTracks";
import { ArrowRightIcon } from "./Icons";

interface Props {
  onSelect: (role: RoleSlug) => void;
  selected?: RoleSlug | null;
  disabled?: boolean;
}

export default function RoleDestinations({ onSelect, selected = null, disabled = false }: Props) {
  // Paused tracks (the owner's hidden switch) get no card.
  const { paused } = useTracks();
  const roles = activeRoles(paused);
  return (
    <div className="destination-grid" data-count={roles.length}>
      {roles.length === 0 ? <p className="destination-empty">No role tracks are live right now.</p> : null}
      {roles.map((role, index) => {
        const isSelected = selected === role.slug;
        return (
          <button
            key={role.slug}
            type="button"
            className={`destination-card ${isSelected ? "is-selected" : ""}`}
            style={{ "--role-accent": role.accent } as CSSProperties}
            onClick={() => onSelect(role.slug)}
            disabled={disabled}
            aria-label={`Explore ${role.fullLabel} jobs`}
            aria-pressed={isSelected}
            data-sound="select"
          >
            <span className="destination-index">0{index + 1}</span>
            <span className="destination-light" aria-hidden />
            <span className="destination-copy">
              <strong>{role.fullLabel}</strong>
              <span>{role.description}</span>
            </span>
            <span className="destination-arrow" aria-hidden>
              <ArrowRightIcon width={17} height={17} />
            </span>
          </button>
        );
      })}
    </div>
  );
}
