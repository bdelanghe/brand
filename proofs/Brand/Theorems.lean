import Brand.Tokens

/-! This pinning's type scale and hairline, checked by the kernel on the values in tokens/tokens.json.

    Every theorem is closed by `decide +kernel`. The generator's proposals (the step each role
    claims, the list of distinct sizes, the linear-light table, the alpha) are trusted for nothing. -/
namespace Brand

/-! ## Type -/

/-- Every size.text-* role is exactly its assigned step of the scale (16px × (9/8)^k, nearest px). -/
theorem roles_are_steps : ∀ z ∈ textSizes, IsStep scale z := by
  decide +kernel

/-- Every functional text size clears the UI floor (12px). -/
theorem roles_above_floor : ∀ z ∈ textSizes, scale.floor ≤ z.px := by
  decide +kernel

/-- `shipped` is exactly the set of sizes the roles use. -/
theorem shipped_is_roles :
    (∀ z ∈ textSizes, z.px ∈ shipped) ∧ (∀ p ∈ shipped, ∃ z ∈ textSizes, z.px = p) := by
  decide +kernel

/-- Few sizes: at most `maxSizes` (7) distinct sizes ship, and they are 14/16/18/26/46. -/
theorem few_sizes : shipped.length ≤ scale.maxSizes ∧ shipped = [14, 16, 18, 26, 46] := by
  decide +kernel

/-- Ascending, and each size is ≥ 10% larger than the one below: no two sizes a reader confuses. -/
theorem sizes_separated : Separated shipped := by
  decide +kernel

/-- Every typography recipe takes its size from a size.text-* role, never a literal. -/
theorem recipes_use_roles : ∀ r ∈ recipes, r.2 ∈ textSizes.map (·.name) := by
  decide +kernel

/-! Not vacuous: the sizes this pinning used to ship are off the scale or under the floor. -/

/-- The old body size, 15px, is no step (the nearest are 14.22 and 16). -/
example : ¬ OnScale scale 15 := by decide +kernel
/-- The old label size, 11px, is under the 12px floor. -/
example : ¬ scale.floor ≤ 11 := by decide +kernel
/-- 14px is a step (16·8/9 = 14.22). -/
example : OnScale scale 14 := by decide +kernel

/-! ## Hairline -/

/-- The table bounds the sRGB transfer function at every 8-bit code. -/
theorem linTable_sound :
    ∀ c ∈ List.range 256, LinBound c (lo linTable c) (hi linTable c) := by
  decide +kernel

/-- The ink the hairline is made of: the primitive named in proofs/scale.json. -/
def ink : Color := colorOf primitives hairlineFrom

/-- The surfaces: each color.* token tagged role "surface", as the primitive it aliases. -/
def lightSurfaces : List Color := surfaceRoles.map (colorOf primitives ·.2)

/-- Every surface role names a shipped opaque primitive (so `colorOf` never falls back to its
    all-zero default). -/
theorem surfaces_resolve :
    ∀ r ∈ surfaceRoles, (primitives.find? (·.name == r.2)).isSome := by
  decide +kernel

/-- Which roles are surfaces, and the primitive each aliases, as shipped. -/
theorem light_surfaces :
    surfaceRoles = [("accent-tint", "clay-100"), ("paper", "paper"), ("card", "white"),
      ("card-alt", "cream"), ("status-warning-tint", "amber-100"),
      ("status-negative-tint", "red-100")] ∧
    lightSurfaces.map (·.name) = ["clay-100", "paper", "white", "cream", "amber-100", "red-100"] := by
  decide +kernel

/-- The hairline is visible on every surface: the list is nonempty, and ink at `alpha`%
    composited over each clears 3:1 in the worst case (alpha and its 8-bit neighbours, channel
    codes floored and ceiled). -/
theorem hairline_on_every_surface :
    lightSurfaces ≠ [] ∧ ∀ s ∈ lightSurfaces, HairlineMeets linTable hairlineMin ink s alpha := by
  decide +kernel

/-- `alpha` is the least such whole percent: at `alpha − 1`, some surface fails 3:1 in the
    worst case. -/
theorem hairline_alpha_minimal :
    0 < alpha ∧ ∃ s ∈ lightSurfaces, ¬ HairlineMeets linTable hairlineMin ink s (alpha - 1) := by
  decide +kernel

/-- primitive.line as shipped is the ink at `alpha`%: same code, alpha byte round(255·alpha/100),
    which is one of the two 8-bit neighbours the worst case covers; and the bar is 3:1. -/
theorem line_is_ink_at_alpha :
    IsAt lineHex ink alpha ∧
    (lineHex.a = 255 * alpha / 100 ∨ lineHex.a = (255 * alpha + 99) / 100) ∧
    hairlineMin = 30 ∧ ink.name = "ink-900" := by
  decide +kernel

/-! Not vacuous: a lower alpha fails, and the bar is not met everywhere (a panel is not a surface). -/

/-- At 40% ink-900 fails 3:1 on paper. -/
example : ¬ HairlineMeets linTable 30 ink (colorOf primitives "paper") 40 := by decide +kernel
/-- The accent panel (clay-600, role "panel") is not a surface: the line at `alpha`% fails 3:1
    there, so tagging it "surface" would break hairline_on_every_surface. -/
example : ¬ HairlineMeets linTable hairlineMin ink (colorOf primitives "clay-600") alpha := by
  decide +kernel

end Brand
