---
status: accepted
---

# Unidirectional Handoff in Companion Mode (Phone Captures, Desktop Reviews & Writes)

In Companion Mode (LAN pairing), the iOS phone acts strictly as a capture, perspective-correction, and on-device QR/OCR peripheral that pushes each Invoice Document (image + extracted fields) to the paired Windows desktop. The desktop exclusively renders the Review Dialog, handles user edits, executes Google Sheets writes, and exports the merged PDF—the phone does not open an editable Review Dialog or write to Google Sheets while paired.

## Considered Options
- **Bidirectional synchronized Review Dialog (edit & confirm on both phone and desktop)**: Introduces real-time field-level conflict resolution, double-submission race conditions to Google Sheets, and requires Google OAuth login on both devices simultaneously.

## Consequences
- Eliminates dual-device edit conflicts and duplicate Google Sheets writes by design.
- In Companion Mode, the phone does not need to sign in to Google Sheets; only the desktop needs Google OAuth credentials.
- Enables rapid continuous scanning on the phone while the desktop queues incoming Invoice Documents for keyboard-driven review.
