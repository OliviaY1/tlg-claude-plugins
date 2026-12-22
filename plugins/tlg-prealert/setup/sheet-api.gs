/**
 * Sheet API (Google Apps Script, standalone project in the work account).
 *
 * A small, private web API Claude calls to read, add, edit and delete rows in Google Sheets.
 * It works on any spreadsheet the account can edit, but only on those listed in
 * SETTINGS.allowedSheets. It runs only when called: no schedule, no Gmail, no attachments.
 *
 * Every call is a POST with JSON and must carry the secret key. "spreadsheet" is the sheet's
 * link or ID; it may be left out when allowedSheets has exactly one entry.
 *   {"key", "action": "listTabs",    "spreadsheet"}
 *     -> {"spreadsheet": {"id", "name", "url"}, "tabs": [{"name", "rows", "columns"}]}
 *   {"key", "action": "getHeaders",  "spreadsheet", "tab", "headerRow": 1}
 *     -> {"headers": [{"column": "C", "name": "MAWB"}, ...]}
 *   {"key", "action": "readRows",    "spreadsheet", "tab", "match": {"MAWB": "695-60488912"}}
 *   {"key", "action": "readRows",    "spreadsheet", "tab", "lastN": 20}
 *   {"key", "action": "readRows",    "spreadsheet", "tab", "row": 357}
 *   {"key", "action": "readRows",    "spreadsheet", "tab", "lastN": 3000, "columns": ["MAWB", "客人(client)"]}
 *     -> {"headers": [...], "rows": [{"row": 357, "values": {"MAWB": "...", ...}}]}
 *   Add "colors": true to readRows to also get each cell's colors (cells with a white
 *   background and black text are left out):
 *     -> "rows": [{"row", "values", "colors": {"last mile 尾程运输 方式":
 *          {"background": "#ffffff", "font": "#00b050", "fontName": "green"}}}]
 *   {"key", "action": "lookup",      "spreadsheet", "tab" or "tabs": [...], "keys": ["695-60488912", ...]}
 *     -> {"results": [{"key": "695-60488912", "found": [{"tab": "...", "row": 357}]}, {"key": "...", "found": []}]}
 *   {"key", "action": "appendRows",  "spreadsheet", "tab", "rows": [{"MAWB": "695-60488912", "PCs": 144}]}
 *     -> {"results": [{"key": "...", "addedRow": 385} | {"key": "...", "skipped": "already in the tab"}]}
 *   {"key", "action": "updateCells", "spreadsheet", "tab", "updates": [
 *       {"row": 357, "MAWB": "695-60488912", "column": "PCs", "old": "144", "value": 140},
 *       {"row": 357, "MAWB": "695-60488912", "column": "Cargo notes", "appendLine": "11/05 ETA 08:20"}]}
 *     -> {"results": [{"row": 357, "column": "PCs", "updated": true, "old": "144", "value": "140"}
 *                    | {"row": 357, "column": "PCs", "skipped": "...", "current": "142"}]}
 *   {"key", "action": "deleteRows",  "spreadsheet", "tab", "rows": [{"row": 385, "MAWB": "695-60488912"}]}
 *     -> {"results": [{"row": 385, "deleted": true, "values": {...}} | {"row": 385, "skipped": "..."}]}
 *   {"key", "action": "setColors",   "spreadsheet", "tab", "updates": [
 *       {"row": 357, "MAWB": "695-60488912", "column": "last mile 尾程运输 方式",
 *        "font": "#00b050", "oldFont": "#000000"},
 *       {"row": 357, "MAWB": "695-60488912", "column": "PCs", "background": "#ffff00", "oldBackground": "#ffffff"}]}
 *     -> {"results": [{"row": 357, "column": "...", "updated": true, "background"?, "font"?}
 *                    | {"row": 357, "column": "...", "skipped": "...", "current": {"background", "font"}}]}
 *
 * Optional on every tab action: "headerRow" (default 1) and "keyColumn" (default
 * SETTINGS.keyColumn, "MAWB"), the column that identifies a row.
 *
 * Colors are read from the cell's own format. A color that comes from conditional formatting
 * is not seen (the API reads the color the cell would have without the rule).
 *
 * Columns are named by their header text (matched after trimming and collapsing spaces and
 * line breaks, ignoring case), so tabs with different column orders all work. Use a column
 * letter only where the header is blank or repeated.
 *
 * lookup is read-only and reads only the key column (MAWB), for checking which shipments are
 * already in the sheet. It accepts several tabs; a tab without the key column is reported in
 * "skippedTabs" instead of failing the call.
 *
 * Safety rules:
 *   - Only spreadsheets in SETTINGS.allowedSheets can be opened.
 *   - appendRows writes below the last row that has a value in the key column, never
 *     overwrites a filled cell, and skips a row whose key is already in the tab.
 *   - updateCells changes only the columns in SETTINGS.editableColumns, only in a row whose key
 *     (MAWB) still matches, and only if the cell still holds "old" (send "" for an empty cell).
 *     Columns in SETTINGS.appendOnlyColumns are never overwritten: "appendLine" adds a new line.
 *     A cell is never set to empty, and a new MAWB already in the tab is refused.
 *   - setColors changes a cell's background and/or text color, only in a row whose key (MAWB)
 *     still matches, and only if the cell still has the "old" color. Colors are "#rrggbb";
 *     "none" resets (white background / black text). It never changes a value.
 *   - deleteRows deletes one row per call, only if its key (MAWB) and every other value sent
 *     with it still match that row. It returns the deleted row's values so it can be restored.
 *
 * One-time setup (signed in to the work account):
 *   1. script.google.com > New project. Paste this file. In Project Settings tick
 *      "Show appsscript.json" and paste sheet-api.appsscript.json. Fill in SETTINGS, Save.
 *   2. Choose `setup` in the function menu, click Run, allow the permissions.
 *   3. Deploy > New deployment > type "Web app", Execute as "Me", Who has access "Anyone",
 *      Deploy. Copy the Web app URL (it ends in /exec) into SETTINGS.webAppUrl, Save, and
 *      run `setup` again. Google only tells the script its /dev test link, which Claude
 *      cannot call, so the link has to be pasted in once.
 *   After changing the code or SETTINGS: Deploy > Manage deployments > edit > Version "New version".
 */

