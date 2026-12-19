---
status: accepted
---

# Google Sheets via `drive.file` Scope as Primary Real-Time Store

Confirmed Invoice Documents are written directly to the user's Google Sheets via the Google Sheets API using only the non-sensitive `https://www.googleapis.com/auth/drive.file` OAuth scope, with no Invox-hosted cloud database. Using `drive.file` restricts access solely to spreadsheets created by or explicitly selected for Invox, avoiding expensive CASA security audits and sensitive-scope verification while keeping developer and user costs at \$0.

## Considered Options
- **Local `.xlsx` live write**: Blocked on Windows whenever the user has the `.xlsx` file open in Microsoft Excel (OS file lock), and cannot sync directly from Standalone Mobile Mode.
- **Full `spreadsheets` OAuth scope**: Classified as a sensitive scope requiring stricter verification and granting unnecessary access to all of a user's spreadsheets.
