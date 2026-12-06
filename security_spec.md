# VYBE Stage 2 — Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants

1. **Identity Ownership**: A user can only create or edit `/users/{userId}` when `request.auth.uid == userId` and `request.auth.token.email_verified == true`.
2. **Atomic Username Uniqueness**: Creating `/users/{userId}` MUST atomically claim `/usernames/{username}` in the same write batch (`getAfter(/databases/$(database)/documents/usernames/$(incoming().username)).data.uid == request.auth.uid`). Changing a username MUST atomically claim the new `/usernames/{newUsername}` and release `/usernames/{oldUsername}`.
3. **Zero PII Leakage**: Public `/users/{userId}` documents NEVER store `email`, `phone`, or `location`. Private settings and email metadata reside exclusively in `/users/{userId}/private/settings`, which denies all reads and writes to non-owners.
4. **Counter & Field Immutability**: `uid`, `createdAt`, `followersCount`, `followingCount`, and `postsCount` are immutable on client profile updates and must start at `0` on creation.
5. **Temporal Integrity**: `createdAt == request.time` on creation and `updatedAt == request.time` on creation and update.
6. **Path Hardening & Size Bounds**: Every path ID (`userId`, `username`) is validated against strict regex & length bounds; every string field enforces explicit `.size()` upper limits.
7. **Secure List Queries**: No blanket `allow list: if isSignedIn()`. `/usernames` and `/users/{userId}/private` deny `list` completely. `/users` `list` restricts results to `resource.data.isPrivate == false || resource.data.uid == request.auth.uid`.

## 2. The "Dirty Dozen" Adversarial Payloads

| # | Target Path | Attack Vector | Expected Result |
|---|-------------|---------------|-----------------|
| 1 | `/users/victim_uid` | **Identity Spoofing**: Attacker tries to create profile for another UID (`uid: 'victim_uid'`) | `PERMISSION_DENIED` |
| 2 | `/users/attacker_uid` | **Shadow Field Injection**: Valid profile create plus ghost field `isAdmin: true` | `PERMISSION_DENIED` |
| 3 | `/users/attacker_uid` | **Counter Inflation on Create**: Setting `followersCount: 99999` during registration | `PERMISSION_DENIED` |
| 4 | `/users/attacker_uid` | **Counter Tampering on Update**: Modifying `followersCount` during profile edit | `PERMISSION_DENIED` |
| 5 | `/users/attacker_uid` | **Orphaned Username Bypass**: Creating `/users/{uid}` without atomically creating `/usernames/{username}` | `PERMISSION_DENIED` |
| 6 | `/usernames/taken_handle` | **Username Hijacking**: Updating or overwriting an existing `/usernames/{username}` owned by another user | `PERMISSION_DENIED` |
| 7 | `/users/attacker_uid` | **Unverified Email Write**: Authenticated user with `email_verified: false` attempts profile creation | `PERMISSION_DENIED` |
| 8 | `/users/victim_uid/private/settings` | **PII Exfiltration**: Signed-in non-owner tries `get` on another user's private settings | `PERMISSION_DENIED` |
| 9 | `/users/attacker_uid` | **Value Poisoning (Oversized Bio)**: Bio string > 240 characters or invalid `photoURL` (`javascript:alert(1)`) | `PERMISSION_DENIED` |
| 10 | `/users/attacker_uid` | **Temporal Forgery**: Supplying backdated client timestamp instead of `request.time` | `PERMISSION_DENIED` |
| 11 | `/usernames` | **Collection Scraping (`list`)**: Attempting to enumerate all usernames via `list` query | `PERMISSION_DENIED` |
| 12 | `/users/attacker_uid` | **Immutable Field Tampering**: Trying to mutate `createdAt` or `uid` on profile update | `PERMISSION_DENIED` |
