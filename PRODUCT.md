# Coupon Master (קופון מאסטר) — Product Spec

Hebrew RTL-first personal coupon and voucher wallet built with Expo, React Native, React Native Web, and Supabase.

## Core Surfaces
- **Dashboard (`app/(tabs)/index.tsx`, `HomeScreen.tsx`)**: Active wallet KPIs, expiring-soon hero (`CouponAccessHero`), company balance slider (`CompanyCardsSlider`), and drill-down bottom sheets (`CompanySheet`, `KpiDrilldownModal`).
- **Coupons (`app/(tabs)/coupons.tsx`, `CouponsListScreen.tsx`, `CouponDetailScreen.tsx`)**: Filterable coupon list with tablet split-view (`useDuoPanes`), swipe/hold usage reporting (`QuickUsageModal`), barcode display (`CouponBarcodeView`), and full coupon editing (`AddEditCouponScreen`, `BulkImportScreen`).
- **Statistics (`app/(tabs)/statistics.tsx`, `StatisticsScreen.tsx`, `MilestonesScreen.tsx`, `MonthlyRecapsScreen.tsx`, `WhereBoughtScreen.tsx`)**: Monthly savings and redemption charts, milestones, Wrapped-style recaps, and purchase-location analytics.
- **Sharing (`app/(tabs)/sharing.tsx`, `SharingScreen.tsx`)**: Shared coupons, outgoing share/transfer management, and sales ledger (`SoldCouponsScreen`).
- **Account (`app/(tabs)/settings.tsx`, `SettingsScreen.tsx`, `ProfileScreen.tsx`)**: Profile and avatar selection, dark mode, notification/widget settings, biometric lock, AI consent and external agent authorization (`AgentConnectionsScreen`), trash recovery (`RecentlyDeletedScreen`), and GDPR account export/deletion.

## Constraints
- Primary UI copy is concise, calm Hebrew without punctuation clutter (no trailing exclamation marks or emojis inside operational status copy).
- Web output runs as `single` bundle with runtime head injection (`src/lib/webDocumentHead.ts`) setting `lang="he"` while layout handles RTL explicitly via `row-reverse` (`src/lib/rtl.ts`).
- Native & web asset budgets are governed by `CLAUDE.md` (`<= 10MB` JS bundle, `<= 6MB` assets).