const SETTINGS = {
  // The deployment's Web app URL, ending in /exec (Deploy > Manage deployments).
  webAppUrl: '',
  // Spreadsheets this API may open (links or IDs). Nothing else can be read or changed.
  allowedSheets: [
    '1cCt9NgX1_6HozkJtOn9eWO9iKcWTqvvHTsZVDGfxaZU', // TLG ORD Shipment Tracker (owner yli; air@ must be an editor)
  ],
  // Default column that identifies a row (duplicate check on add, safety check on edit/delete).
  keyColumn: 'MAWB',
  // The only columns updateCells may change (header text, any tab's spelling).
  editableColumns: ['PCs', 'Total Box Qty', '实重Weight (KG)', 'Weight (KG)', 'Cargo notes', 'Location', 'MAWB',
    '计费重 chargeable weight (KG)', 'last mile 尾程运输 方式', 'PMC'],
  // Of those, columns that only take a new line (appendLine), never an overwrite.
  appendOnlyColumns: ['Cargo notes'],
  // Where `setup` saves the web app link and key (folder name in My Drive, or a folder ID).
  assetsFolder: '1niXn7QSz51h_KNWvQAAazY1KZU7kApGe', // assests_for_googlesheet_automation (owner air@)
};
const KEY_FILE = 'sheet_api_key (do not share)';

function setup() {
  const props = PropertiesService.getScriptProperties();
  if (!props.getProperty('KEY')) props.setProperty('KEY', Utilities.getUuid() + Utilities.getUuid());
  writeAsset(KEY_FILE, JSON.stringify({
    url: webAppUrl(SETTINGS.webAppUrl),
    key: props.getProperty('KEY'),
    account: Session.getActiveUser().getEmail(),
    allowedSheets: SETTINGS.allowedSheets.map(sheetId),
  }), SETTINGS.assetsFolder);
}

