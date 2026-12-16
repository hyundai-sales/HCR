const PDFJS_VERSION = "6.5.438";
const PDFJS_BASE = `https://cdn.jsdelivr.net/npm/pdfjs-dist@${PDFJS_VERSION}/build/`;
const PDFJS_CMAPS = `https://cdn.jsdelivr.net/npm/pdfjs-dist@${PDFJS_VERSION}/cmaps/`;
const PDFJS_FONTS = `https://cdn.jsdelivr.net/npm/pdfjs-dist@${PDFJS_VERSION}/standard_fonts/`;
const PDFJS_WASM = `https://cdn.jsdelivr.net/npm/pdfjs-dist@${PDFJS_VERSION}/wasm/`;
export const HMP_PDF_MAX_BYTES = 220 * 1024 * 1024;
export const HMP_PDF_HASH_CHUNK_SIZE = 16 * 1024 * 1024;
const PDFJS_RANGE_CHUNK_SIZE = 2 * 1024 * 1024;
let pdfjsPromise;

export const HMP_PDFJS_MODELS = Object.freeze({
  IONIQ5N: { slug: "ioniq5N", variants: ["EV AWD"] },
  IONIQ9: { slug: "ioniq9", variants: ["EV Calligraphy AWD Long Range"] },
  KONA: { slug: "all-new-kona", variants: null },
  CRETA: { slug: "new-creta", variants: ["1.5T N Line 7DCT", "1.5 Premium IVT", "1.5 GLS IVT", "1.5 GL IVT"] },
  TUCSON: { slug: "tucson", variants: ["1.6T HEV GLS 6AT", "2.0 Diesel GLS+ 8AT", "2.0 Gas GLS 6AT"] },
  VENUE: { slug: "venue", variants: ["1.6 GLS 6AT", "1.6 GL 6AT", "1.6 GL 6MT"] }
});

export function normalizePdfText(value) {
  return String(value || "")
    .normalize("NFKC")
    .toUpperCase()
    .replace(/[‐‑‒–—]/g, "-")
    .replace(/[^A-Z0-9]+/g, "");
}

function cleanText(value) {
  return String(value || "").replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
}

async function loadPdfJs() {
  if (!pdfjsPromise) {
    pdfjsPromise = import(`${PDFJS_BASE}pdf.mjs`).then(pdfjs => {
      pdfjs.GlobalWorkerOptions.workerSrc = `${PDFJS_BASE}pdf.worker.mjs`;
      return pdfjs;
    }).catch(error => {
      pdfjsPromise = null;
      throw new Error("Mozilla PDF.js could not be loaded from jsDelivr. Check your internet connection and try again. " + (error?.message || ""));
    });
  }
  return pdfjsPromise;
}

function makePageLines(items, pageNumber) {
  const normalized = (items || []).filter(item => typeof item.str === "string" && item.str.trim()).map(item => {
    const transform = item.transform && typeof item.transform.length === "number" && item.transform.length >= 6
      ? item.transform
      : [];
    const x = Number(transform[4]) || 0;
    const y = Number(transform[5]) || 0;
    const height = Math.max(4, Math.hypot(Number(transform[2]) || 0, Number(transform[3]) || 0));
    const width = Math.max(0, Number(item.width) || cleanText(item.str).length * height * 0.42);
    return { str: cleanText(item.str), x, y, right: x + width, center: x + width / 2, width, height, pageNumber };
  }).sort((a, b) => b.y - a.y || a.x - b.x);

  const rawLines = [];
  normalized.forEach(item => {
    let line = rawLines.length ? rawLines[rawLines.length - 1] : null;
    const tolerance = line ? Math.max(2.1, Math.min(4.2, Math.max(line.height, item.height) * 0.34)) : 2.7;
    if (!line || Math.abs(line.y - item.y) > tolerance) {
      line = { pageNumber, y: item.y, height: item.height, items: [] };
      rawLines.push(line);
    }
    line.items.push(item);
    line.y = line.items.reduce((sum, entry) => sum + entry.y, 0) / line.items.length;
    line.height = Math.max(line.height, item.height);
  });

  return rawLines.map(line => {
    line.items.sort((a, b) => a.x - b.x);
    const fragments = [];
    line.items.forEach(item => {
      const prior = fragments.length ? fragments[fragments.length - 1] : null;
      const gap = prior ? item.x - prior.right : Infinity;
      const maxWordGap = Math.max(2.3, Math.min(5.5, line.height * 0.30));
      if (prior && gap <= maxWordGap) {
        prior.text = cleanText(prior.text + " " + item.str);
        prior.right = Math.max(prior.right, item.right);
        prior.width = prior.right - prior.x;
        prior.center = (prior.x + prior.right) / 2;
      } else {
        fragments.push({ text: item.str, x: item.x, right: item.right, center: item.center, width: item.width, height: item.height });
      }
    });
    return { pageNumber, y: line.y, height: line.height, fragments, text: cleanText(fragments.map(item => item.text).join(" ")) };
  });
}

function phraseOccurrence(line, phrase) {
  const target = normalizePdfText(phrase);
  const fragments = line.fragments || [];
  for (let start = 0; start < fragments.length; start++) {
    let joined = "";
    for (let end = start; end < Math.min(fragments.length, start + 12); end++) {
      joined = cleanText(joined + " " + fragments[end].text);
      const current = normalizePdfText(joined);
      if (current === target) {
        const first = fragments[start];
        const last = fragments[end];
        return { phrase, start, end, x: first.x, right: last.right, center: (first.x + last.right) / 2, width: last.right - first.x };
      }
      if (current.length > target.length + 10) break;
    }
  }
  return null;
}

