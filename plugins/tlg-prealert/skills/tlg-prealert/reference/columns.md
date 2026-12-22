# Building a row

Columns a new row may fill. Never write any other column; people fill the rest.

## Required

If one of these is missing or uncertain, ask the user before writing the row (SKILL.md, Entry mode must-have check). Exceptions are listed under "Write now, fill later".

| Field | Header in 2026 air tabs | Other tabs' header | Value |
|---|---|---|---|
| date | `Data` | `Date`, blank header in A/B | Received date of the **first** email for this MAWB, `MM/DD`, in `timezone` |
| MAWB | `MAWB` | | `123-12345678` |
| client | `客人(client)` | `Client`, `客户` | The forwarding agent who sent the pre-alert, not the AWB shipper. Sources: 预报 `客户` column, agent code in subject, signature company. e.g. HZC → 厦门洪赞成, CN-USA Express → CNUSA, 锐诺 / mplogistics → CNUSA |
| location | `Location` | | Destination airport (end of route): `ORD`, `RFD`, `LAX` |
| weight | `实重Weight (KG)` | `Weight (KG)` | Gross weight. 预报 `总重量` > MAWB pdf gross weight > packing list G.W. Never net weight. |
| notes | `Cargo notes` | | See "Cargo notes" below. Always starts with `MM/DD ETA`. |
| pieces | `PCs` | `Total Box Qty` | Total pieces. Subject `144PCS`, 预报 `总件数`, AWB |

## Also filled when the source has it

Not required: when the source is missing, leave the cell empty and don't ask.

| Field | Header in 2026 air tabs | Value |
|---|---|---|
| chargeable weight | `计费重 chargeable weight (KG)` | `Chargeable Weight` on the AWB. If there are HAWBs (分单), use the HAWB's. |
| warehouse | `处理仓库` | From `Location`: `ORD` or `RFD` → `TLG`; `LAX` → `rayhunt`. Other locations: leave empty. |
| last mile | `last mile 尾程运输 方式` | From the 工作清单 (work list) delivery-method summary. One line per channel: `渠道 件数`. Two lines for the same channel → add the pieces. `UPS GROUND` → `UPS`, `FEDEX GROUND` → `FEDEX`. Order: non-MTB clients `UPS`, `FEDEX`, `LTL`, `FTL`, `PICKUP BY CNEE`, then any other channel (GOFO, USPS, DHL-E ...); MTB: the work list's own order. No work list → empty. |
| PMC | `PMC` | `PMC` when the pre-alert subject or body says BUP, 提整板 or 整板提货. Else empty. |

If a tab has no such header, skip that field (no error, no question).

## Cargo notes

- Non-MTB: only `MM/DD ETA`.
- MTB: line 1 `MM/DD ETA`. If boxes must be unpacked, add the line `Unpacking is required for express`. Only when the work list has **two lines for the same channel**, add those two warehouse-note lines as written.
- Nothing else (no AN, LFD, ISC, pickup, release, transfer, short pieces).

## ETA

- ETA is the **arrival** date: the expected arrival / landing time in the subject, body or 预报 `预计到达`. A flight date on the AWB is the departure date: never use it as ETA.
- Several arrival dates in one pre-alert → use the earliest.
- Only "X月X日航班" with no arrival time → use that flight date, and add a ⚠️ line in the report (`只有航班日期，转机可能晚一天`).

## Conflicts

- PCs or weight differ between the AWB (提单) and the subject, body or other files → the AWB wins. Name the difference in the report; don't ask.
- Any other conflict on a required field (except ETA) → ask (❓). Never skip the shipment because of it.

Source priority otherwise: newest follow-up > `普货空运预报.xlsx` > MAWB/HAWB pdf > invoice / packing list > subject and body.

## Write now, fill later

- **AWB not here yet** (pre-alert says the AWB comes later): write the row now with `实重Weight (KG)` and `计费重` empty. When the AWB arrives in a later email, fill both (Step 4, `old` = `""`).
- **MTB ticket with only a work list**: write the row now: `客人(client)` = `MTB`, `PCs` and `last mile` from the work list. Weight and ETA stay empty until an email gives them (Cargo notes: only the MTB lines that apply).
- Everything else that is required must be there.

## Same shipment, second email

CNUSA sends the same shipment again as a T-Link pre-alert (subject `CNUSA-艾递爱-PRE-ALERT-…`). It is the same MAWB: don't add a row. Only compare the pieces; a difference is a ❓.

## Row order

Rows go in the order of the pre-alert emails' received time (oldest first) in one `appendRows` call.

## Changing an existing row

Only when certain (SKILL.md Step 4), and only these columns:

| Field | How |
|---|---|
| `PCs`, `实重Weight (KG)`, `Location`, `计费重`, `last mile`, `PMC` | `updateCells` with `old` (the value read just before; `""` for an empty cell) and the new `value` |
| `MAWB` | `updateCells`, only for a stated MAWB replacement; the new MAWB must not be in the tab |
| `Cargo notes` | Never changed from emails. Only when a person asks: `appendLine`. |

`客人(client)`, `Data`, `处理仓库` and every other column are never changed. A row is deleted only after approval (SKILL.md, Deleting rows).

## Colors

- **Shipped out (出库)** = the text in the `last mile 尾程运输 方式` cell is **green** (`fontName` `green` from `readRows` with `colors: true`). Any other text color = not shipped out yet. The warehouse sets it by hand.
- `Pallets Out` and `released?` don't mean shipped out.
- No other color has a meaning yet. New color rules come from the warehouse (橘子, 刘笑); add them here.

Example (RALERT-695-60488912-HZC-144PCS-XMN-TPE-ORD-2026.7.7):
`Data 07/08 · MAWB 695-60488912 · 客人(client) 厦门洪赞成 · Location ORD · 实重 2798 · 计费重 2798 · 处理仓库 TLG · Cargo notes 07/08 ETA · PCs 144 · last mile UPS 144`