function doPost(e) {
  const out = obj => ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
  try {
    const req = JSON.parse(e.postData.contents);
    if (!req.key || req.key !== PropertiesService.getScriptProperties().getProperty('KEY')) {
      return out({ ok: false, error: 'Bad key.' });
    }
    const ss = openSpreadsheet(req.spreadsheet);
    if (req.action === 'listTabs') return out({ ok: true, ...listTabs(ss) });
    if (req.action === 'lookup') return out({ ok: true, ...lookup(ss, req) });
    const tab = openTab(ss, req);
    if (req.action === 'getHeaders') return out({ ok: true, ...getHeaders(tab) });
    if (req.action === 'readRows') return out({ ok: true, ...readRows(tab, req) });
    if (req.action === 'appendRows') return out({ ok: true, results: appendRows(tab, req) });
    if (req.action === 'updateCells') return out({ ok: true, results: updateCells(tab, req) });
    if (req.action === 'deleteRows') return out({ ok: true, results: deleteRows(tab, req) });
    if (req.action === 'setColors') return out({ ok: true, results: setColors(tab, req) });
    return out({ ok: false, error: 'Unknown action.' });
  } catch (err) {
    return out({ ok: false, error: err.message });
  }
}

// ---------- actions ----------

function listTabs(ss) {
  return {
    spreadsheet: { id: ss.getId(), name: ss.getName(), url: ss.getUrl() },
    tabs: ss.getSheets().map(s => ({ name: s.getName(), rows: s.getLastRow(), columns: s.getLastColumn() })),
  };
}

function getHeaders(t) {
  return { headerRow: t.headerRow, headers: t.labels.map((name, i) => ({ column: columnLetter(i + 1), name: name })) };
}

// Rows matching every field in req.match, row number req.row, or the last req.lastN filled rows (default 20).
// req.columns limits the values returned to those headers. req.colors adds each cell's colors.
function readRows(t, req) {
  const values = t.sheet.getDataRange().getDisplayValues();
  let rows = values.slice(t.headerRow).map((r, i) => ({ row: t.headerRow + 1 + i, cells: r }))
    .filter(r => r.cells.some(c => c !== ''));
  if (req.match) {
    const tests = Object.keys(req.match).map(name => [t.col(name) - 1, normalize(req.match[name])]);
    rows = rows.filter(r => tests.every(([c, v]) => normalize(r.cells[c]) === v));
  } else if (req.row) {
    rows = rows.filter(r => r.row === Number(req.row));
  } else {
    rows = rows.slice(-(req.lastN || 20));
  }
  const only = req.columns ? req.columns.map(name => t.col(name) - 1) : null;
  const colors = req.colors && rows.length ? readColors(t, rows[0].row, rows[rows.length - 1].row, only) : null;
  return {
    headers: t.labels,
    rows: rows.map(r => {
      const obj = {};
      t.labels.forEach((l, i) => {
        if (only && only.indexOf(i) < 0) return;
        if (r.cells[i] !== undefined && r.cells[i] !== '') obj[l] = r.cells[i];
      });
      const out = { row: r.row, values: obj };
      if (colors) {
        const c = {};
        t.labels.forEach((l, i) => {
          const cell = colors.get(r.row, i);
          if (cell && (cell.background !== WHITE || cell.font !== BLACK)) c[l] = cell;
        });
        out.colors = c;
      }
      return out;
    }),
  };
}