function isVariantCandidate(value) {
  const text = cleanText(value);
  if (!text || text.length > 86) return false;
  const modelLevel = /\b(?:GL|GLS|PREMIUM|N\s*LINE|CALLIGRAPHY|X|EV)\b/i.test(text);
  const powertrain = /\b(?:IVT|\d\s*(?:AT|MT|DCT)|HEV|CRDI|AWD|2WD|FWD|LONG\s+RANGE)\b/i.test(text);
  return modelLevel && powertrain;
}

function findHeaderOnPage(lines, modelKey) {
  const config = HMP_PDFJS_MODELS[modelKey];
  const candidates = [];
  lines.forEach((line, lineIndex) => {
    const occurrences = [];
    if (config.variants) {
      config.variants.forEach(variant => {
        const occurrence = phraseOccurrence(line, variant);
        if (occurrence) occurrences.push(occurrence);
      });
    } else {
      for (let start = 0; start < line.fragments.length; start++) {
        if (/^(?:VARIANT|TRIM)$/i.test(cleanText(line.fragments[start].text))) continue;
        let text = "";
        for (let end = start; end < Math.min(line.fragments.length, start + 9); end++) {
          text = cleanText(text + " " + line.fragments[end].text);
          if (isVariantCandidate(text)) {
            const first = line.fragments[start];
            const last = line.fragments[end];
            occurrences.push({ phrase: text, start, end, x: first.x, right: last.right, center: (first.x + last.right) / 2, width: last.right - first.x });
            start = end;
            break;
          }
          if (normalizePdfText(text).length > 92) break;
        }
      }
    }
    if (!occurrences.length) return;

    const nearby = lines.filter(other => Math.abs(other.y - line.y) <= 22);
    const hasVariantMarker = nearby.some(other => /\b(?:VARIANT|TRIM)\b/i.test(other.text));
    const hasModelMarker = nearby.some(other => {
      const text = normalizePdfText(other.text);
      return text.includes(normalizePdfText(modelKey)) || /SPECIFICATION|TECHNICALDATA|VEHICLESPECIFICATION/i.test(text);
    });
    const unique = [];
    occurrences.sort((a, b) => a.center - b.center).forEach(item => {
      if (!unique.some(existing => normalizePdfText(existing.phrase) === normalizePdfText(item.phrase))) unique.push(item);
    });
    const isSingleConfiguredTrim = Array.isArray(config.variants) &&
      config.variants.length === 1 && unique.length === 1 &&
      normalizePdfText(unique[0].phrase) === normalizePdfText(config.variants[0]);
    // Single-trim flyers often print the exact powertrain/trim without a
    // "Variant" column marker or a nearby "Specifications" heading. Permit
    // that exact configured label as the anchor; strict row/category checks
    // still decide whether the page is importable.
    if (!hasVariantMarker && !hasModelMarker && unique.length < 2 && !isSingleConfiguredTrim) return;
    if (config.variants && unique.length !== config.variants.length) return;
    if (!config.variants && !hasVariantMarker && unique.length < 2) return;

    candidates.push({ lineIndex, line, occurrences: unique, confidence: unique.length * 10 + (hasVariantMarker ? 5 : 0) + (hasModelMarker ? 2 : 0) });
  });
  // OCR can split a short single-trim header (for example "EV AWD") into
  // adjacent reconstructed lines because individual word boxes have slightly
  // different baselines. Reassemble only nearby words and require the exact
  // configured trim plus the model name before accepting this fallback.
  if (!candidates.length && Array.isArray(config.variants) && config.variants.length === 1) {
    for (let anchorIndex = 0; anchorIndex < lines.length; anchorIndex++) {
      const anchorLine = lines[anchorIndex];
      const nearbyIndexes = [];
      lines.forEach((line, index) => {
        if (Math.abs(line.y - anchorLine.y) <= 12) nearbyIndexes.push(index);
      });
      if (nearbyIndexes.length < 2) continue;
      const fragments = nearbyIndexes
        .flatMap(index => lines[index].fragments)
        .sort((a, b) => a.x - b.x);
      const synthetic = {
        pageNumber: anchorLine.pageNumber,
        y: anchorLine.y,
        fragments,
        text: cleanText(fragments.map(item => item.text).join(" "))
      };
      const occurrence = phraseOccurrence(synthetic, config.variants[0]);
      const hasModelMarker = normalizePdfText(synthetic.text).includes(normalizePdfText(modelKey)) ||
        normalizePdfText(synthetic.text).includes("HYUNDAI" + normalizePdfText(modelKey));
      if (!occurrence || !hasModelMarker) continue;
      const headerLineIndex = Math.min(...nearbyIndexes);
      candidates.push({
        lineIndex: headerLineIndex,
        line: synthetic,
        occurrences: [occurrence],
        confidence: 12
      });
      break;
    }
  }

  candidates.sort((a, b) => b.confidence - a.confidence || b.line.y - a.line.y);
  return candidates[0] || null;
}

