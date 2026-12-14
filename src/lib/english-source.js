import { isSourceLanguageTag } from "./language-metadata.js";

export const isEnglish = tag => /^en(?:-|$)/i.test(tag);
const text = value => String(value ?? "").trim();

export function englishColumn(columns, row = []) {
  const candidates = columns.filter(c => isEnglish(c.tag));
  return candidates.find(c => c.tag.toLowerCase() === "en" && text(row[c.index]))
    ?? candidates.find(c => text(row[c.index]))
    ?? candidates.find(c => c.tag.toLowerCase() === "en")
    ?? candidates[0];
}

export function planRows(groups, rows, startRow, update) {
  return rows.flatMap((row, offset) => groups.flatMap(group => {
    const sourceText = text(row[group.sourceColumn]);
    const english = englishColumn(group.columns, row);
    const englishSource = english ? text(row[english.index]) : "";
    if (!sourceText && !englishSource) return [];
    const targets = group.columns.filter(c =>
      c.tag && !isSourceLanguageTag(c.tag) &&
      (isEnglish(c.tag) ? !englishSource && c === english : update || !text(row[c.index]))
    );
    return targets.length ? [{
      rowNumber: startRow + offset, row, group, sourceText, englishSource, targets,
    }] : [];
  }));
}

// Share one English result per field, even when locale requests run concurrently.
export async function translateJobs(jobs, translate, concurrency = 4) {
  const cells = jobs.flatMap(job => {
    let english;
    const getEnglish = () => english ??= Promise.resolve().then(async () => {
      const value = job.englishSource || await translate(job, "en", job.sourceText);
      if (!text(value)) throw new Error("没有可用英文");
      return value;
    });
    return job.targets.map(target => async () => {
      const result = { rowNumber: job.rowNumber, index: target.index, tag: target.tag };
      try {
        const fixed = job.fixedValue?.(target.tag);
        if (fixed) return { ...result, translation: fixed };
        const source = await getEnglish();
        const translation = isEnglish(target.tag) ? source : await translate(job, target.tag, source);
        return { ...result, translation };
      } catch (error) {
        return { ...result, error: error.message || String(error) };
      }
    });
  });
  let cursor = 0;
  const results = [];
  await Promise.all(Array.from({ length: Math.min(concurrency, cells.length) }, async () => {
    while (cursor < cells.length) {
      const i = cursor++;
      results[i] = await cells[i]();
    }
  }));
  return results;
}

export function checkRows(headers, rows, latestHeaders, latestRows, startRow) {
  if (JSON.stringify(headers) !== JSON.stringify(latestHeaders)) {
    throw new Error("表头发生变化，请重新提交。");
  }
  for (let i = 0; i < rows.length; i++) {
    if (JSON.stringify(rows[i]) !== JSON.stringify(latestRows[i])) {
      throw new Error(`第${startRow + i}行已修改，已停止回填，请重新提交。`);
    }
  }
}
