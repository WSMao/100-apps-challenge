---
status: accepted
---

# On-Device Free Recognition Pipeline (QR + Native OCR + Manual Fallback)

Phase 1 performs recognition strictly on-device with zero ongoing API cost: Taiwan e-invoice dual QR code decoding first, falling back to native iOS Vision OCR with keyword/regex extraction, and surfacing any missing or low-confidence fields for immediate manual editing in the Review Dialog. BYOK cloud AI fallback and desktop batch PDF OCR (Mode 3) are explicitly deferred to Phase 2 so Phase 1 delivers zero-setup, offline-capable scanning and keeps the Windows client free of native OCR/PDF-splitting dependencies.