function mapCategory(text) {
  const value = normalizePdfText(text);
  // Match category-band headings only; specification labels are mapped separately.
  if (/^(?:DIMENSION|DIMENSIONS|DIMENSIONWEIGHT|DIMENSIONSWEIGHT|DIMENSIONANDWEIGHT|DIMENSIONSANDWEIGHT)$/.test(value)) return "Dimensions";
  if (/^(?:ENGINE|ENGINETRANSMISSION|MOTORTRANSMISSION|MOTORENGINE|MOTORENGINETRANSMISSION|POWERTRAIN|POWERTRAINTRANSMISSION|ELECTRICMOTOR|TRANSMISSION)$/.test(value)) return "Engine";
  if (/^STEERING$/.test(value)) return "Steering";
  if (/^CHASSIS$/.test(value)) return "Chassis";
  if (/^HYUNDAISMARTSENSE$/.test(value)) return "Hyundai SmartSense";
  if (/^EXTERIOR$/.test(value)) return "Exterior";
  if (/^(?:INTERIOR|INTERIORCONVENIENCE|CONVENIENCE)$/.test(value)) return "Interior & Convenience";
  if (/^(?:SAFETYSECURITY|SAFETYANDSECURITY)$/.test(value)) return "Safety & Security";
  return "";
}

export function detectOcrCategoryHeadingForTest(text) {
  const normalized = normalizePdfText(text).replace(/[01]/g, char => char === "0" ? "O" : "I");
  // Avoid treating ordinary specification labels as section bands.
  if (/OVERALL|WHEELBASE|GROUNDCLEARANCE|MAXIMUM|DISPLACEMENT|OUTPUT|TORQUE|SUSPENSION|BRAKES|WHEELS|TIRES|DRIVETRAIN|BATTERYCAPACITY|STEERINGTYPE/.test(normalized)) return "";
  if (/^DIMENSIONS?(?:WEIGHT|ANDWEIGHT)?$/.test(normalized) ||
      /^DIMENSIONS?/.test(normalized) && normalized.length <= 24) return "Dimensions";
  if (/^(?:ENGINE|MOTOR|POWERTRAIN)/.test(normalized) ||
      /^(?:ENGINE|MOTOR|POWERTRAIN)(?:TRANSMISSION)?$/.test(normalized)) return "Engine";
  if (/^STEERING$/.test(normalized)) return "Steering";
  if (/^CHASSIS$/.test(normalized)) return "Chassis";
  return "";
}

function isUnit(text) {
  // Only physical units belong in the unit column. Front/Rear, Material,
  // Driver and Passenger are HMP subcategory labels and must remain in specs.
  return /^(?:MM|CM|M|CC|PS(?:\s*\/\s*RPM)?|NM(?:\s*\/\s*RPM)?|KG(?:-M)?|L|KW|KWH|V|KM|RPM|UNIT)$/i.test(cleanText(text));
}

function inferCategory(label, currentCategory) {
  const heading = mapCategory(label);
  if (heading) return { category: heading, isHeading: true };
  const value = normalizePdfText(label);
  if (/OVERALL|WHEELBASE|GROUND CLEARANCE|LENGTH|WIDTH|HEIGHT/.test(value)) return { category: "Dimensions", isHeading: false };
  if (/DISPLACEMENT|MAXIMUMOUTPUT|MAXIMUMPOWER|MAXIMUMTORQUE|ENGINETYPE|MOTORTYPE|TRANSMISSION|BATTERYCAPACITY|DRIVETRAIN/.test(value)) return { category: "Engine", isHeading: false };
  if (/STEERING/.test(value)) return { category: "Steering", isHeading: false };
  if (/SUSPENSION|BRAKES|WHEELS|TIRES/.test(value)) return { category: "Chassis", isHeading: false };
  return { category: currentCategory || "General", isHeading: false };
}

function median(values) {
  const sorted = values.filter(value => Number.isFinite(value)).sort((a, b) => a - b);
  if (!sorted.length) return 1;
  return sorted[Math.floor(sorted.length / 2)];
}

function assignValueSpans(fragments, columns) {
  if (!fragments.length) return [];
  if (columns.length === 1) return fragments.map(() => [0]);

  const centers = columns.map(item => item.center);
  const typicalGap = median(centers.slice(1).map((center, index) => center - centers[index]));
  if (fragments.length === 1) {
    const fragment = fragments[0];
    const allColumnsCenter = centers.reduce((sum, center) => sum + center, 0) / centers.length;
    const isWideSharedCell = Math.abs(fragment.center - allColumnsCenter) <= typicalGap * 0.14 &&
      fragment.width >= typicalGap * 0.62;
    if (isWideSharedCell) return [columns.map((_, index) => index)];

    const candidates = [];
    for (let start = 0; start < centers.length; start++) {
      for (let end = start; end < centers.length; end++) {
        const expected = centers.slice(start, end + 1).reduce((sum, center) => sum + center, 0) / (end - start + 1);
        const error = Math.abs(fragment.center - expected);
        if (error <= typicalGap * 0.18) candidates.push({ start, end, error });
      }
    }
    candidates.sort((a, b) => a.error - b.error || (b.end - b.start) - (a.end - a.start));
    const best = candidates[0];
    const competing = candidates[1];
    if (!best) throw new Error("A single value could not be aligned to a trim column.");
    // If a central trim center is also the midpoint of a merged span, text
    // coordinates alone cannot tell which cells the PDF merged. Reject instead
    // of assigning a common value to one trim or copying a trim-specific value.
    if (competing && competing.error - best.error <= typicalGap * 0.035 &&
        (competing.start !== best.start || competing.end !== best.end)) {
      throw new Error("A single value has multiple plausible trim-column spans. Its merged-cell boundary cannot be verified from PDF text positions.");
    }
    return [Array.from({ length: best.end - best.start + 1 }, (_, offset) => best.start + offset)];
  }
  const candidateSets = fragments.map(fragment => {
    const options = [];
    for (let start = 0; start < centers.length; start++) {
      for (let end = start; end < centers.length; end++) {
        const expected = (centers[start] + centers[end]) / 2;
        const error = Math.abs(fragment.center - expected);
        if (error <= typicalGap * 0.34) {
          options.push({ start, end, error, score: error / Math.max(1, typicalGap) });
        }
      }
    }
    return options.sort((a, b) => a.score - b.score);
  });
  if (candidateSets.some(options => !options.length)) {
    throw new Error("A specification value could not be aligned to a variant column. Review the brochure table before importing.");
  }

  let best = null;
  let second = Infinity;
  const walk = (index, nextColumn, score, picked) => {
    if (index === fragments.length) {
      const total = score + Math.max(0, columns.length - nextColumn) * 0.025;
      if (!best || total < best.score) {
        if (best) second = Math.min(second, best.score);
        best = { score: total, spans: picked.slice() };
      } else second = Math.min(second, total);
      return;
    }
    candidateSets[index].forEach(candidate => {
      if (candidate.start < nextColumn) return;
      picked.push(candidate);
      walk(index + 1, candidate.end + 1, score + candidate.score + (candidate.start - nextColumn) * 0.025, picked);
      picked.pop();
    });
  };
  walk(0, 0, 0, []);
  if (!best || second - best.score < 0.035) {
    throw new Error("The brochure contains an ambiguous merged-cell assignment. No rows from this PDF can be imported safely.");
  }
  return best.spans.map(span => Array.from({ length: span.end - span.start + 1 }, (_, offset) => span.start + offset));
}

