const CHINESE_TEXT = /[\u3400-\u9fff]/u;
const ROW_KEY_HEADERS = /^(json[-_]?key|key|键|标识|序号)$/i;

function cell(value) {
  if (value === null || value === undefined) return "";
  return typeof value === "object" ? JSON.stringify(value) : String(value).trim();
}

function normalizeHeaderRow(row = []) {
  const normalized = row.map((value) => cell(value).toLowerCase().replace(/\s+/g, ""));
  while (normalized.at(-1) === "") normalized.pop();
  return normalized;
}

function findSharedHeaderRows(sourceRows, peerRows) {
  const sourceEnd = Math.min(sourceRows.length, 20);
  const peerEnd = Math.min(peerRows.length, 20);
  for (let sourceIndex = 0; sourceIndex < sourceEnd; sourceIndex += 1) {
    const headers = normalizeHeaderRow(sourceRows[sourceIndex]);
    const populated = headers.filter(Boolean).length;
    if (populated < 2) continue;
    for (let peerIndex = 0; peerIndex < peerEnd; peerIndex += 1) {
      if (JSON.stringify(headers) === JSON.stringify(normalizeHeaderRow(peerRows[peerIndex]))) {
        return { sourceIndex, peerIndex, headers: sourceRows[sourceIndex] ?? [] };
      }
    }
  }
  return null;
}

function buildAlignedRows(sourceRows, peerRows, headerInfo) {
  const sourceBody = sourceRows.slice(headerInfo.sourceIndex + 1);
  const peerBody = peerRows.slice(headerInfo.peerIndex + 1);
  const keyIndex = headerInfo.headers.findIndex((header) => ROW_KEY_HEADERS.test(cell(header)));
  if (keyIndex < 0) {
    return sourceBody.map((source, index) => ({ source, peer: peerBody[index] ?? [], offset: index }));
  }
  const peerByKey = new Map();
  let duplicatePeerKey = false;
  peerBody.forEach((row, index) => {
    const key = cell(row[keyIndex]);
    if (!key) return;
    if (peerByKey.has(key)) duplicatePeerKey = true;
    peerByKey.set(key, { row, index });
  });
  const sourceKeys = sourceBody.map((row) => cell(row[keyIndex])).filter(Boolean);
  const hasUniqueSourceKeys = new Set(sourceKeys).size === sourceKeys.length;
  if (duplicatePeerKey || !hasUniqueSourceKeys || peerByKey.size === 0) {
    return sourceBody.map((source, index) => ({ source, peer: peerBody[index] ?? [], offset: index }));
  }
  return sourceBody.map((source, index) => {
    const key = cell(source[keyIndex]);
    const match = key ? peerByKey.get(key) : null;
    return { source, peer: match?.row ?? peerBody[index] ?? [], offset: index };
  });
}

function inferTranslatedColumns(headers, alignedRows) {
  return headers.flatMap((header, index) => {
    if (!cell(header)) return [];
    let comparable = 0;
    let changed = 0;
    for (const { source, peer } of alignedRows) {
      const sourceValue = cell(source[index]);
      const peerValue = cell(peer[index]);
      if (!CHINESE_TEXT.test(sourceValue) || !peerValue) continue;
      comparable += 1;
      if (sourceValue !== peerValue) changed += 1;
    }
    if (changed === 0 || changed / comparable < 0.5) return [];
    return [{ index, header: cell(header), comparableCount: comparable, changedCount: changed }];
  });
}

/**
 * Plan additions for documents that keep one language in each worksheet.
 * A matching peer language sheet supplies evidence for which source columns
 * contain user-facing copy; unchanged metadata columns stay out of the plan.
 */
