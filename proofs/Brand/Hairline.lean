import Brand.Srgb

/-! The hairline: one opaque ink, laid over a surface at a whole-percent alpha.

    A rule is non-text UI (WCAG 1.4.11), so it must clear 3:1 against what it is drawn on. It ships
    translucent, so what a reader sees is the composite (Srgb.lean, `compLum`), and the surfaces it
    must clear are not a hand-kept list: they are every opaque primitive whose luminance lower bound
    is ≥ the declared cutoff (`IsLight`, cutoff from proofs/scale.json), computed here from the
    shipped codes. -/
namespace Brand

/-- A surface is light when its WCAG luminance is ≥ `m` (at `lum`'s scale, 10^11) even at the low
    end of its interval. `m` is a choice: proofs/scale.json `hairline.lightMin`, in the blessed
    color/hairline record, emitted as `Brand.hairlineLightMin`. -/
def IsLight (m : Nat) (t : LinTable) (c : Color) : Bool := decide (m ≤ (lum t c).1)

/-- The light surfaces among `p`, in token order. -/
def lightOf (m : Nat) (t : LinTable) (p : List Color) : List Color := p.filter (IsLight m t)

/-- The color named `n` in `p` (the default, all zeros, when absent). -/
def colorOf (p : List Color) (n : String) : Color := (p.find? (·.name == n)).getD default

/-- `f` at α% over `s` meets `m` tenths (30 = 3:1) in the worst case. -/
def HairlineMeets (t : LinTable) (m : Nat) (f s : Color) (α : Nat) : Prop :=
  MeetsWcag m (compLum t f s α) (lum t s)

instance (t : LinTable) (m : Nat) (f s : Color) (α : Nat) : Decidable (HairlineMeets t m f s α) := by
  unfold HairlineMeets; infer_instance

/-- A #RRGGBBAA literal as shipped. -/
structure Hex8 where
  r : Nat
  g : Nat
  b : Nat
  a : Nat
deriving Repr, DecidableEq

/-- `h` is `f` at α%: same code, alpha byte round(255·α/100). -/
def IsAt (h : Hex8) (f : Color) (α : Nat) : Prop :=
  h.r = f.r ∧ h.g = f.g ∧ h.b = f.b ∧ h.a = (255 * α + 50) / 100

instance (h : Hex8) (f : Color) (α : Nat) : Decidable (IsAt h f α) := by unfold IsAt; infer_instance

end Brand
