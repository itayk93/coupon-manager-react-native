# Design System — Coupon Master (קופון מאסטר)

Derived from `.commandcode/taste/design/taste.md` and `src/lib/theme.ts`.

## Color & Contrast
- **Light ground**: `#faf9f6` (`lightBg`), elevated cards `#ffffff` (`lightCard`), hairline borders `rgba(16, 24, 40, 0.08)` (`lightCardBorder`), neutral sunken wells `#f2f3f7` / `#eef0f3`.
- **Brand blue**: `#1f6fd1` (`primary`), deep focus/dark accent `#154a8f` (`primaryDark`), light accent `#5b9bd8` (`primaryLight`), soft tint `#e8f2fd` (`primaryTint`).
- **Semantic status (WCAG AA compliant >= 4.5:1 text contrast)**:
  - Success: `#15803d` (`success` / `successText`) on `#dcfce7` (`successBg`)
  - Warning: `#92400e` (`warningText`) on `#fef3c7` (`warningBg`)
  - Danger: `#b91c1c` (`dangerText`) on `#fee2e2` (`dangerBg`)
  - Neutral text: `#101828` (`lightText`), `#344054` (`lightTextSecondary`), `#525c6f` (`lightTextMuted`), `#5c667a` (`lightTextSubtle`)

## Typography
- **Single family**: `Heebo` (`Heebo_400Regular`, `Heebo_500Medium`, `Heebo_700Bold`, rendered without synthetic italic or wide Hebrew letter-spacing).
- **Currency & numbers**: Currency formatted via `formatIls` (`₪` on visual left) and `fontVariant: ["tabular-nums"]` on counters, balances, dates, and codes.

## Layout & RTL Rules
- Use `rowStart` / `rowEnd` helpers from `src/lib/rtl.ts` instead of duplicating hardcoded `"row-reverse"` / `"row"` direction flips.
- Minimum 44pt interactive tap targets (`hitSlop` on smaller icons).
- Responsive tablet shell switches `BottomNav` -> right-hand `SideNav` rail (`navMode !== "bottom"` hides `BottomNav`).
- Icons exclusively via `lucide-react-native` (`ChevronRight` for Back, `ChevronLeft` for Forward).

## Motion & Accessibility
- All non-trivial entrances/exits use ease-out deceleration (`Easing.out`), duration `<= 250ms` for interactive feedback, and never scale elements from `0`.
- Every animation checks `useReduceMotion()` (`@react-navigation` / `AccessibilityInfo` via `src/hooks/useReduceMotion.ts`).
- Web keyboard focus uses crisp `2px` `#1f6fd1` `:focus-visible` outlines (`webDocumentHead.ts`, `app/+html.tsx`).
