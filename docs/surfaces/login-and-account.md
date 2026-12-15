# Login and account

Part of the conventions in the root `CLAUDE.md` (vocabulary, layout, accessibility apply here too).

- Behaviour follows Research's inventory of Uwazi (`dev/results/uwazi-auth-flows.md` in the main
  checkout). Mock state is `atoms/auth.ts` (sessionStorage, cleared by Reset demo data): a password
  per user (seed accounts `uwazi`; an invited user without one has none), the failed-login count,
  recovery keys (24 h, spent on use; the key `expired` never works), unlock codes and the outbox.
  The one 2FA code is `MOCK_2FA_CODE` (246810), for setup and for the login's second step.
- `sessionStateAtom` (`atoms/users.ts`) is signed in or out. The prototype opens signed in as
  `signedInUserIdAtom`. Log out (`logOutAtom`) goes to the Library: a public collection (Settings ›
  Collection, Public collection) shows it to the anonymous visitor with Log in in the navbar and no
  Settings or Tools (`settingsAccessAtom` allows nothing); a private one (the default) shows only the
  login screen (`App`). `endSessionAtom` (Dev panel › End session) is an ended session: the login
  screen with a note, then back to the last work view (`returnToAtom`, a prototype addition).
- Screens without the navbar, on `AuthLayout` (`components/auth/AuthLayout.tsx`): `LoginView`
  (appView `login`: Log in, Two-step verification, Forgot password as modes of one page),
  `SetPasswordView` (`set-password`) and `UnlockAccountView` (`unlock-account`), opened from
  `authLinkAtom`. What a finished flow did shows in the login screen's message line
  (`loginNoticeAtom`); Uwazi uses toasts and these screens have no Beacon.
- Forgot password ends on its own screen (`LoginView` mode `sent`, huridocs/uwazi issue 9748):
  "Check your email", the address on a line of its own, Back to log in, Send it again and Use
  another email. It stays until the user leaves it and reads the same for any address.
- Kept from Uwazi: username only; one "Login failed" for an unknown user, a wrong password and a
  locked account, after a random 500–1000 ms; six failed passwords or codes lock the account and
  send Account locked; forgot password answers the same for any email; a saved password clears the
  lock and returns to log in without signing in; the unlock link does the same; the welcome email is
  always sent and an admin's password on a new user is optional; every user Save, Reset 2FA and
  Unlock asks for the admin's password (`PasswordConfirmModal` checks it); no self-service 2FA
  disable.
- Emails do not leave the prototype: `SentEmailsModal` lists them (Welcome, Password recovery,
  Account locked, Uwazi's subjects and bodies) and their link opens the page. It opens from the
  auth screens' `DemoAccounts` note, Users & Groups and the Dev panel.
- Password strength (huridocs/Internal-Issues#591): where a password is set (Account, the user
  form, `SetPasswordView`), `PasswordStrength` (`components/shared/`) sits under the field: three
  segments and one line, with guidance when empty ("At least N characters. A short phrase works
  well."); typed, the line is the level and advice, never the character count. It advises and
  blocks nothing; Save stays enabled. The estimate (`utils/passwordStrength.ts`) is length in code points against one number,
  `PASSWORD_POLICY.minLength` (unsettled: the issue proposes 15, OWASP L1 allows 8). Every boundary
  and line of copy derives from it: the minimum or more is Strong, the last third of the way to it
  (two thirds, rounded up) Fair, shorter Weak. A short list of common passwords and one repeated
  character read Weak at any minimum; no composition rules. Weak and Fair
  are amber, Strong green, never seal. Those fields have Show / Hide (`PasswordInput` in Settings,
  `AuthPasswordField` on the auth screens). Log in and `PasswordConfirmModal` show nothing.
  Detail: `handoff/PATTERNS.md` Part 6.