// Colors of rows first..last, for the 0-based column indexes in `only` (all columns if null).
function readColors(t, first, last, only) {
  const n = last - first + 1;
  const cols = only || t.labels.map((l, i) => i);
  const theme = t.sheet.getParent().getSpreadsheetTheme();
  const byCol = {};
  cols.forEach(i => {
    const range = t.sheet.getRange(first, i + 1, n, 1);
    const bg = range.getBackgrounds();
    const fg = range.getFontColorObjects();
    byCol[i] = bg.map((r, k) => {
      const background = hexColor(r[0]) || WHITE;
      const font = colorObjectHex(fg[k][0], theme) || BLACK;
      return { background: background, font: font, backgroundName: colorName(background), fontName: colorName(font) };
    });
  });
  return { get: (row, i) => byCol[i] ? byCol[i][row - first] : null };
}

// Set background and/or text color of single cells. Each update is checked on its own.
function setColors(t, req) {
  if (!req.updates || !req.updates.length) throw new Error('Request needs "updates".');
  const keyName = req.keyColumn || SETTINGS.keyColumn;
  const keyCol = t.col(keyName);
  const theme = t.sheet.getParent().getSpreadsheetTheme();
  return req.updates.map(u => {
    const res = { row: u.row, column: u.column };
    const skip = (why, current) => Object.assign(res, { skipped: why }, current ? { current: current } : {});
    try {
      if (!u.row || u.row <= t.headerRow) return skip('needs a row number below the header');
      if (u.row > t.sheet.getLastRow()) return skip('row ' + u.row + ' is empty');
      if (u.background === undefined && u.font === undefined) return skip('needs "background" and/or "font"');
      const rowKey = t.sheet.getRange(u.row, keyCol).getDisplayValue();
      if (!u[keyName] || normalize(rowKey) !== normalize(u[keyName])) {
        return skip(keyName + ' in row ' + u.row + ' is "' + rowKey + '", not "' + (u[keyName] || '') + '"');
      }
      const cell = t.sheet.getRange(u.row, t.col(u.column));
      const current = {
        background: hexColor(cell.getBackground()) || WHITE,
        font: colorObjectHex(cell.getFontColorObject(), theme) || BLACK,
      };
      const want = {};
      for (const part of ['background', 'font']) {
        if (u[part] === undefined) continue;
        const value = String(u[part]).trim().toLowerCase() === 'none' ? (part === 'background' ? WHITE : BLACK) : hexColor(u[part]);
        if (!value) return skip(part + ' must be "#rrggbb" or "none"', current);
        const oldKey = 'old' + part.charAt(0).toUpperCase() + part.slice(1);
        if (u[oldKey] === undefined) return skip('needs "' + oldKey + '", the color the cell has now', current);
        const old = String(u[oldKey]).trim().toLowerCase() === 'none' ? (part === 'background' ? WHITE : BLACK) : hexColor(u[oldKey]);
        if (old !== current[part]) return skip(part + ' is ' + current[part] + ', not ' + u[oldKey], current);
        want[part] = value;
      }
      if (want.background) cell.setBackground(want.background === WHITE ? null : want.background);
      if (want.font) cell.setFontColor(want.font);
      return Object.assign(res, { updated: true, old: current }, want);
    } catch (err) {
      return skip(err.message);
    }
  });
}

// Which rows of which tabs hold each key. Reads only the key column of each tab.
function lookup(ss, req) {
  if (!req.keys || !req.keys.length) throw new Error('Request needs "keys".');
  const tabs = req.tabs || (req.tab ? [req.tab] : []);
  if (!tabs.length) throw new Error('Request needs "tab" or "tabs".');
  const found = req.keys.map(() => []);
  const skippedTabs = [];
  tabs.forEach(name => {
    let t, keyCol;
    try {
      t = openTab(ss, { tab: name, headerRow: req.headerRow });
      keyCol = t.col(req.keyColumn || SETTINGS.keyColumn);
    } catch (err) {
      skippedTabs.push({ tab: name, reason: err.message });
      return;
    }
    const last = t.sheet.getLastRow();
    if (last <= t.headerRow) return;
    const cells = t.sheet.getRange(t.headerRow + 1, keyCol, last - t.headerRow, 1).getDisplayValues();
    const wanted = req.keys.map(normalize);
    cells.forEach((r, i) => {
      const v = normalize(r[0]);
      if (!v) return;
      wanted.forEach((k, j) => { if (k && v === k) found[j].push({ tab: name, row: t.headerRow + 1 + i }); });
    });
  });
  const result = { results: req.keys.map((k, j) => ({ key: k, found: found[j] })) };
  if (skippedTabs.length) result.skippedTabs = skippedTabs;
  return result;
}

