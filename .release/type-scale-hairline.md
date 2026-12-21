---
bump: minor
---
Font sizes and the hairline are now derived and proven in Lean (`proofs/`). `size.text-body` 15px → 16px and `size.text-label` 11px → 14px, so every size is a step of the 16px × 9/8 scale (14/16/18/26/46) and clears the 12px floor. `primitive.line` (and `color.line`) changes from opaque `#888374` to `#16221C82`: ink-900 at 51%, the least whole-percent alpha clearing 3:1 over every light surface in the worst case. It is now an 8-digit hex; a consumer that parses only `#RRGGBB` must read `#RRGGBBAA` and composite it over its background.
