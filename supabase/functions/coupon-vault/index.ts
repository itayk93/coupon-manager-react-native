import { handleCouponVault } from '../_shared/couponVaultHandler.ts';
Deno.serve((req: Request) => handleCouponVault(req));
