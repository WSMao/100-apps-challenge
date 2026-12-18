# 0003. JSON-Only Project Import with IndexedDB Asset Store

Status: accepted

We dropped `.neuro.png` and `.neuro.svg` project-restoration imports and standardized project import/export on `.neuro.json`, backed by a dedicated IndexedDB Asset table for binary media (images) at runtime and Base64 Data URL embedding upon JSON export. Maintaining zlib-compressed state payloads inside PNG/SVG metadata added brittle encoding complexity without supporting rich media assets cleanly; `.neuro.json` keeps single-file portability while leaving room to upgrade to a `.neuro.zip` bundle if large local video files are introduced later.

**補註（#131）**：PNG／SVG 匯出不再內嵌壓縮的專案資料（原本的 `data-neuro-payload` 屬性與 PNG `tEXt` chunk），同時移除 `pako` 依賴。既然無法匯入，內嵌只會增加檔案大小並多維護一套編碼邏輯；本機 `.neuro.json` 已是專案正本（ADR-0007），PNG／SVG 就只是圖片，匯出檔名為 `.png`／`.svg`。
