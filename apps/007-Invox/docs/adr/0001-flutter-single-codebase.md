---
status: accepted
---

# Flutter Single Codebase for Cross-Platform Mobile & Desktop

We chose Flutter as a single codebase targeting iOS + Windows in Phase 1 (and Android + macOS in Phase 2). Because Standalone Mobile Mode requires the full review, schema configuration, Google Sheets write, and PDF export workflow—identical to Companion Mode on desktop—a single UI codebase avoids maintaining two separate frontends while still letting us call native `VisionKit` / `Vision` APIs on iOS via thin platform channels.

## Considered Options
- **React Native (Expo) + Tauri (React)**: Shares TypeScript domain logic, but requires building and maintaining two distinct UI layers (RN vs. Web DOM).
- **Cloud-Hosted Server + Thin Web Clients**: Simplifies client maintenance, but violates zero-cost operation (OCR and PDF image rendering require paid non-sleeping compute) and breaks offline/fast on-device capture.
- **Local Desktop Hub + Mobile Web (PWA)**: Zero cloud cost, but cannot support Standalone Mobile Mode with native-grade perspective correction and on-device OCR.