function parsePageTable(lines, header) {
  const columns = header.occurrences.map(item => ({ variant: item.phrase, center: item.center, x: item.x }));
  const gaps = columns.slice(1).map((item, index) => item.center - columns[index].center);
  const typicalGap = median(gaps);
  const marker = header.line.fragments.find(item => /^(?:VARIANT|TRIM)$/i.test(cleanText(item.text)));
  const firstValueBoundary = Number.isFinite(header.valueBoundary)
    ? header.valueBoundary
    : columns.length > 1
      ? columns[0].center - typicalGap * 0.46
      : marker
        ? marker.right + (columns[0].center - marker.right) * 0.84
        : columns[0].center * 0.84;
  const rowsByVariant = Object.fromEntries(columns.map(column => [column.variant, new Map()]));
  let currentCategory = "General";
  let currentSpecGroup = "";
  let parsedRows = 0;
  let unresolvedRows = 0;

  for (let index = header.lineIndex + 1; index < lines.length; index++) {
    const line = lines[index];
    if (line.y >= header.line.y - 2) continue;
    const text = cleanText(line.text);
    if (!text) continue;
    if (/^(?:HYUNDAI|www\.hyundai\.com|PHOTOS? MAY VARY|MANUFACTURER RESERVES|DEALER STAMP)/i.test(text)) break;

    const left = line.fragments.filter(item => item.center < firstValueBoundary);
    const right = line.fragments.filter(item => item.center >= firstValueBoundary);
    const unitFragments = left.filter(item => isUnit(item.text));
    const labelFragments = left.filter(item => !isUnit(item.text));
    let label = cleanText(labelFragments.map(item => item.text).join(" "));
    if (!label) continue;

    // HMP brochures use merged parent labels such as "Seats" with child rows
    // "Material", "Driver", "Passenger" and "Rear". Preserve those children
    // as distinct specifications instead of dropping them as unit tokens.
    const groupedChild = label.match(/^(.+?)\s+(Material|Front(?:\s*\/\s*Rear)?|Rear|Driver|Passenger|3rd\s+Row)$/i);
    const isGroupedChild = /^(?:Material|Front(?:\s*\/\s*Rear)?|Rear|Driver|Passenger|3rd\s+Row)$/i.test(label);
    if (groupedChild) currentSpecGroup = cleanText(groupedChild[1]);
    else if (isGroupedChild && currentSpecGroup) label = currentSpecGroup + " " + label;
    else currentSpecGroup = "";

    const categoryResult = inferCategory(label, currentCategory);
    if (categoryResult.isHeading && !right.length) {
      currentCategory = categoryResult.category;
      currentSpecGroup = "";
      continue;
    }
    const category = categoryResult.category;
    if (!right.length || /^(?:VARIANT|TRIM|SPECIFICATION|UNIT|CATEGORY|MODEL)$/i.test(label)) continue;
    if (/^(?:PHOTOS? MAY VARY|MANUFACTURER RESERVES|COPYRIGHT|HYUNDAI MOTOR PHILIPPINES)$/i.test(label)) continue;

    const valueSpans = assignValueSpans(right, columns);
    const unit = unitFragments.map(item => item.text).join(" ") || (category === "Dimensions" ? "mm" : "");
    const specification = label
      .replace(/\s*\(([^)]*)\)\s*/g, (match, detail) => isUnit(detail) ? " " : " " + detail + " ")
      .replace(/\s+/g, " ")
      .trim();
    if (!specification) continue;

    right.forEach((fragment, valueIndex) => {
      const value = cleanText(fragment.text).replace(/^(?:-|—|–|N\/A)$/i, "Not equipped");
      if (!value) return;
      valueSpans[valueIndex].forEach(columnIndex => {
        const variant = columns[columnIndex].variant;
        const key = normalizePdfText(category) + "|" + normalizePdfText(specification);
        const current = rowsByVariant[variant].get(key);
        if (current && normalizePdfText(current.value) !== normalizePdfText(value)) {
          throw new Error(`Conflicting values for ${variant}: ${category} / ${specification}.`);
        }
        rowsByVariant[variant].set(key, { category, specification, value, unit });
      });
    });
    parsedRows++;
  }

  return {
    variants: columns.map(column => column.variant),
    rowsByVariant: Object.fromEntries(Object.entries(rowsByVariant).map(([variant, rows]) => [variant, Array.from(rows.values())])),
    parsedRows,
    unresolvedRows
  };
}

