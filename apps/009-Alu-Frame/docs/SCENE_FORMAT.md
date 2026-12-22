# `.scene` 格式（依公開樣本與第三方研究整理）

非官方規格。依據：22 個公開樣本（XML `version` 7、13、14）與 https://github.com/wubianluori/maycad-mcp 的格式研究。

## 封裝
- UTF-8 XML，不壓縮。手上所有樣本都是明文。
- 第三方研究指出 MayCAD 介面的預設存檔是**加密**的。本專案**沒有**任何加密樣本，也不內建金鑰或解密程式（合規考量）。
  `parseScene(bytes, codecs)` 接受 `SceneCodec { id, canDecode, decode }` 外掛；解不開時丟 `SceneFormatError`，附檔案大小與前 16 bytes。

## 結構
```
<scene>
  <version/> <software_version/> <vendors/> <metric/> …
  <objects><object/>…</objects>
  <connection_data><connectorset><src_id/><dst_id/><data/></connectorset>…</connection_data>
  <variable_manager/> <design_title/> …
</scene>
```
已知缺 `<vendors>` 或 `<metric>` 時 MayCAD 可能拒載（第三方實測，本專案無法驗證）。

## 單位與座標
XML 為 **cm**（內部 ×10 成 mm）。右手系，Y 向上。
`<rotation>`：16 浮點列主序 4×4，前三欄是局部 X、Y、Z 在世界中的方向，第 4 欄平移。`<position>` 通常是 0。
`<transform>`（CornerPiece）：上述矩陣的轉置。

## 物件
| type | 重要欄位 | 對應內部 |
| --- | --- | --- |
| Profile | `height`=長度、`width`(局部X)、`length`(局部Z)、`profile`=`PROF40-4040L`、`topcoverid`/`botcoverid`、`slicetop`/`slicebottom`（斜切）、`accessories` | `Profile`，原點在起端中心，沿 +Y 長出 |
| Cover | `orient`、`profile`=`CAP40SQ4040` | 掛在型材端的 `endcap` |
| SlotAccessory | `profile`=型號、`mount_method`、`parent` | 依型號分類：foot / caster / bracket / plate / tnut / bolt / other |
| Panel | `contour`（局部 XY 點）、`profile`=`PANL_…-19.0MM`、`cust_color` | `Panel`，往局部 +Z 擠出，厚度取自型號 |
| CornerPiece | `template`、`transform` | `cornerpiece` 配件 |

型號命名 `PROF<系列>-<短邊><長邊>[L]`。截面尺寸以 `width`/`length` 為準；若寬<高（與型錄方向相反），內部補 90° 並記 `swapped`，回寫時還原。

## connectorset.data
逗號分隔：第 1 欄類型（`CT_THREAD_TO_SLOT`、`CT_FASTENER_SLOT`…）、第 2 欄連接件型號（可空）、第 7 欄螺母型號。
兩端都是型材 → 接點覆寫；否則視為緊固件，計入 `hardware`。

## 往返（round-trip）
匯入時保留整份原始 XML。匯出時以原物件節點為底，只改幾何與尺寸欄位，所以未知欄位、斜切資料、作者資訊會保留；讀不懂的物件原樣寫回。
限制：
- 改過長度的斜切型材，`slicetop`/`slicebottom` 不會重算。
- 本專案新增的角碼、配件使用自訂型號，MayCAD 不一定認得。
- **匯出檔未在真正的 MayCAD 上開啟驗證過。**

## CLI
```bash
pnpm scene info fixtures/samples/wubianluori/11_rectangular_frame.scene
pnpm scene to-json in.scene out.json
pnpm scene from-json out.json again.scene
```