export function planLanguageSheetAddition({
  sheets,
  rowsBySheetId,
  languageTag,
  getLanguageTag,
  isSourceLanguageTag,
}) {
  const taggedSheets = sheets.map((sheet) => ({
    sheet,
    tag: getLanguageTag(sheet.title)?.toLowerCase(),
  }));
  const sourceSheets = taggedSheets.filter(({ tag }) => tag && isSourceLanguageTag(tag));
  if (sourceSheets.length !== 1) return null;
  const sourceSheet = sourceSheets[0].sheet;
  const sourceRows = rowsBySheetId.get(sourceSheet.sheet_id);
  if (!sourceRows?.length) return null;

  const candidatePlans = taggedSheets
    .filter(({ tag }) => tag && !isSourceLanguageTag(tag))
    .flatMap(({ sheet, tag }) => {
      const peerRows = rowsBySheetId.get(sheet.sheet_id);
      if (!peerRows?.length) return [];
      const headerInfo = findSharedHeaderRows(sourceRows, peerRows);
      if (!headerInfo) return [];
      const alignedRows = buildAlignedRows(sourceRows, peerRows, headerInfo);
      const translatedColumns = inferTranslatedColumns(headerInfo.headers, alignedRows);
      const score = translatedColumns.reduce((sum, column) => sum + column.changedCount, 0);
      return score > 0 ? [{ sheet, tag, headerInfo, alignedRows, translatedColumns, score }] : [];
    })
    .sort((left, right) => right.score - left.score);

  const reference = candidatePlans[0];
  if (!reference) return null;
  const targetSheetTitle = String(languageTag ?? "").trim();
  const targetTag = targetSheetTitle.toLowerCase();
  const targetSheet = taggedSheets.find(({ tag }) => tag === targetTag)?.sheet ?? null;
  const jobs = [];
  for (const { source, offset } of reference.alignedRows) {
    const rowNumber = reference.headerInfo.sourceIndex + offset + 2;
    for (const column of reference.translatedColumns) {
      const sourceText = cell(source[column.index]);
      if (!CHINESE_TEXT.test(sourceText)) continue;
      jobs.push({ rowNumber, columnIndex: column.index, columnHeader: column.header, sourceText });
    }
  }
  if (jobs.length === 0) return null;
  return {
    sourceSheet,
    referenceSheet: reference.sheet,
    targetSheet,
    targetSheetTitle,
    headerRowNumber: reference.headerInfo.sourceIndex + 1,
    headers: reference.headerInfo.headers,
    translatedColumns: reference.translatedColumns,
    jobs,
    score: reference.score,
  };
}

export function buildInsertColumnRequest(sheetId, atIndex, inheritStyle = "BEFORE") {
  if (!sheetId || !Number.isInteger(atIndex) || atIndex < 0) {
    throw new Error("A sheet ID and non-negative column index are required.");
  }
  if (!["BEFORE", "AFTER"].includes(inheritStyle)) {
    throw new Error("inheritStyle must be BEFORE or AFTER.");
  }
  return {
    dimension: {
      sheetId,
      majorDimension: "COLUMNS",
      startIndex: atIndex,
      endIndex: atIndex + 1,
    },
    inheritStyle,
  };
}

export function buildStyledAppendPlan(currentColumnCount, atIndex) {
  if (!Number.isInteger(currentColumnCount) || currentColumnCount < 0) {
    throw new Error("Current column count must be a non-negative integer.");
  }
  if (!Number.isInteger(atIndex) || atIndex < currentColumnCount) {
    throw new Error("The styled append plan is only for columns at the sheet edge.");
  }
  return {
    appendCount: atIndex - currentColumnCount + 2,
    insertAt: atIndex,
    removeStartIndex: atIndex + 1,
    removeEndIndex: atIndex + 3,
  };
}

export function groupTranslationJobs(jobs) {
  const groups = new Map();
  for (const job of jobs) {
    const key = JSON.stringify([
      job.columnIndex,
      job.sourceText,
      job.englishSource,
      job.deterministicValue ?? "",
    ]);
    const group = groups.get(key);
    if (group) group.jobs.push(job);
    else groups.set(key, { key, representative: job, jobs: [job] });
  }
  return [...groups.values()];
}
