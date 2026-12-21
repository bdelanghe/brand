/- copied from bounded-systems/aya Colors/Srgb.lean (a5559f5) / bounded-systems/brand type/ (8f8ec40);
   replace with a lake require once aya is published.
   Adapted: `Color` here is a bare 8-bit code (name, r, g, b), and the composite takes its alpha as an
   argument (`compLum t f b α`) instead of reading it off the color. The arithmetic is unchanged. -/

/-! WCAG 2 contrast on 8-bit sRGB codes, in exact integer arithmetic (core Lean).

    The sRGB transfer function maps a code `c` to
      v(c) = c / (255 · 12.92)                       when c ≤ 10
      v(c) = ((c/255 + 0.055) / 1.055) ^ (12/5)      when c ≥ 11.
    Every constant is rational, so `lo/D ≤ v(c) ≤ hi/D` is an inequality between natural
    numbers (raise both sides to the 5th power). `LinBound` states exactly that. -/
namespace Brand

/-- An opaque color as shipped: its 8-bit sRGB code. -/
structure Color where
  name : String
  r : Nat
  g : Nat
  b : Nat
deriving Repr, DecidableEq, Inhabited

def D : Nat := 10 ^ 7

/-- `lo/D ≤ v(c) ≤ hi/D`, cross-multiplied. For c ≥ 11, x = (1000c + 14025)/269025 and
    lo/D ≤ x^(12/5) ⇔ lo^5 · 269025^12 ≤ (1000c + 14025)^12 · D^5. -/
def LinBound (c lo hi : Nat) : Prop :=
  (c ≤ 10 → lo * 329460 ≤ 100 * c * D ∧ 100 * c * D ≤ hi * 329460) ∧
  (11 ≤ c → lo ^ 5 * 269025 ^ 12 ≤ (1000 * c + 14025) ^ 12 * D ^ 5 ∧
            (1000 * c + 14025) ^ 12 * D ^ 5 ≤ hi ^ 5 * 269025 ^ 12)

instance (c lo hi : Nat) : Decidable (LinBound c lo hi) := by unfold LinBound; infer_instance

abbrev LinTable := Array (Nat × Nat)
def lo (t : LinTable) (c : Nat) : Nat := (t.getD c (0, 0)).1
def hi (t : LinTable) (c : Nat) : Nat := (t.getD c (0, 0)).2

/-- Relative luminance 0.2126 R + 0.7152 G + 0.0722 B as an interval, scale 10^11. -/
def lum (t : LinTable) (c : Color) : Nat × Nat :=
  (2126 * lo t c.r + 7152 * lo t c.g + 722 * lo t c.b,
   2126 * hi t c.r + 7152 * hi t c.g + 722 * hi t c.b)

/-- WCAG's 0.05 flare offset at scale 10^11. -/
def off : Nat := 5 * 10 ^ 9

/-- Dark interval `d` and light interval `l` clear `m/10` in the worst case. -/
def Clears (m : Nat) (d l : Nat × Nat) : Prop := m * (d.2 + off) ≤ 10 * (l.1 + off)

instance (m : Nat) (d l : Nat × Nat) : Decidable (Clears m d l) := by unfold Clears; infer_instance

/-- Sound: true luminances inside their intervals clear the bar too. -/
theorem clears_sound {m : Nat} {d l : Nat × Nat} {yd yl : Nat}
    (hd : yd ≤ d.2) (hl : l.1 ≤ yl) (h : Clears m d l) :
    m * (yd + off) ≤ 10 * (yl + off) := by
  unfold Clears at h
  have h1 : m * (yd + off) ≤ m * (d.2 + off) := Nat.mul_le_mul_left m (by omega)
  have h2 : 10 * (l.1 + off) ≤ 10 * (yl + off) := Nat.mul_le_mul_left 10 (by omega)
  omega

def MeetsWcag (m : Nat) (x y : Nat × Nat) : Prop := Clears m x y ∨ Clears m y x

instance (m : Nat) (x y : Nat × Nat) : Decidable (MeetsWcag m x y) := by
  unfold MeetsWcag; infer_instance

/-! ## Translucent colors

    A color at alpha α/100 is seen only composited over an opaque backdrop `b`, per channel in
    sRGB (source-over, one layer):
      c = a·f + (1 − a)·b.
    The browser stores `c` as an 8-bit code and may first quantize `a` to n/255, so the code is
    bounded from both sides: floor and ceiling of `c`, over the declared alpha and both 8-bit
    neighbours of it. `c` is linear in `a`, so its extremes over that range are at those
    endpoints, and the transfer function is increasing, so the table's `lo` at the lowest codes
    and `hi` at the highest bound the composite's luminance. -/

/-- floor and ceiling of (n·f + (d−n)·b)/d. -/
def mixLo (f b n d : Nat) : Nat := (n * f + (d - n) * b) / d
def mixHi (f b n d : Nat) : Nat := (n * f + (d - n) * b + d - 1) / d

/-- The declared alpha α/100 and its two 8-bit neighbours ⌊255a⌋/255, ⌈255a⌉/255. -/
def alphas (α : Nat) : List (Nat × Nat) :=
  [(α, 100), (255 * α / 100, 255), ((255 * α + 99) / 100, 255)]

def chanLo (f b α : Nat) : Nat := (alphas α).foldl (fun m (n, d) => Nat.min m (mixLo f b n d)) 255
def chanHi (f b α : Nat) : Nat := (alphas α).foldl (fun m (n, d) => Nat.max m (mixHi f b n d)) 0

/-- Luminance interval of `f` at alpha α/100 over the opaque `b` (scale 10^11, as `lum`). -/
def compLum (t : LinTable) (f b : Color) (α : Nat) : Nat × Nat :=
  (2126 * lo t (chanLo f.r b.r α) + 7152 * lo t (chanLo f.g b.g α) + 722 * lo t (chanLo f.b b.b α),
   2126 * hi t (chanHi f.r b.r α) + 7152 * hi t (chanHi f.g b.g α) + 722 * hi t (chanHi f.b b.b α))

end Brand