function appendRows(t, req) {
  if (!req.rows || !req.rows.length) throw new Error('Request needs "rows".');
  const keyCol = t.col(req.keyColumn || SETTINGS.keyColumn);
  const keys = t.sheet.getRange(1, keyCol, Math.max(t.sheet.getLastRow(), 1), 1)
    .getDisplayValues().map(r => normalize(r[0]));
  let next = keys.length - [...keys].reverse().findIndex(v => v !== '') + 1;
  if (next > keys.length + 1 || next <= t.headerRow) next = t.headerRow + 1;

  return req.rows.map(row => {
    const cols = {};
    Object.keys(row).forEach(name => { cols[name] = t.col(name); });
    const keyName = Object.keys(row).find(name => cols[name] === keyCol);
    const key = keyName ? normalize(row[keyName]) : '';
    if (key && keys.indexOf(key) >= 0) return { key: row[keyName], skipped: 'already in the tab' };
    Object.keys(row).forEach(name => {
      if (t.sheet.getRange(next, cols[name]).getDisplayValue() !== '') {
        throw new Error('Row ' + next + ', column "' + name + '" is not empty; nothing overwritten.');
      }
    });
    Object.keys(row).forEach(name => t.sheet.getRange(next, cols[name]).setValue(row[name]));
    keys.push(key);
    return { key: keyName ? row[keyName] : null, addedRow: next++ };
  });
}

// Change single cells of existing rows. Each update is checked on its own; one that fails
// is skipped with the reason and the cell's current value, the others still run.
function updateCells(t, req) {
  if (!req.updates || !req.updates.length) throw new Error('Request needs "updates".');
  const keyName = req.keyColumn || SETTINGS.keyColumn;
  const keyCol = t.col(keyName);
  const editable = SETTINGS.editableColumns.map(headerKey);
  const appendOnly = SETTINGS.appendOnlyColumns.map(headerKey);
  return req.updates.map(u => {
    const res = { row: u.row, column: u.column };
    const skip = (why, current) => Object.assign(res, { skipped: why }, current === undefined ? {} : { current: current });
    try {
      if (!u.row || u.row <= t.headerRow) return skip('needs a row number below the header');
      if (u.row > t.sheet.getLastRow()) return skip('row ' + u.row + ' is empty');
      const base = headerKey(t.headers[t.col(u.column) - 1]);
      if (editable.indexOf(base) < 0) {
        return skip('column "' + u.column + '" may not be edited');
      }
      const rowKey = t.sheet.getRange(u.row, keyCol).getDisplayValue();
      if (!u[keyName] || normalize(rowKey) !== normalize(u[keyName])) {
        return skip(keyName + ' in row ' + u.row + ' is "' + rowKey + '", not "' + (u[keyName] || '') + '"');
      }
      const cell = t.sheet.getRange(u.row, t.col(u.column));
      const current = cell.getDisplayValue();
      const isAppendOnly = appendOnly.indexOf(base) >= 0;
      let value;
      if (u.appendLine !== undefined) {
        const line = String(u.appendLine).trim();
        if (!line) return skip('appendLine is empty');
        value = current.trim() ? current.replace(/\s+$/, '') + '\n' + line : line;
      } else {
        if (isAppendOnly) return skip('column "' + u.column + '" only takes appendLine, never an overwrite', current);
        if (u.old === undefined) return skip('needs "old", the value the cell holds now ("" if empty)', current);
        if (normalize(current) !== normalize(u.old)) return skip('cell holds "' + current + '", not "' + u.old + '"', current);
        if (u.value === undefined || u.value === null || String(u.value).trim() === '') return skip('new value is empty', current);
        value = u.value;
        if (t.col(u.column) === keyCol) {
          const keys = t.sheet.getRange(1, keyCol, t.sheet.getLastRow(), 1).getDisplayValues().map(r => normalize(r[0]));
          if (keys.indexOf(normalize(value)) >= 0) return skip(keyName + ' ' + value + ' is already in the tab', current);
        }
      }
      cell.setValue(value);
      return Object.assign(res, { updated: true, old: current, value: cell.getDisplayValue() });
    } catch (err) {
      return skip(err.message);
    }
  });
}

