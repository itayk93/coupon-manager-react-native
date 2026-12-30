import { describe, expect, it } from 'vitest';
import {
  assertAuthRowUnclaimed,
  assertSessionBelongsTo,
  escapeLikePattern,
  IdentityMismatch,
  normalizeEmail,
  sameEmail,
} from '../functions/_shared/authIdentity.ts';

describe('email matching', () => {
  it('ignores case and surrounding space, and never matches an empty address', () => {
    expect(normalizeEmail('  Victim@Example.COM ')).toBe('victim@example.com');
    expect(sameEmail('Victim@Example.com', 'victim@example.com')).toBe(true);
    expect(sameEmail('', '')).toBe(false);
    expect(sameEmail(null, undefined)).toBe(false);
  });

  it('escapes the LIKE wildcards an address can carry', () => {
    expect(escapeLikePattern('first_last@example.com')).toBe('first\\_last@example.com');
    expect(escapeLikePattern('100%@example.com')).toBe('100\\%@example.com');
    expect(escapeLikePattern('back\\slash@example.com')).toBe('back\\\\slash@example.com');
  });
});

describe('a minted session', () => {
  it('belongs to the Auth user it was resolved for', () => {
    expect(() => assertSessionBelongsTo('auth-a', 'auth-a')).not.toThrow();
  });

  it('is refused when Auth minted it for a different row', () => {
    expect(() => assertSessionBelongsTo('auth-a', 'auth-b')).toThrow(IdentityMismatch);
    expect(() => assertSessionBelongsTo('auth-a', null)).toThrow(IdentityMismatch);
    expect(() => assertSessionBelongsTo(null, 'auth-a')).toThrow(IdentityMismatch);
  });
});

describe('adopting an Auth row', () => {
  it('is allowed while nothing owns it, or when this account already does', () => {
    expect(() => assertAuthRowUnclaimed('auth-a', null, 2)).not.toThrow();
    expect(() => assertAuthRowUnclaimed('auth-a', undefined, 2)).not.toThrow();
    expect(() => assertAuthRowUnclaimed('auth-a', 2, 2)).not.toThrow();
  });

  it('is refused when another application row owns it', () => {
    expect(() => assertAuthRowUnclaimed('auth-a', 3, 2)).toThrow(IdentityMismatch);
  });
});
