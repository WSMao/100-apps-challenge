---
status: accepted
---

# Live Camera Document Pipeline (`AVCaptureSession` + `Vision`) with Real-Time Overlay

On iOS, Invox uses a custom `AVCaptureSession` + Apple `Vision` (`VNDetectDocumentSegmentationRequest` / `CIPerspectiveCorrection`, `VNDetectBarcodesRequest`, and `VNRecognizeTextRequest`) camera pipeline rather than Apple's stock `VNDocumentCameraViewController` modal. Because `VNDocumentCameraViewController` does not permit custom overlays inside its camera feed, building directly on `AVCaptureSession` + `Vision` preserves native-grade perspective correction and zero-cost on-device recognition while enabling real-time translucent green QR summaries, coordinate-aligned OCR text overlays, an eye visibility toggle, and manual QR/OCR mode switching over the live feed.
