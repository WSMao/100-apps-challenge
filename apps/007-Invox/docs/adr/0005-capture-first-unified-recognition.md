---
status: accepted
---

# Capture-First Document Scanner (`VNDocumentCameraViewController`) with Static Vision Recognition

On iOS, Invox uses Apple's native `VNDocumentCameraViewController` (the same system document scanner used by Apple Notes) to capture a sharp, glare-reduced, perspective-corrected static image of each invoice first, and then runs a single high-accuracy Apple `Vision` pass (`VNDetectBarcodesRequest` for Taiwan e-invoice dual QR codes + `VNRecognizeTextRequest` for `zh-Hant` OCR with normalized coordinates) on that flattened image.

## Considered Options
- **Live `AVCaptureSession` preview-frame streaming with real-time AR overlay**: Tested on physical iPhone 15 hardware; continuous camera shake caused oscillating OCR values, `.resizeAspectFill` preview cropping caused overlay coordinate drift, and low-resolution preview frames struggled with small text on long thermal receipts.

## Consequences
- Eliminates frame-to-frame OCR jitter and guarantees 1:1 pixel-aligned translucent green OCR overlays drawn directly over the static flattened invoice image (preserving the QR/OCR toggle, red QR-failure badge, eye visibility toggle, and Confirm/Edit actions).
- Preserves high-resolution image clarity for long receipts and produces clean archival JPEGs for the merged A4 PDF.