function validateModelResult(modelKey, modelResult) {
  const config = HMP_PDFJS_MODELS[modelKey];
  if (!config) throw new Error("Unknown HMP model selection.");
  const detected = modelResult.trims.map(trim => trim.sourceVariant);
  if (config.variants) {
    const expected = config.variants.map(normalizePdfText).sort();
    const actual = detected.map(normalizePdfText).sort();
    if (expected.length !== actual.length || expected.some((value, index) => value !== actual[index])) {
      throw new Error(`${modelKey}: detected brochure trims do not exactly match the expected HMP variants. Detected: ${detected.join(", ") || "none"}.`);
    }
  } else {
    if (!detected.length || detected.some(value => !isVariantCandidate(value))) {
      throw new Error(`${modelKey}: no valid trim labels could be confirmed from the brochure header.`);
    }
  }

  const required = ["Dimensions", "Engine", "Steering", "Chassis"];
  modelResult.trims.forEach(trim => {
    if (trim.rows.length < 10) throw new Error(`${modelKey} / ${trim.sourceVariant}: only ${trim.rows.length} specification rows were extracted (minimum 10).`);
    const categories = new Set(trim.rows.map(row => row.category));
    const missing = required.filter(category => !categories.has(category));
    if (missing.length) throw new Error(`${modelKey} / ${trim.sourceVariant}: required categories are missing: ${missing.join(", ")}.`);
    const seen = new Set();
    trim.rows.forEach(row => {
      const key = normalizePdfText(row.category) + "|" + normalizePdfText(row.specification);
      if (!row.category || !row.specification || !row.value || seen.has(key)) {
        throw new Error(`${modelKey} / ${trim.sourceVariant}: blank or duplicate specification data was detected.`);
      }
      seen.add(key);
    });
  });
  return modelResult;
}

function bytesToHex(bytes) {
  return Array.from(new Uint8Array(bytes), value => value.toString(16).padStart(2, "0")).join("");
}

export async function createHmpPdfChunkManifest(file, chunkSize = HMP_PDF_HASH_CHUNK_SIZE) {
  if (!(file instanceof Blob) || file.size < 1000 || file.size > HMP_PDF_MAX_BYTES) {
    throw new Error("Select a valid PDF between 1 KB and 220 MB.");
  }
  if (!Number.isInteger(chunkSize) || chunkSize < 64 * 1024 || chunkSize > HMP_PDF_HASH_CHUNK_SIZE) {
    throw new Error("The PDF verification chunk size is invalid.");
  }
  if (!globalThis.crypto?.subtle) {
    throw new Error("This browser does not support secure SHA-256 verification. Open TEAM RER over HTTPS in a current browser.");
  }

  const chunkHashes = [];
  for (let offset = 0; offset < file.size; offset += chunkSize) {
    const end = Math.min(file.size, offset + chunkSize);
    const buffer = await file.slice(offset, end).arrayBuffer();
    if (offset === 0) {
      const signature = new Uint8Array(buffer.slice(0, 5));
      if (new TextDecoder().decode(signature) !== "%PDF-") {
        throw new Error("The selected file does not contain a valid PDF signature.");
      }
    }
    chunkHashes.push(bytesToHex(await crypto.subtle.digest("SHA-256", buffer)));
  }

  const manifestText = ["HMP-PDF-CHUNKS-v1", String(file.size), String(chunkSize), ...chunkHashes].join("\n");
  const manifestSha256 = bytesToHex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(manifestText)));
  return { chunkSize, chunkHashes, manifestSha256 };
}

function createLocalFileRangeTransport(pdfjs, file) {
  const transport = new pdfjs.PDFDataRangeTransport(file.size, null, false, file.name);
  let failed = null;
  let aborted = false;

  transport.requestDataRange = (begin, end) => {
    file.slice(begin, end).arrayBuffer().then(buffer => {
      if (aborted) return;
      const bytes = new Uint8Array(buffer);
      if (bytes.length !== end - begin) throw new Error("The browser returned an incomplete local PDF range.");
      transport.onDataRange(begin, bytes);
    }).catch(error => {
      failed = error instanceof Error ? error : new Error(String(error));
      transport.onDataRange(begin, new Uint8Array(0));
    });
  };
  transport.abort = () => {
    aborted = true;
    failed = failed || new Error("PDF range loading was aborted.");
  };

  return {
    transport,
    get failed() { return failed; }
  };
}

const TESSERACT_VERSION = "6.0.1";
const TESSERACT_ESM = `https://cdn.jsdelivr.net/npm/tesseract.js@${TESSERACT_VERSION}/+esm`;
const TESSERACT_WORKER = `https://cdn.jsdelivr.net/npm/tesseract.js@${TESSERACT_VERSION}/dist/worker.min.js`;
// tesseract.js 6.0.1 depends on tesseract.js-core ^6.0.0; core 6.0.1 does not exist.
const TESSERACT_CORE_VERSION = "6.0.0";
const TESSERACT_CORE = `https://cdn.jsdelivr.net/npm/tesseract.js-core@${TESSERACT_CORE_VERSION}`;
const TESSERACT_LANG = "https://tessdata.projectnaptha.com/4.0.0";
let tesseractPromise;

