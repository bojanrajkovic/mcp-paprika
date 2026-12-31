import type { AllowlistInput, VerifiedIdentity } from "../../../src/auth/allowlist.js";
import type { AuthCodeState, AuthRequestState } from "../../../src/auth/types.js";

import { nowSeconds } from "../../../src/auth/tokens.js";
import { AuthCodeStateSchema, AuthRequestStateSchema } from "../../../src/auth/types.js";

/**
 * Factory for creating test VerifiedIdentity objects (the post-allowlist
 * identity claim shape consumed by TokenStore.issueAccessRefreshPair and
 * carried through OAuthToken / AuthCodeState).
 */
export function makeVerifiedIdentity(overrides?: Partial<VerifiedIdentity>): VerifiedIdentity {
  return {
    email: "user@example.com",
    sub: "sub-123",
    source: "email",
    ...overrides,
  };
}

/** An allowlist that includes the person from {@link makeVerifiedIdentity}. */
export const ALLOWLIST: AllowlistInput = { emails: new Set(["user@example.com"]), subs: new Set() };

/**
 * Defaults shared by AuthRequestState and AuthCodeState test factories.
 * Captures the seven fields the two schemas have in common; the per-factory
 * functions below add their schema-specific fields and merge caller overrides.
 */
const SHARED_STATE_DEFAULTS = {
  clientId: "00000000-0000-4000-8000-000000000001",
  codeChallenge: "dGVzdC1jb2RlLWNoYWxsZW5nZS10ZXN0LWNvZGUtY2hhbGxlbmdl",
  codeChallengeMethod: "S256",
  redirectUri: "http://localhost:3000/callback",
  resource: "https://api.example.com",
  scope: "openid email profile",
} as const;

/**
 * Factory for creating test AuthRequestState objects.
 * All fields required by AuthRequestStateSchema are provided as defaults.
 */
export function makeAuthRequestState(overrides?: Partial<AuthRequestState>): AuthRequestState {
  return AuthRequestStateSchema.parse({
    ...SHARED_STATE_DEFAULTS,
    claudeState: "claude-state-1",
    ourNonce: "nonce-1",
    createdAt: nowSeconds(),
    ...overrides,
  });
}

/**
 * Factory for creating test AuthCodeState objects.
 * All fields required by AuthCodeStateSchema are provided as defaults.
 */
export function makeAuthCodeState(overrides?: Partial<AuthCodeState>): AuthCodeState {
  return AuthCodeStateSchema.parse({
    ...SHARED_STATE_DEFAULTS,
    identity: {
      email: "test@example.com",
      sub: "sub-test-1",
      source: "email",
    },
    createdAt: nowSeconds(),
    ...overrides,
  });
}
