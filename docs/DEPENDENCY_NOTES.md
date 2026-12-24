# Dependency & Capacitor Plugin Alignment Notes (`v0.9.10` -> `v1.0`)

## 1. Capacitor 7 Plugin Version Matrix

Prvlar currently ships on **`@capacitor/core@^7.0.0`** (Android minimum SDK API 23). Every official and community Capacitor plugin MUST match the active `@capacitor/core` major and satisfy `npm view <pkg> peerDependencies`.

| Package | Pinned / Range | `peerDependencies` | Notes & Upgrade Policy |
| :--- | :--- | :--- | :--- |
| `@capacitor-community/text-to-speech` | **`6.1.0`** (exact) | `@capacitor/core >= 7.0.0` | **No `7.x` version was published to npm** (`6.1.0` jumps directly to `8.0.0`–`8.0.2` and `9.0.0`). `8.0.2` requires `@capacitor/core >= 8.0.0` and MUST NOT be installed until a dedicated Capacitor 8 migration branch (which raises Android `minSdkVersion` from API 23 to API 24). |
| `@capacitor-community/file-opener` | `^7.0.1` | `@capacitor/core ^7.0.0` | `8.0.1` requires `@capacitor/core >= 8.0.0`; keep on `7.x` while on Capacitor 7. |
| `@capacitor/local-notifications` | `^7.0.7` | `@capacitor/core ^7.0.0` | Never `await` the Capacitor `LocalNotifications` proxy object directly (`LocalNotifications.then()` throws on Android); wrap inside `{ n: LocalNotifications }` (`src/notify.js`) and `await` concrete methods only. |
| `@capacitor/keyboard` | `^7.0.6` | `@capacitor/core ^7.0.0` | Paired with `android:windowSoftInputMode="adjustResize"`, `100dvh`, and `visualViewport` bottom-bar lift (`src/keyboard.js`). |

## 2. Android Reminder Permissions & Play Policy Alignment

- **`USE_EXACT_ALARM` Excluded:** `android.permission.USE_EXACT_ALARM` is restricted by Google Play policy to apps whose primary purpose is an alarm clock or calendar. `scripts/native-assets.mjs` deliberately does **not** inject `USE_EXACT_ALARM`.
- **Inexact / Idle-Aware Reminders + Doze Disclosure:** Study, exam, task, and focus-timer reminders use `@capacitor/local-notifications` with `allowWhileIdle: true` (plus `SCHEDULE_EXACT_ALARM` bounded to `android:maxSdkVersion="32"` for legacy Android 12/12L compatibility). Both **Settings › Notifications** and **Planner › Goals › Reminders** surface `DOZE_DELAY_NOTICE` explaining that Android Doze and battery saver may delay background reminders by a few minutes.