async function loadTesseract() {
  if (!tesseractPromise) {
    tesseractPromise = import(TESSERACT_ESM).then(async module => {
      const createWorker = module.createWorker || module.default?.createWorker;
      if (typeof createWorker !== "function") throw new Error("Tesseract.js OCR could not be initialized.");
      return createWorker("eng", 1, {
        workerPath: TESSERACT_WORKER,
        corePath: TESSERACT_CORE,
        langPath: TESSERACT_LANG,
        logger: () => {}
      });
    }).catch(error => {
      tesseractPromise = null;
      throw new Error("Browser OCR could not be loaded. Check the connection and retry. " + (error?.message || ""));
    });
  }
  return tesseractPromise;
}

export function flattenTesseractBlocks(blocks) {
  return (blocks || []).flatMap(block =>
    (block.paragraphs || []).flatMap(paragraph =>
      (paragraph.lines || []).flatMap(line => line.words || [])
    )
  );
}

export function ocrWordsToPdfItems(words, scale = 1, pageHeight = 0) {
  return (words || []).filter(word => {
    const box = word?.bbox;
    return typeof word?.text === "string" && word.text.trim() &&
      Number(word.confidence ?? 0) >= 25 && box &&
      [box.x0, box.y0, box.x1, box.y1].every(Number.isFinite) &&
      box.x1 > box.x0 && box.y1 > box.y0;
  }).map(word => {
    const box = word.bbox;
    const x = box.x0 / scale;
    const top = box.y0 / scale;
    const width = (box.x1 - box.x0) / scale;
    const height = (box.y1 - box.y0) / scale;
    return {
      str: cleanText(word.text),
      width,
      height,
      transform: [1, 0, 0, 1, x, pageHeight - top - height]
    };
  });
}

