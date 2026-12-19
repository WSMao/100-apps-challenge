# Invox

Invox is a cross-platform Taiwan invoice scanning, on-device OCR extraction, LAN review sync, Google Sheets export, and PDF archival tool.

## Language

### Core Domain

**發票單據 (Invoice Document)**:
A single physical invoice or receipt captured as a perspective-corrected image, together with its extracted field values and confirmation state.
_Avoid_: Photo, scan file, receipt image (when referring to the combined image + data entity)

**作業批次 (Batch)**:
A grouped collection of Invoice Documents processed together during one work session, which can be exported as a single merged PDF archive.
_Avoid_: Folder, project, album

**欄位範本 (Field Schema)**:
The user-configured ordered list of invoice fields (e.g., date, invoice number, seller tax ID, amount) that determines which values are extracted, displayed in the review dialog, and written as columns to Google Sheets.
_Avoid_: Template (too generic), column map

**確認視窗 (Review Dialog)**:
The interactive view displaying a captured Invoice Document image alongside its extracted fields for immediate inline editing and confirmation. Shown on the phone in Standalone Mobile Mode, and exclusively on the desktop in Companion Mode.
_Avoid_: Preview modal, edit form

**待同步佇列 (Pending Sync Queue)**:
The local queue of confirmed Invoice Documents whose Google Sheets write failed or occurred offline, awaiting automatic or manual retry once connectivity returns.
_Avoid_: Drafts, failed items

**待確認佇列 (Review Queue)**:
The FIFO queue on the desktop in Companion Mode holding incoming Invoice Documents pushed from the paired phone so continuous scanning never interrupts the item currently open in the Review Dialog.
_Avoid_: Inbox, upload queue

**配對碼 (Pairing QR)**:
A one-time QR code displayed by the desktop app containing its LAN endpoint and ephemeral session token, scanned by the phone to establish a Companion Mode connection.
_Avoid_: Login QR, invite link

### Operating Modes

**手機獨立模式 (Standalone Mobile Mode)**:
Phase 1 mode where the iOS app performs capture, on-device recognition, Review Dialog editing, Google Sheets write, and merged PDF export entirely without a paired desktop.
_Avoid_: Offline mode (standalone mobile can still write to Google Sheets online)

**雙端協作模式 (Companion Mode)**:
Phase 1 mode where the iOS app acts purely as a LAN capture-and-OCR scanner—sending perspective-corrected images and extracted field data to the paired Windows desktop—while the desktop exclusively owns the Review Dialog, editing, Google Sheets writes, and merged PDF export.
_Avoid_: Remote mode, cloud sync mode, bidirectional editor
