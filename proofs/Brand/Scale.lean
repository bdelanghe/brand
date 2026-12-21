/- copied from bounded-systems/aya Colors/Srgb.lean (a5559f5) / bounded-systems/brand type/ (8f8ec40);
   replace with a lake require once aya is published.
   Adapted from brand's type/BrandType/Scale.lean: this package ships sizes as whole px, not rem,
   so a size is `px` directly and the rem plumbing (WholePx, pxOf, Lit) is dropped. -/

/-! A modular type scale, in exact integer arithmetic (core Lean, no Mathlib).

    The scale is `base · (num/den)^k` px for integer steps k. A shipped size is a step when it is
    that step's nearest whole pixel: |p − base·(num/den)^k| ≤ 1/2. Every term is rational, so
    that is an inequality between natural numbers once both sides are multiplied out:
      k ≥ 0:  |2·p·den^k − 2·base·num^k| ≤ den^k
      k < 0, j = −k:  |2·p·num^j − 2·base·den^j| ≤ num^j. -/
namespace Brand

structure Scale where
  /-- Step 0, px. -/
  base : Nat
  /-- The ratio num/den. -/
  num : Nat
  den : Nat
  /-- UI text floor, px. -/
  floor : Nat
  /-- How many distinct sizes may ship. -/
  maxSizes : Nat
deriving Repr

/-- A size.text-* role as shipped, in whole px, and its assigned step. -/
structure Size where
  name : String
  px : Nat
  step : Int
deriving Repr, DecidableEq

/-- `p` px is the nearest whole pixel to step `k` of scale `s`. -/
def RoundsStep (s : Scale) (p : Nat) (k : Int) : Prop :=
  if 0 ≤ k then
    let n := k.toNat
    2 * p * s.den ^ n ≤ 2 * s.base * s.num ^ n + s.den ^ n ∧
      2 * s.base * s.num ^ n ≤ 2 * p * s.den ^ n + s.den ^ n
  else
    let n := (-k).toNat
    2 * p * s.num ^ n ≤ 2 * s.base * s.den ^ n + s.num ^ n ∧
      2 * s.base * s.den ^ n ≤ 2 * p * s.num ^ n + s.num ^ n

instance (s : Scale) (p : Nat) (k : Int) : Decidable (RoundsStep s p k) := by
  unfold RoundsStep; split <;> infer_instance

/-- The steps considered: k ∈ [−8, 24), far wider than any page needs. -/
def stepRange : List Int := (List.range 32).map (fun (i : Nat) => (i : Int) - 8)

/-- `p` px is on the scale: it is the rounding of some step. -/
def OnScale (s : Scale) (p : Nat) : Prop := ∃ k ∈ stepRange, RoundsStep s p k

instance (s : Scale) (p : Nat) : Decidable (OnScale s p) := by unfold OnScale; infer_instance

/-- A role is exactly its assigned step, in whole px. -/
def IsStep (s : Scale) (z : Size) : Prop := RoundsStep s z.px z.step

instance (s : Scale) (z : Size) : Decidable (IsStep s z) := by unfold IsStep; infer_instance

/-- Consecutive sizes are a perceptible step apart: each is ≥ 10% larger than the last. -/
def Separated : List Nat → Prop
  | a :: b :: rest => 11 * a ≤ 10 * b ∧ Separated (b :: rest)
  | _ => True

instance : (l : List Nat) → Decidable (Separated l)
  | [] => isTrue trivial
  | [_] => isTrue trivial
  | a :: b :: rest =>
    have : Decidable (Separated (b :: rest)) := instDecidableSeparated (b :: rest)
    if h : 11 * a ≤ 10 * b ∧ Separated (b :: rest) then isTrue h else isFalse h

end Brand