async function recognizePdfPage(page, pdfjs) {
  const worker = await loadTesseract();
  const baseViewport = page.getViewport({ scale: 1 });
  const scale = Math.min(1.65, Math.sqrt(4_000_000 / Math.max(1, baseViewport.width * baseViewport.height)));
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.ceil(viewport.width));
  canvas.height = Math.max(1, Math.ceil(viewport.height));
  const context = canvas.getContext("2d", { alpha: false, willReadFrequently: false });
  if (!context) throw new Error("The browser could not allocate a canvas for brochure OCR.");
  try {
    await page.render({ canvasContext: context, viewport }).promise;
    // Tesseract.js v6 disables structured outputs by default. Explicitly
    // request blocks, then flatten block/paragraph/line/word hierarchy.
    const result = await worker.recognize(canvas, {}, { blocks: true });
    const words = flattenTesseractBlocks(result?.data?.blocks);
    return ocrWordsToPdfItems(words, scale, baseViewport.height);
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

function analyzeIoniq5NSplitTables(lines, pageNumber) {
  // The official IONIQ 5 N flyer places two independent specification tables
  // side-by-side. OCR can lose the small "EV AWD" header, so detect the table
  // bands by their category headings and parse each half independently.
  const pageWidth = Math.max(0, ...lines.flatMap(line =>
    line.fragments.map(fragment => fragment.right)
  ));
  if (pageWidth < 100) return null;
  const splitX = pageWidth / 2;
  const regions = [
    { id: "left", minX: 0, maxX: splitX, valueBoundary: splitX * 0.57 },
    { id: "right", minX: splitX, maxX: pageWidth + 1, valueBoundary: splitX + (pageWidth - splitX) * 0.57 }
  ];
  const expectedVariant = HMP_PDFJS_MODELS.IONIQ5N.variants[0];
  const combinedRows = [];
  let parsedRows = 0;
  let foundTables = 0;

  for (const region of regions) {
    const regionLines = lines.map(line => {
      const fragments = line.fragments.filter(fragment =>
        fragment.center >= region.minX && fragment.center < region.maxX
      );
      const text = cleanText(fragments.map(fragment => fragment.text).join(" "));
      const ocrCategory = detectOcrCategoryHeadingForTest(text);
      return {
        ...line,
        fragments,
        text: ocrCategory || text,
        originalOcrText: text
      };
    });
    const firstCategoryIndex = regionLines.findIndex(line => mapCategory(line.text));
    if (firstCategoryIndex < 0) continue;
    const firstCategoryLine = regionLines[firstCategoryIndex];
    const header = {
      lineIndex: firstCategoryIndex - 1,
      line: { y: firstCategoryLine.y + 5, fragments: [] },
      occurrences: [{
        phrase: expectedVariant,
        x: region.valueBoundary / 0.84,
        center: region.valueBoundary / 0.84,
        right: region.valueBoundary / 0.84,
        width: 0
      }],
      valueBoundary: region.valueBoundary
    };
    const extracted = parsePageTable(regionLines, header);
    combinedRows.push(...(extracted.rowsByVariant[expectedVariant] || []));
    parsedRows += extracted.parsedRows;
    foundTables++;
  }
  if (!foundTables) {
    const regionSummary = regions.map(region => {
      const regionLines = lines.map(line => ({
        ...line,
        fragments: line.fragments.filter(fragment =>
          fragment.center >= region.minX && fragment.center < region.maxX
        )
      })).filter(line => line.fragments.length);
      const candidates = regionLines.slice(0, 18).map(line => {
        const text = cleanText(line.fragments.map(fragment => fragment.text).join(" "));
        return detectOcrCategoryHeadingForTest(text) ? detectOcrCategoryHeadingForTest(text) + ": " + text : text;
      });
      return region.id + "=[" + candidates.join(" | ").slice(0, 420) + "]";
    }).join("; ");
    throw new Error("IONIQ5N / EV AWD: OCR text was found, but no specification section heading was recognized in either table region. Page " + pageNumber + ", width " + Math.round(pageWidth) + ". OCR regions: " + regionSummary);
  }

  const uniqueRows = new Map();
  combinedRows.forEach(row => {
    const key = normalizePdfText(row.category) + "|" + normalizePdfText(row.specification);
    const previous = uniqueRows.get(key);
    if (previous && normalizePdfText(previous.value) !== normalizePdfText(row.value)) {
      throw new Error("IONIQ5N / EV AWD: conflicting values were detected between the two brochure tables for " + row.specification + ".");
    }
    uniqueRows.set(key, row);
  });
  const rows = Array.from(uniqueRows.values());
  return {
    variants: [expectedVariant],
    rowsByVariant: { [expectedVariant]: rows },
    parsedRows,
    unresolvedRows: 0,
    tableRegions: foundTables
  };
}

function analyzeHmpTextPage(modelKey, page) {
  const lines = makePageLines(page.items || [], page.pageNumber || 1);
  // The official IONIQ 5 N specification page always uses two side-by-side
  // tables. Prefer region-based parsing even if OCR happens to read EV AWD;
  // a single page-wide parse would mix the two table columns.
  let extracted = modelKey === "IONIQ5N"
    ? analyzeIoniq5NSplitTables(lines, page.pageNumber || 1)
    : null;
  let usedSplitTableFallback = Boolean(extracted);
  if (!extracted) {
    const header = findHeaderOnPage(lines, modelKey);
    extracted = header ? parsePageTable(lines, header) : null;
  }
  if (!extracted) return null;
  return {
    extracted: extracted,
    diagnostic: {
      page: page.pageNumber || 1,
      variants: extracted.variants,
      rows: extracted.parsedRows,
      unresolvedRows: extracted.unresolvedRows,
      splitTableFallback: usedSplitTableFallback,
      tableRegions: extracted.tableRegions || 1
    }
  };
}

function buildHmpPdfResult(modelKey, pageResults, itemCount, metadata = {}) {
  const config = HMP_PDFJS_MODELS[modelKey];
  if (!config) throw new Error("Unknown HMP model selection.");
  if (itemCount < 20) throw new Error("The PDF does not contain enough readable text after selectable-text extraction and browser OCR. No verifiable specification table was found.");
  if (!pageResults.length) throw new Error(modelKey + ": PDF.js could not find a verifiable Variant/Trim header. No rows were imported.");

  const combined = new Map();
  const diagnostics = [];
  pageResults.forEach(pageResult => {
    const page = pageResult.extracted;
    diagnostics.push(pageResult.diagnostic);
    page.variants.forEach(variant => {
      if (!combined.has(variant)) combined.set(variant, new Map());
    });
    Object.entries(page.rowsByVariant).forEach(([variant, rows]) => {
      const target = combined.get(variant) || new Map();
      rows.forEach(row => {
        const key = normalizePdfText(row.category) + "|" + normalizePdfText(row.specification);
        const prior = target.get(key);
        if (prior && normalizePdfText(prior.value) !== normalizePdfText(row.value)) {
          throw new Error(modelKey + " / " + variant + ": conflicting values across brochure pages for " + row.specification + ".");
        }
        target.set(key, row);
      });
      combined.set(variant, target);
    });
  });

  const trims = Array.from(combined.entries()).map(([sourceVariant, rows]) => ({sourceVariant,rows:Array.from(rows.values())}));
  const result = {
    model:modelKey,
    slug:config.slug,
    sourcePageUrl:"https://www.hyundai.com/ph/en/find-a-car/" + config.slug,
    sourceTitle:"Hyundai Motor Philippines official e-Brochure — " + modelKey,
    sourcePdfName:String(metadata.sourcePdfName || modelKey + ".pdf").slice(0,180),
    sourcePdfUrl:String(metadata.sourcePdfUrl || ""),
    sourcePdfManifestSha256:String(metadata.sourcePdfManifestSha256 || "").toLowerCase(),
    sourcePdfSha256:String(metadata.sourcePdfSha256 || "").toLowerCase(),
    sourcePdfChunkSize:Number(metadata.sourcePdfChunkSize || 0),
    sourcePdfChunkHashes:Array.isArray(metadata.sourcePdfChunkHashes) ? metadata.sourcePdfChunkHashes.slice() : [],
    sourcePdfSize:Number(metadata.sourcePdfSize || 0),
    pdfPages:Number(metadata.pdfPages || diagnostics.length),
    textItems:itemCount,
    parser:"Mozilla PDF.js " + PDFJS_VERSION,
    diagnostics:diagnostics,
    trims:trims
  };
  return validateModelResult(modelKey,result);
}

export function analyzeHmpTextPages(modelKey, pages, metadata = {}) {
  let itemCount = 0;
  const pageResults = [];
  pages.forEach(page => {
    itemCount += (page.items || []).length;
    const result = analyzeHmpTextPage(modelKey,page);
    if (result) pageResults.push(result);
  });
  return buildHmpPdfResult(modelKey,pageResults,itemCount,metadata);
}

export async function analyzeHmpPdfFile(file, modelKey, sourcePdfUrl) {
  const config = HMP_PDFJS_MODELS[modelKey];
  if (!config) throw new Error("Select a valid Hyundai model for this brochure.");
  if (!(file instanceof Blob) || file.size < 1000 || file.size > HMP_PDF_MAX_BYTES) {
    throw new Error("Select a valid PDF between 1 KB and 220 MB.");
  }
  if (!/\.pdf$/i.test(file.name || "")) {
    throw new Error("The selected file must have a .pdf filename.");
  }
  if (!/^https:\/\/www\.hyundai\.com\/content\/dam\/hyundai\/(?:ph\/en|template_en\/en)\/data\/marketing\/brochure\/product\/.+\.pdf(?:[?#].*)?$/i.test(String(sourcePdfUrl || ""))) {
    throw new Error("The official HMP brochure URL has not been verified. Refresh the brochure source list and try again.");
  }

  // Hash the selected file in bounded slices. Never allocate a full-file ArrayBuffer.
  const manifest = await createHmpPdfChunkManifest(file);
  const pdfjs = await loadPdfJs();
  const localRange = createLocalFileRangeTransport(pdfjs,file);
  const loadingTask = pdfjs.getDocument({
    range: localRange.transport,
    length: file.size,
    rangeChunkSize: PDFJS_RANGE_CHUNK_SIZE,
    disableStream: true,
    disableAutoFetch: true,
    cMapUrl: PDFJS_CMAPS,
    cMapPacked: true,
    standardFontDataUrl: PDFJS_FONTS,
    wasmUrl: PDFJS_WASM,
    useWorkerFetch: true,
    isEvalSupported: false,
    disableFontFace: true
  });

  let document = null;
  try {
    document = await loadingTask.promise;
    if (document.numPages > 40) throw new Error("This brochure has more than 40 pages. Refusing a long or unexpected PDF.");

    // Keep only compact extracted rows; page text objects are discarded after each page.
    const pageResults = [];
    const pageDiagnostics = [];
    let itemCount = 0;
    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber++) {
      const page = await document.getPage(pageNumber);
      try {
        const textContent = await page.getTextContent({ includeMarkedContent: false, disableNormalization: false });
        let items = textContent.items || [];
        const selectableText = items
          .filter(item => typeof item.str === "string")
          .map(item => item.str.trim())
          .filter(Boolean)
          .join(" ");
        // Sparse or fragmentary PDF text is not reliable evidence of a digital
        // specification table. OCR these pages rather than trusting item count.
        const needsOcr = items.length < 20 || selectableText.replace(/\\s+/g, "").length < 120;
        let usedOcr = false;
        if (needsOcr) {
          const ocrItems = await recognizePdfPage(page, pdfjs);
          if (ocrItems.length > items.length) {
            items = ocrItems;
            usedOcr = true;
          }
        }
        itemCount += items.length;
        const pageResult = analyzeHmpTextPage(modelKey,{pageNumber:pageNumber,items:items});
        if (pageResult) pageResults.push(pageResult);
        const reconstructedLines = makePageLines(items, pageNumber);
        pageDiagnostics.push({
          page: pageNumber,
          selectableItems: textContent.items?.length || 0,
          selectableCharacters: selectableText.length,
          ocrUsed: usedOcr,
          extractedItems: items.length,
          specificationHeaderFound: Boolean(pageResult),
          textPreview: reconstructedLines.slice(0, 24).map(line => line.text).join(" | ").slice(0, 520)
        });
      } finally {
        page.cleanup();
      }
      if (localRange.failed) throw new Error("Could not read the selected PDF in small browser-memory-safe ranges: " + localRange.failed.message);
    }

    if (itemCount < 20 || !pageResults.length) {
      const summary = pageDiagnostics
        .map(entry => "p" + entry.page + ": selectable=" + entry.selectableItems +
          ", OCR=" + (entry.ocrUsed ? "yes" : "no") +
          ", words=" + entry.extractedItems +
          ", table=" + (entry.specificationHeaderFound ? "yes" : "no") +
          ", text=" + (entry.textPreview || ""))
        .join("; ");
      throw new Error(file.name + ": " +
        (itemCount < 20
          ? "Fewer than 20 readable text items were extracted after OCR."
          : "No verifiable Variant/Trim specification table was detected.") +
        " Page diagnostics: " + summary);
    }

    return buildHmpPdfResult(modelKey,pageResults,itemCount,{
      sourcePdfName:file.name,
      sourcePdfUrl:sourcePdfUrl,
      sourcePdfManifestSha256:manifest.manifestSha256,
      sourcePdfChunkSize:manifest.chunkSize,
      sourcePdfChunkHashes:manifest.chunkHashes,
      sourcePdfSize:file.size,
      pdfPages:document.numPages
    });
  } catch (error) {
    if (localRange.failed) {
      throw new Error("Browser range reading failed for " + file.name + ": " + localRange.failed.message);
    }
    throw error;
  } finally {
    // PDFDocumentProxy exposes cleanup(); worker/task teardown belongs to
    // PDFDocumentLoadingTask.destroy(). Calling document.destroy() throws in
    // PDF.js 6.x and masks an otherwise successful analysis result.
    if (document) await document.cleanup();
    const ocrWorker = tesseractPromise ? await tesseractPromise.catch(() => null) : null;
    if (ocrWorker) await ocrWorker.terminate();
    tesseractPromise = null;
    await loadingTask.destroy();
    localRange.transport.abort();
  }
}
