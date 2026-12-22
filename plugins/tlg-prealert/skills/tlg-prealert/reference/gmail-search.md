# Gmail search (search_threads)

Every mode searches Gmail this way. **No false negatives:** every message in the window is looked at, and every count in the report is exact. Never write 大约, 约, 超过 or another estimate. If something could not be checked, say exactly what (⚠️), never round it off.

Every mode searches Gmail this way. The claude.ai Gmail connector has two limits (checked 2026-10-31):

- `after:` / `before:` with epoch seconds return nothing, even when mail exists. Use only `newer_than:` and `older_than:` with `h` or `d` (e.g. `newer_than:16h older_than:8h`).
- One page holds at most 50 threads (`pageSize` max 50), and `nextPageToken` is not returned even when more exist. `resultSizeEstimate` is only an estimate. Paging does not work; never rely on it.

## Search a window

Window = the last `H` hours (`N` days = `24N` hours).

1. Search `newer_than:<H>h` plus the query terms, `pageSize` 50.
2. Fewer than 50 threads: complete. Exactly 50 (or a `nextPageToken`): it may be cut. Split the slice in two (`newer_than:<H>h older_than:<H/2>h` and `newer_than:<H/2>h`) and search each. Repeat on any slice that returns 50.
3. Smallest time slice is 1 hour. A 1-hour slice that still returns 50: split it by query, not by time. Search it twice, with `subject:(<pre-alert terms>)` and with `-subject:(<pre-alert terms>)` (terms below). A part that still returns 50: split again, e.g. `has:attachment` / `-has:attachment`, then `from:transleadgroup.com` / `-from:transleadgroup.com`. Keep splitting until every part returns under 50. Never stop at a part that returns 50.
4. Merge all parts and dedupe by thread id. Slice edges are whole hours and overlap; dedupe handles it. Never shrink the window below what was asked.
5. Cross-check: also search the whole window with `subject:(<pre-alert terms>)` alone (split the same way if it returns 50). Every thread it finds must be in the merged result. One that is missing means a slice was cut: search that slice again, split smaller.

Hours since a time `t` (epoch seconds), rounded up plus 1 for safety:
`python3 -c "import math,time; print(math.ceil((time.time()-t)/3600)+1)"`

## Query terms

- Pre-alert terms: `RALERT OR PRE-ALERT OR PREALERT OR "PRE ALERT" OR 预报 OR 空运 OR 工作清单 OR 清关资料 OR 提单 OR 主单`. `空运` catches MTB (`MTB-空运-<MAWB>-…`); `清关资料` / `提单` catch CNUSA subjects like `784-86767531清单+提单+清关资料-SHANGHAI-ORD`.
- Never exclude `transleadgroup.com` senders: pre-alerts and arrival notices are often forwarded by air@ or the ordair group.

## MAWB searches

The no-date-limit MAWB search (Step 2) uses the same rule: if it returns 50 threads, split it with `older_than:` / `newer_than:` (e.g. `newer_than:30d` and `older_than:30d`) until each part is under 50.

## Messages in a thread

Search previews show only about 5 messages per thread. When `messageCount` is larger than the messages shown, `get_thread` (`METADATA_ONLY`) to see the rest: always, for every such thread in the window, since a hidden message can be a pre-alert or a change. Count messages by their own date, not the thread's.