// Delete one row, after checking its key (MAWB) and any other values sent with it.
function deleteRows(t, req) {
  if (!req.rows || req.rows.length !== 1) throw new Error('deleteRows takes exactly one row per call.');
  const keyName = req.keyColumn || SETTINGS.keyColumn;
  const r = req.rows[0];
  if (!r.row || r.row <= t.headerRow || r.row > t.sheet.getLastRow() || !r[keyName]) {
    return [{ row: r.row, skipped: 'needs a filled row number below the header and its ' + keyName }];
  }
  for (const name of Object.keys(r).filter(name => name !== 'row')) {
    const actual = t.sheet.getRange(r.row, t.col(name)).getDisplayValue();
    if (normalize(actual) !== normalize(r[name])) {
      return [{ row: r.row, skipped: name + ' in that row is "' + actual + '", not "' + r[name] + '"' }];
    }
  }
  const cells = t.sheet.getRange(r.row, 1, 1, t.labels.length).getDisplayValues()[0];
  const values = {};
  t.labels.forEach((l, i) => { if (cells[i] !== '') values[l] = cells[i]; });
  t.sheet.deleteRow(r.row);
  return [{ row: r.row, deleted: true, values: values }];
}

// ---------- helpers ----------

function openSpreadsheet(ref) {
  const allowed = SETTINGS.allowedSheets.map(sheetId);
  if (!allowed.length) throw new Error('No spreadsheets are allowed yet; add one to SETTINGS.allowedSheets.');
  const id = ref ? sheetId(ref) : allowed.length === 1 ? allowed[0] : '';
  if (!id) throw new Error('Request needs "spreadsheet" (link or ID).');
  if (allowed.indexOf(id) < 0) throw new Error('Spreadsheet ' + id + ' is not in the allowed list.');
  return SpreadsheetApp.openById(id);
}

// ".../spreadsheets/d/<ID>/edit#gid=0" or a bare ID -> "<ID>".
function sheetId(ref) {
  const m = String(ref).match(/\/d\/([-\w]{25,})/);
  return (m ? m[1] : String(ref)).trim();
}

function openTab(ss, req) {
  if (!req.tab) throw new Error('Request needs "tab".');
  const sheet = ss.getSheetByName(req.tab);
  if (!sheet) throw new Error('Tab not found: ' + req.tab);
  const headerRow = req.headerRow || 1;
  const headers = sheet.getRange(headerRow, 1, 1, Math.max(sheet.getLastColumn(), 1)).getDisplayValues()[0];
  // Blank headers become their column letter; repeated headers get the letter added.
  const clean = headers.map(h => String(h).replace(/\s+/g, ' ').trim());
  const labels = clean.map((h, i) => !h ? columnLetter(i + 1)
    : clean.filter(x => headerKey(x) === headerKey(h)).length > 1 ? h + ' (' + columnLetter(i + 1) + ')' : h);
  return { sheet: sheet, headerRow: headerRow, headers: clean, labels: labels, col: name => resolveColumn(headers, name) };
}

// A header name, or a column letter: "C", or a label like "Note (AA)" from readRows.
function resolveColumn(headers, name) {
  const wanted = headerKey(name);
  const hits = [];
  headers.forEach((h, i) => { if (headerKey(h) === wanted) hits.push(i + 1); });
  if (hits.length === 1) return hits[0];
  if (hits.length > 1) throw new Error('Header "' + name + '" appears ' + hits.length + ' times; use the column letter.');
  const letter = String(name).match(/^([A-Z]{1,2})$|\(([A-Z]{1,2})\)$/);
  if (letter) return columnIndex(letter[1] || letter[2]);
  throw new Error('No header "' + name + '" in this tab.');
}

function headerKey(h) {
  return String(h || '').replace(/\s+/g, ' ').trim().toLowerCase();
}

function columnIndex(letters) {
  return letters.split('').reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);
}

function columnLetter(n) {
  let s = '';
  for (; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + (n - 1) % 26) + s;
  return s;
}

const WHITE = '#ffffff';
const BLACK = '#000000';

// "#RGB", "#RRGGBB" or "#AARRGGBB" -> "#rrggbb"; anything else -> "".
function hexColor(v) {
  const s = String(v || '').trim().toLowerCase();
  let m = s.match(/^#([0-9a-f]{6})$/) || s.match(/^#[0-9a-f]{2}([0-9a-f]{6})$/);
  if (m) return '#' + m[1];
  m = s.match(/^#([0-9a-f])([0-9a-f])([0-9a-f])$/);
  return m ? '#' + m[1] + m[1] + m[2] + m[2] + m[3] + m[3] : '';
}

// A Color object (RGB or theme color) -> "#rrggbb".
function colorObjectHex(c, theme) {
  if (!c) return '';
  try {
    const type = c.getColorType();
    if (type === SpreadsheetApp.ColorType.RGB) return hexColor(c.asRgbColor().asHexString());
    if (type === SpreadsheetApp.ColorType.THEME) {
      return hexColor(theme.getConcreteColor(c.asThemeColor().getThemeColorType()).asRgbColor().asHexString());
    }
  } catch (e) { /* unsupported color type */ }
  return '';
}

// Rough color name, so "green text" can be found without comparing exact shades.
function colorName(hex) {
  const m = hexColor(hex).match(/^#(..)(..)(..)$/);
  if (!m) return '';
  const [r, g, b] = [m[1], m[2], m[3]].map(x => parseInt(x, 16) / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  if (max < 0.2) return 'black';
  if (d < 0.12) return max > 0.9 ? 'white' : 'gray';
  let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h = (h * 60 + 360) % 360;
  if (h < 15 || h >= 340) return 'red';
  if (h < 40) return 'orange';
  if (h < 70) return 'yellow';
  if (h < 165) return 'green';
  if (h < 200) return 'cyan';
  if (h < 260) return 'blue';
  if (h < 300) return 'purple';
  return 'pink';
}

function normalize(v) {
  return String(v == null ? '' : v).replace(/[\s-]/g, '');
}

function webAppUrl(pasted) {
  const url = String(pasted || '').trim();
  if (!url) return '(paste the Web app URL ending in /exec into the script, then run setup again)';
  if (!/\/exec$/.test(url)) {
    throw new Error('Paste the Web app URL ending in /exec (Deploy > Manage deployments) into SETTINGS.webAppUrl, then run setup again.');
  }
  return url;
}

function writeAsset(name, text, folderSpec) {
  const folder = openFolder(folderSpec || SETTINGS.assetsFolder);
  const files = folder.getFilesByName(name);
  if (!files.hasNext()) return folder.createFile(name, text, MimeType.PLAIN_TEXT);
  const file = files.next();
  if (file.getMimeType() === MimeType.GOOGLE_DOCS) DocumentApp.openById(file.getId()).getBody().setText(text);
  else file.setContent(text);
}

// A folder ID, or a folder name in My Drive (created if missing).
function openFolder(spec) {
  if (/^[-\w]{25,}$/.test(spec)) {
    try { return DriveApp.getFolderById(spec); } catch (e) { /* a long folder name, not an ID */ }
  }
  const it = DriveApp.getRootFolder().getFoldersByName(spec);
  return it.hasNext() ? it.next() : DriveApp.getRootFolder().createFolder(spec);
}
