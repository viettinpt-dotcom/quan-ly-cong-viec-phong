// ============================================================================
// BỘ ĐỌC & TRÍCH XUẤT TỰ ĐỘNG THÔNG TIN VĂN BẢN HÀNH CHÍNH (server/docParser.js)
// Hỗ trợ tự động đọc từ Nội dung văn bản (.docx, .pdf, .xlsx, .txt...) và Tên tệp:
// - Số / Ký hiệu văn bản (chuẩn văn bản Nhà nước NĐ 30 & văn bản Đảng 05-HD/VPTW)
// - Trích yếu nội dung văn bản -> điền vào Tên công việc
// - Nguồn giao việc (Văn bản đến / Kết luận họp giao ban / Kế hoạch công tác)
// - Độ khẩn (Thường / Khẩn / Hỏa tốc)
// - Hạn hoàn thành gợi ý (nếu trong văn bản có nêu mốc thời hạn báo cáo)
// - Trích đoạn nội dung chỉ đạo trọng tâm
// ============================================================================

import zlib from 'node:zlib';
import path from 'node:path';

// ============================================================================
// 1. GIẢI NÉN & ĐỌC NỘI DUNG TỆP WORD (.DOCX), EXCEL (.XLSX), PDF (.PDF), TXT
// ============================================================================

/**
 * Đọc một tệp XML bên trong tệp nén chuẩn ZIP (.docx, .xlsx) qua Central Directory
 * Tương thích với cả Microsoft Word, Google Docs, LibreOffice và WPS Office.
 */
function readEntryFromZipBuffer(buf, targetEntryName) {
  if (!Buffer.isBuffer(buf) || buf.length < 22) return null;

  // Tìm chữ ký End of Central Directory (PK\x05\x06 = 0x06054b50) từ cuối tệp ngược lên
  let eocdOffset = -1;
  const minSearch = Math.max(0, buf.length - 65557);
  for (let i = buf.length - 22; i >= minSearch; i -= 1) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) return null;

  const totalEntries = buf.readUInt16LE(eocdOffset + 10);
  const cdOffset = buf.readUInt32LE(eocdOffset + 16);

  let ptr = cdOffset;
  for (let idx = 0; idx < totalEntries; idx += 1) {
    if (ptr + 46 > buf.length || buf.readUInt32LE(ptr) !== 0x02014b50) break;

    const compressionMethod = buf.readUInt16LE(ptr + 10);
    const compressedSize = buf.readUInt32LE(ptr + 20);
    const nameLen = buf.readUInt16LE(ptr + 28);
    const extraLen = buf.readUInt16LE(ptr + 30);
    const commentLen = buf.readUInt16LE(ptr + 32);
    const localHeaderOffset = buf.readUInt32LE(ptr + 42);

    const entryName = buf.subarray(ptr + 46, ptr + 46 + nameLen).toString('utf8');
    ptr += 46 + nameLen + extraLen + commentLen;

    if (entryName === targetEntryName) {
      if (
        localHeaderOffset + 30 > buf.length ||
        buf.readUInt32LE(localHeaderOffset) !== 0x04034b50
      ) {
        return null;
      }
      const localNameLen = buf.readUInt16LE(localHeaderOffset + 26);
      const localExtraLen = buf.readUInt16LE(localHeaderOffset + 28);
      const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
      const compressedSlice = buf.subarray(dataStart, dataStart + compressedSize);

      if (compressionMethod === 0) {
        return compressedSlice.toString('utf8');
      }
      if (compressionMethod === 8) {
        return zlib.inflateRawSync(compressedSlice).toString('utf8');
      }
      return null;
    }
  }
  return null;
}

/**
 * Giải mã các ký tự thực thể XML (&amp;, &quot;, &#x1EC7;...)
 */
function decodeXmlEntities(str = '') {
  return str
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) =>
      String.fromCodePoint(parseInt(hex, 16))
    )
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

/**
 * Trích xuất văn bản thuần tiếng Việt từ tệp Word (.docx)
 */
function extractTextFromDocx(buf) {
  try {
    const xml = readEntryFromZipBuffer(buf, 'word/document.xml');
    if (!xml) return '';
    const withBreaks = xml
      .replace(/<w:tab\b[^>]*\/>/gi, '\t')
      .replace(/<w:(?:br|cr)\b[^>]*\/>/gi, '\n')
      .replace(/<\/w:tc>/gi, '\t')
      .replace(/<\/w:(?:p|tr)>/gi, '\n')
      .replace(/<[^>]+>/g, '');
    return decodeXmlEntities(withBreaks);
  } catch {
    return '';
  }
}

/**
 * Trích xuất văn bản thuần tiếng Việt từ tệp bảng tính Excel (.xlsx)
 */
function extractTextFromXlsx(buf) {
  try {
    const xml = readEntryFromZipBuffer(buf, 'xl/sharedStrings.xml');
    if (!xml) return '';
    const withBreaks = xml
      .replace(/<\/si>/gi, '\n')
      .replace(/<[^>]+>/g, '');
    return decodeXmlEntities(withBreaks);
  } catch {
    return '';
  }
}

/**
 * Giải mã chuỗi hex Unicode trong bảng ánh xạ ToUnicode CMap của PDF
 */
function hexToUnicodeString(hex) {
  const clean = hex.replace(/\s+/g, '');
  if (!clean) return '';
  if (clean.length <= 4) {
    return String.fromCodePoint(parseInt(clean, 16));
  }
  // Trường hợp nhiều UTF-16 code units nối nhau (ví dụ ký tự tổ hợp tiếng Việt)
  let out = '';
  for (let i = 0; i < clean.length; i += 4) {
    const chunk = clean.slice(i, i + 4);
    if (chunk.length === 4) {
      out += String.fromCharCode(parseInt(chunk, 16));
    }
  }
  return out;
}

/**
 * Trích xuất văn bản tiếng Việt từ tệp PDF điện tử (.pdf) bằng node:zlib
 * Hỗ trợ giải nén luồng FlateDecode, bảng mã ToUnicode CMap, UTF-16BE và chuỗi Literal.
 */
function extractTextFromPdf(buf) {
  try {
    const rawLatin1 = buf.toString('latin1');
    const decompressedStreams = [];

    // Quét các luồng stream...endstream trong PDF (tối đa 80 luồng đầu tương ứng các trang đầu văn bản)
    const streamRegex = /<<([\s\S]*?)>>\s*stream(?:\r\n|\n|\r)([\s\S]*?)(?:\r\n|\n|\r)?endstream/g;
    let match;
    let streamCount = 0;
    while ((match = streamRegex.exec(rawLatin1)) !== null && streamCount < 80) {
      streamCount += 1;
      const dict = match[1];
      const bodyLatin1 = match[2];
      const bodyBuf = Buffer.from(bodyLatin1, 'latin1');

      if (/\/FlateDecode\b/.test(dict)) {
        try {
          decompressedStreams.push(zlib.inflateSync(bodyBuf).toString('latin1'));
        } catch {
          try {
            decompressedStreams.push(zlib.inflateRawSync(bodyBuf).toString('latin1'));
          } catch {
            // Bỏ qua luồng ảnh hoặc luồng nén đặc biệt không phải văn bản
          }
        }
      } else if (!/\/DCTDecode|\/JPXDecode|\/CCITTFaxDecode|\/Image\b/.test(dict)) {
        decompressedStreams.push(bodyLatin1);
      }
    }

    // Bước 1: Xây dựng bảng tra cứu ký tự tiếng Việt từ các luồng ToUnicode CMap
    const cmap = new Map();
    let glyphByteWidth = 2;

    for (const s of decompressedStreams) {
      if (!s.includes('beginbfchar') && !s.includes('beginbfrange')) continue;

      const charBlocks = s.match(/beginbfchar[\s\S]*?endbfchar/g) || [];
      for (const block of charBlocks) {
        const pairRe = /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g;
        let pm;
        while ((pm = pairRe.exec(block)) !== null) {
          if (pm[1].length === 2) glyphByteWidth = 1;
          cmap.set(pm[1].toUpperCase(), hexToUnicodeString(pm[2]));
        }
      }

      const rangeBlocks = s.match(/beginbfrange[\s\S]*?endbfrange/g) || [];
      for (const block of rangeBlocks) {
        const rangeRe = /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g;
        let rm;
        while ((rm = rangeRe.exec(block)) !== null) {
          const startCode = parseInt(rm[1], 16);
          const endCode = parseInt(rm[2], 16);
          const targetStart = parseInt(rm[3], 16);
          const padLen = rm[1].length;
          if (padLen === 2) glyphByteWidth = 1;
          for (let code = startCode; code <= endCode && code - startCode < 512; code += 1) {
            const key = code.toString(16).toUpperCase().padStart(padLen, '0');
            cmap.set(key, String.fromCodePoint(targetStart + (code - startCode)));
          }
        }
      }
    }

    // Bước 2: Giải mã các khối văn bản BT ... ET trong PDF
    const decodePdfHexToken = (hexRaw) => {
      const clean = hexRaw.replace(/\s+/g, '').toUpperCase();
      if (clean.startsWith('FEFF')) {
        // Chuỗi UTF-16BE trực tiếp
        let out = '';
        for (let i = 4; i < clean.length; i += 4) {
          const unit = clean.slice(i, i + 4);
          if (unit.length === 4) out += String.fromCharCode(parseInt(unit, 16));
        }
        return out;
      }
      if (cmap.size > 0) {
        const step = glyphByteWidth * 2;
        let out = '';
        for (let i = 0; i < clean.length; i += step) {
          const codeHex = clean.slice(i, i + step);
          if (cmap.has(codeHex)) {
            out += cmap.get(codeHex);
          } else if (step === 4 && cmap.has(codeHex.slice(2))) {
            out += cmap.get(codeHex.slice(2));
          } else {
            const val = parseInt(codeHex, 16);
            if (val >= 32 && val < 127) out += String.fromCharCode(val);
          }
        }
        return out;
      }
      return Buffer.from(clean, 'hex').toString('utf8');
    };

    const decodePdfLiteralToken = (lit) => {
      let unescaped = '';
      for (let i = 0; i < lit.length; i += 1) {
        if (lit[i] === '\\' && i + 1 < lit.length) {
          const next = lit[i + 1];
          if (next === 'n') {
            unescaped += '\n';
            i += 1;
          } else if (next === 'r') {
            unescaped += '\r';
            i += 1;
          } else if (next === 't') {
            unescaped += '\t';
            i += 1;
          } else if (/[0-7]/.test(next)) {
            const oct = lit.slice(i + 1, i + 4).match(/^[0-7]{1,3}/)[0];
            unescaped += String.fromCharCode(parseInt(oct, 8));
            i += oct.length;
          } else {
            unescaped += next;
            i += 1;
          }
        } else {
          unescaped += lit[i];
        }
      }
      if (unescaped.startsWith('\xFE\xFF')) {
        let out = '';
        for (let i = 2; i + 1 < unescaped.length; i += 2) {
          out += String.fromCharCode(
            (unescaped.charCodeAt(i) << 8) | unescaped.charCodeAt(i + 1)
          );
        }
        return out;
      }
      return unescaped;
    };

    const lines = [];
    for (const s of decompressedStreams) {
      if (!s.includes('BT') || !s.includes('ET')) continue;
      if (s.includes('beginbfchar') || s.includes('beginbfrange')) continue;

      const btBlocks = s.match(/BT[\s\S]*?ET/g) || [];
      for (const block of btBlocks) {
        let currentLine = '';
        // Quét theo thứ tự các toán tử xuống dòng và toán tử vẽ chữ Tj / TJ
        const tokenRe =
          /\[([\s\S]*?)\]\s*TJ|<([0-9A-Fa-f\s]+)>\s*Tj|\(((?:\\.|[^\\()])*)\)\s*Tj|(T\*|\b(?:Td|TD|Tm)\b)/g;
        let tm;
        while ((tm = tokenRe.exec(block)) !== null) {
          if (tm[1] !== undefined) {
            // Mảng [...] TJ
            const arrPartRe = /<([0-9A-Fa-f\s]+)>|\(((?:\\.|[^\\()])*)\)|(-?\d+(?:\.\d+)?)/g;
            let am;
            while ((am = arrPartRe.exec(tm[1])) !== null) {
              if (am[1] !== undefined) {
                currentLine += decodePdfHexToken(am[1]);
              } else if (am[2] !== undefined) {
                currentLine += decodePdfLiteralToken(am[2]);
              } else if (am[3] !== undefined && Number(am[3]) < -180) {
                currentLine += ' ';
              }
            }
          } else if (tm[2] !== undefined) {
            currentLine += decodePdfHexToken(tm[2]);
          } else if (tm[3] !== undefined) {
            currentLine += decodePdfLiteralToken(tm[3]);
          } else if (tm[4] !== undefined) {
            if (currentLine.trim()) {
              lines.push(currentLine.trim());
              currentLine = '';
            }
          }
        }
        if (currentLine.trim()) {
          lines.push(currentLine.trim());
        }
      }
    }

    return lines.join('\n');
  } catch {
    return '';
  }
}

/**
 * Đọc nội dung văn bản từ Buffer theo đuôi tệp (.docx, .pdf, .xlsx, .txt, .md, .csv, .html)
 */
export function extractRawTextFromFile(buffer, originalFilename = '') {
  if (!buffer || buffer.length === 0) return '';
  const ext = path.extname(originalFilename).toLowerCase();

  if (ext === '.docx') {
    return extractTextFromDocx(buffer);
  }
  if (ext === '.xlsx') {
    return extractTextFromXlsx(buffer);
  }
  if (ext === '.pdf') {
    return extractTextFromPdf(buffer);
  }
  if (['.txt', '.md', '.csv', '.html', '.htm', '.xml', '.json'].includes(ext)) {
    return buffer.toString('utf8').replace(/<[^>]+>/g, ' ');
  }
  return '';
}

// ============================================================================
// 2. PHÂN TÍCH NGHIỆP VỤ HÀNH CHÍNH VIỆT NAM (SỐ KÝ HIỆU, TRÍCH YẾU, ĐỘ KHẨN, HẠN)
// ============================================================================

const DOC_TYPES_MAP = [
  { upper: 'BÁO CÁO', titlePrefix: 'Báo cáo', source: 'incoming_doc' },
  { upper: 'KẾ HOẠCH', titlePrefix: 'Kế hoạch', source: 'plan' },
  { upper: 'CHƯƠNG TRÌNH', titlePrefix: 'Chương trình', source: 'plan' },
  { upper: 'THÔNG BÁO', titlePrefix: 'Thông báo', source: 'incoming_doc' },
  { upper: 'KẾT LUẬN', titlePrefix: 'Kết luận', source: 'meeting' },
  { upper: 'TỜ TRÌNH', titlePrefix: 'Tờ trình', source: 'incoming_doc' },
  { upper: 'QUYẾT ĐỊNH', titlePrefix: 'Quyết định', source: 'incoming_doc' },
  { upper: 'HƯỚNG DẪN', titlePrefix: 'Hướng dẫn', source: 'incoming_doc' },
  { upper: 'CÔNG ĐIỆN', titlePrefix: 'Công điện', source: 'incoming_doc' },
  { upper: 'CHỈ THỊ', titlePrefix: 'Chỉ thị', source: 'incoming_doc' },
  { upper: 'NGHỊ QUYẾT', titlePrefix: 'Nghị quyết', source: 'incoming_doc' },
  { upper: 'GIẤY MỜI', titlePrefix: 'Giấy mời', source: 'incoming_doc' },
  { upper: 'PHƯƠNG ÁN', titlePrefix: 'Phương án', source: 'plan' },
  { upper: 'ĐỀ ÁN', titlePrefix: 'Đề án', source: 'plan' },
];

/**
 * Chuẩn hóa khoảng trắng trên một dòng văn bản
 */
function cleanSingleLine(str = '') {
  return str.replace(/\s+/g, ' ').trim();
}

/**
 * Trích xuất Số / Ký hiệu văn bản từ nội dung hoặc tên tệp
 * Hỗ trợ cả thể thức Nhà nước (Số: 418/BC-VP, 12/2026/QĐ-UBND) và Đảng (Số 05-HD/VPTW, 18-CV/ĐU)
 */
function parseDocumentRef(text, filename) {
  if (text) {
    const headerArea = text.slice(0, 2200);

    // Mẫu 1: "Số: 418/BC-VP" hoặc "Số 05-HD/VPTW"
    const soMatch = headerArea.match(
      /(?:^|[\s\t(])(?:Số|SỐ)\s*[:.]?\s*(\d{1,5}\s*(?:\/|-)\s*(?:\d{4}\s*\/\s*)?[\p{L}\d]{1,15}(?:\s*(?:\/|-)\s*[\p{L}\d]{1,15}){0,2})/imu
    );
    if (soMatch && soMatch[1]) {
      return soMatch[1].replace(/\s+/g, '');
    }

    // Mẫu 2: "Công văn số 509/ĐV-KN", "Kế hoạch số 88/KH-TH"
    const namedRef = headerArea.match(
      /\b(Công\s+văn|Báo\s+cáo|Kế\s+hoạch|Thông\s+báo|Tờ\s+trình|Quyết\s+định|Hướng\s+dẫn|Kết\s+luận|Giấy\s+mời|CV|BC|KH|TB|TTr|QĐ|HD|KL|GM)\s+số\s*[:.]?\s*(\d{1,5}(?:[/-][\p{L}\d/-]+)?)/iu
    );
    if (namedRef) {
      const shortPrefixMap = {
        'công văn': 'CV',
        'báo cáo': 'BC',
        'kế hoạch': 'KH',
        'thông báo': 'TB',
        'tờ trình': 'TTr',
        'quyết định': 'QĐ',
        'hướng dẫn': 'HD',
        'kết luận': 'KL',
        'giấy mời': 'GM',
      };
      const rawType = namedRef[1].trim();
      const abbr = shortPrefixMap[rawType.toLowerCase()] || rawType.toUpperCase();
      return namedRef[2].includes('/') || namedRef[2].includes('-')
        ? namedRef[2]
        : `${abbr} số ${namedRef[2]}`;
    }
  }

  // Mẫu 3: Đọc Số / Ký hiệu từ tên tệp (ví dụ: "418_BC-VP_Bao_cao.pdf", "CV 509-DV-KN...", "15-HD-VPTW...")
  if (filename) {
    const base = filename.replace(/\.[^/.]+$/, '');

    // Trường hợp tên tệp ghi rõ "Công văn số 688..." hoặc "CV so 418..."
    const fileNamedSo = base.match(
      /\b(Công\s*văn|Cong\s*van|Báo\s*cáo|Bao\s*cao|Kế\s*hoạch|Ke\s*hoach|Thông\s*báo|Thong\s*bao|Tờ\s*trình|To\s*trinh|Quyết\s*định|Quyet\s*dinh|CV|BC|KH|TB|TTr|QD|QĐ|HD|KL|GM)\s*(?:số|so)?\s*[:._-]?\s*(\d{1,5}(?:[/_-][\p{L}\d]{2,12}){1,2}|\d{1,5})\b/iu
    );
    if (fileNamedSo) {
      const typeMap = {
        'công văn': 'CV',
        'cong van': 'CV',
        'báo cáo': 'BC',
        'bao cao': 'BC',
        'kế hoạch': 'KH',
        'ke hoach': 'KH',
        'thông báo': 'TB',
        'thong bao': 'TB',
        'tờ trình': 'TTr',
        'to trinh': 'TTr',
        'quyết định': 'QĐ',
        'quyet dinh': 'QĐ',
        qd: 'QĐ',
      };
      const tRaw = fileNamedSo[1].replace(/\s+/g, ' ').toLowerCase();
      const abbr = typeMap[tRaw] || fileNamedSo[1].toUpperCase();
      const codePart = fileNamedSo[2].replace(/_/g, '/');
      // Không nhầm năm 2025/2026/2027 đứng lẻ là số công văn nếu không có chữ "số"
      if (/^202\d$/.test(codePart) && !/số|so/i.test(fileNamedSo[0])) {
        return '';
      }
      if (codePart.includes('/') || codePart.includes('-')) {
        return codePart.toUpperCase().includes(abbr)
          ? codePart.toUpperCase()
          : `${abbr} số ${codePart.toUpperCase()}`;
      }
      return `${abbr} số ${codePart}`;
    }

    // Trường hợp tên tệp bắt đầu bằng số ký hiệu: "418_CV-VP_..." hoặc "05-HD-VPTW_..."
    const leadingCode = base.match(
      /^(\d{1,5})[/_-]([\p{L}]{2,8})(?:[/_-]([\p{L}\d]{2,10}))?(?=[/_\s-]|$)/iu
    );
    if (leadingCode && !/^202\d$/.test(leadingCode[1])) {
      const num = leadingCode[1];
      const p1 = leadingCode[2].toUpperCase();
      const p2 = leadingCode[3] ? leadingCode[3].toUpperCase() : '';
      // Nếu là văn bản Đảng (VPTW, ĐU, TU, BTCTU...) thường dùng dấu gạch nối sau số
      if (p2 && ['VPTW', 'TW', 'TU', 'ĐU', 'DU', 'BTCTU', 'UBKTTW'].includes(p2)) {
        return `${num}-${p1}/${p2}`;
      }
      return p2 ? `${num}/${p1}-${p2}` : `${num}/${p1}`;
    }
  }

  return '';
}

/**
 * Trích xuất Trích yếu nội dung văn bản (dùng làm Tên công việc giao)
 */
function parseAbstractAndSource(text, filename, docRef) {
  let extractedTitle = '';
  let detectedSource = 'incoming_doc';

  if (text) {
    // Tách dòng, loại bỏ các dòng tiêu ngữ hành chính cố định
    const rawLines = text
      .split(/\r?\n/)
      .map((line) => {
        // Nếu 1 dòng trong bảng tiêu ngữ có dấu Tab chia 2 cột (Cột trái: Số ký hiệu / V/v..., Cột phải: Độc lập - Tự do / Ngày tháng),
        // ưu tiên tách riêng từng ô để không dính ngày tháng vào trích yếu
        return line.split(/\t+/).map((cell) => cleanSingleLine(cell));
      })
      .flat()
      .filter((l) => l.length > 0);

    const headerLines = rawLines.slice(0, 45);

    // Trường hợp A: Công văn có dòng "V/v ..." hoặc "Về việc ..."
    const vvIndex = headerLines.findIndex((l) =>
      /^(?:V\/v|Về\s+việc)\s+\S+/iu.test(l)
    );
    if (vvIndex !== -1) {
      const parts = [headerLines[vvIndex]];
      for (let j = vvIndex + 1; j < Math.min(vvIndex + 4, headerLines.length); j += 1) {
        const nextL = headerLines[j];
        if (
          /^(?:CỘNG\s+HÒA|ĐẢNG\s+CỘNG\s+SẢN|Độc\s+lập|HỎA\s*TỐC|THƯỢNG\s*KHẨN|KHẨN|Kính\s+gửi|Căn\s+cứ|Thực\s+hiện|Ngày\s+\d|Hà\s+Nội|TP\.|Thành\s+phố|Tỉnh\s+|[-_*]{3,})/iu.test(
            nextL
          ) ||
          /ngày\s+\d{1,2}\s+tháng\s+\d{1,2}\s+năm/iu.test(nextL)
        ) {
          break;
        }
        // Dòng tiếp theo của trích yếu thường ngắn (< 95 ký tự), không phải tiêu đề in hoa toàn bộ và không kết thúc bằng dấu hai chấm
        if (nextL.length <= 95 && !nextL.endsWith(':') && nextL !== nextL.toUpperCase()) {
          parts.push(nextL);
        } else {
          break;
        }
      }
      const joined = cleanSingleLine(parts.join(' ')).replace(/[.;]+$/, '');
      const strippedVv = joined.replace(/^(?:V\/v|Về\s+việc)\s+/iu, '');
      extractedTitle =
        strippedVv.charAt(0).toUpperCase() + strippedVv.slice(1);
    }

    // Trường hợp B: Văn bản có tên loại in hoa (BÁO CÁO, KẾ HOẠCH, THÔNG BÁO, TỜ TRÌNH, QUYẾT ĐỊNH...)
    if (!extractedTitle) {
      for (let i = 0; i < Math.min(28, headerLines.length); i += 1) {
        const upperLine = headerLines[i].replace(/[:.]+$/, '').trim();
        const matchedType = DOC_TYPES_MAP.find((dt) => dt.upper === upperLine);
        if (matchedType) {
          detectedSource = matchedType.source;
          const subParts = [];
          for (let j = i + 1; j < Math.min(i + 4, headerLines.length); j += 1) {
            const sub = headerLines[j];
            if (
              /^(?:[-_*]{2,}|I\.|1\.|Phần\s+I|Chương\s+I|Căn\s+cứ|Thực\s+hiện|Kính\s+gửi|ĐIỀU\s+1|Điều\s+1|CỘNG\s+HÒA|Độc\s+lập)/iu.test(
                sub
              ) ||
              /^(?:Giao\s+|Đề\s+nghị\s+|Yêu\s+cầu\s+)/iu.test(sub)
            ) {
              break;
            }
            if (sub.length <= 120) {
              subParts.push(sub);
            } else {
              break;
            }
          }
          if (subParts.length > 0) {
            const subJoined = cleanSingleLine(subParts.join(' ')).replace(/[.;]+$/, '');
            const lowerFirst =
              subJoined.charAt(0).toLowerCase() + subJoined.slice(1);
            extractedTitle = `${matchedType.titlePrefix} ${lowerFirst}`;
            if (
              matchedType.upper === 'THÔNG BÁO' &&
              /kết\s+luận|giao\s+ban|cuộc\s+họp/iu.test(subJoined)
            ) {
              detectedSource = 'meeting';
            }
          }
          break;
        }
      }
    }
  }

  // Trường hợp C: Đọc trích yếu từ Tên tệp nếu không lấy được từ nội dung
  if (!extractedTitle && filename) {
    let base = filename
      .replace(/\.[^/.]+$/, '') // Bỏ phần mở rộng .pdf, .docx
      .replace(/^\s*[[(]\s*(?:HỎA\s*TỐC|HOẢ\s*TỐC|THƯỢNG\s*KHẨN|KHẨN|HOA\s*TOC|KHAN)\s*[\])]\s*[:_\s-]*\s*/iu, '') // Bỏ nhãn [KHẨN], [HỎA TỐC] ở đầu
      .replace(/^\d{4}[._-]\d{1,2}[._-]\d{1,2}[\s_-]*/, '') // Bỏ ngày tháng đầu tên tệp (2026-12-27_)
      .replace(/^\d{1,2}[._-]\d{1,2}[._-]\d{4}[\s_-]*/, '') // Bỏ ngày tháng (27-12-2026_)
      .replace(/[\s_-]+(?<![\p{L}\d])(?:final|v\d+|ban[\s_-]*sach|signed|scan)(?![\p{L}\d])$/iu, '')
      .trim();

    // Tách bỏ phần mã số/ký hiệu ở đầu tên tệp nếu phía sau đã có nội dung trích yếu rõ ràng (>= 8 ký tự)
    const strippedCodePrefix = base
      .replace(
        /^(?:(?:Công\s*văn|Cong\s*van|Báo\s*cáo|Bao\s*cao|Kế\s*hoạch|Ke\s*hoach|Thông\s*báo|Thong\s*bao|Tờ\s*trình|To\s*trinh|Quyết\s*định|Quyet\s*dinh|CV|BC|KH|TB|TTr|QD|QĐ|HD|KL|GM)(?![\p{L}])\s*(?:số|so)?\s*[:._-]?\s*\d{1,5}(?:[/_-][\p{L}\d]{2,12}){0,2})\s*[:_-]+\s*/iu,
        ''
      )
      .replace(
        /^(\d{1,5})[/_-]([\p{L}]{2,8})(?:[/_-]([\p{L}\d]{2,10}))?[/_\s-]+/u,
        ''
      )
      .trim();

    const chosenName = strippedCodePrefix.length >= 8 ? strippedCodePrefix : base;
    const cleanName = chosenName
      .replace(/[_-]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    if (cleanName) {
      extractedTitle =
        cleanName.charAt(0).toUpperCase() + cleanName.slice(1);
    }
  }

  // Tinh chỉnh lại Nguồn giao việc dựa trên số ký hiệu hoặc tiêu đề (dùng ranh giới từ Unicode để không nhầm chữ "Kh" trong "Khẩn")
  const combinedCheck = `${docRef} ${extractedTitle}`;
  if (
    /(?<![\p{L}\d])(?:KL|TB-GB)(?![\p{L}\d])|kết\s+luận.*(?:họp|giao\s+ban)|họp\s+giao\s+ban/iu.test(
      combinedCheck
    )
  ) {
    detectedSource = 'meeting';
  } else if (
    /(?<![\p{L}\d])(?:KH|CTr)(?![\p{L}\d])|^Kế\s+hoạch|^Chương\s+trình/iu.test(
      combinedCheck
    )
  ) {
    detectedSource = 'plan';
  }

  return { title: extractedTitle, source_type: detectedSource };
}

/**
 * Nhận diện Độ khẩn từ dấu độ khẩn trên đầu văn bản hoặc từ khóa tên tệp
 */
function parsePriority(text, filename) {
  const sample = `${filename || ''}\n${(text || '').slice(0, 1800)}`;
  if (
    /(?<![\p{L}\d])(?:HỎA\s*TỐC|HOẢ\s*TỐC|THƯỢNG\s*KHẨN|HOA\s*TOC|THUONG\s*KHAN)(?![\p{L}\d])/iu.test(
      sample
    )
  ) {
    return 'critical';
  }
  if (
    /(?:^|[\s([_-])(?:KHẨN|VĂN\s+BẢN\s+KHẨN|CV\s+KHẨN)(?:$|[\s)\]._-])/imu.test(sample) ||
    /(?<![\p{L}\d])khẩn\s+trương(?![\p{L}\d])/iu.test(sample)
  ) {
    return 'urgent';
  }
  return 'normal';
}

/**
 * Nhận diện mốc Hạn hoàn thành được nhắc tới trong nội dung chỉ đạo của văn bản
 * Ví dụ: "gửi báo cáo trước ngày 30/12/2026", "chậm nhất 16h00 ngày 05/01/2027",
 *        "hoàn thành trước ngày 31 tháng 12 năm 2026"
 */
function parseSuggestedDeadline(text) {
  if (!text) return null;

  // Bỏ qua 180 ký tự đầu tiên (thường chứa ngày ban hành văn bản) để chỉ tìm hạn xử lý trong thân văn bản
  const bodyArea = text.length > 260 ? text.slice(140) : text;

  const cuePattern =
    /(?:trước|chậm\s+nhất|muộn\s+nhất|hạn\s+cuối|hạn\s+chót|hoàn\s+thành\s+trước|báo\s+cáo\s+trước|trong\s+ngày)[^.;\n]{0,35}?(?:(\d{1,2})\s*(?:h|giờ|:)\s*(\d{0,2})[^.;\n]{0,20}?)?(?:ngày\s+)?(\d{1,2})(?:\s*[/-]\s*|\s+tháng\s+)(\d{1,2})(?:(?:\s*[/-]\s*|\s+năm\s+)(\d{2,4}))?/iu;

  const m = bodyArea.match(cuePattern);
  if (!m) return null;

  const hour = m[1] !== undefined ? Math.min(23, Math.max(0, Number(m[1]))) : 17;
  const minute = m[2] ? Math.min(59, Math.max(0, Number(m[2]))) : 0;
  const day = Number(m[3]);
  const month = Number(m[4]);
  const now = new Date();
  let year = m[5] ? Number(m[5]) : now.getFullYear();
  if (year < 100) year += 2000;

  if (month < 1 || month > 12 || day < 1 || day > 31) return null;

  // Nếu văn bản không ghi năm mà tháng nhỏ hơn tháng hiện tại (ví dụ tháng 12 giao hạn tháng 01) thì tính sang năm sau
  if (!m[5] && month < now.getMonth() + 1) {
    year += 1;
  }

  const candidate = new Date(year, month - 1, day, hour, minute, 0, 0);
  if (Number.isNaN(candidate.getTime())) return null;

  return {
    iso: candidate.toISOString(),
    matched_phrase: cleanSingleLine(m[0]),
  };
}

/**
 * Trích xuất đoạn văn chỉ đạo / yêu cầu thực hiện trọng tâm trong thân văn bản
 */
function parseDirectiveSummary(text, extractedTitle = '') {
  if (!text) return '';

  const titleLower = String(extractedTitle || '').toLowerCase();
  const paragraphs = text
    .split(/\r?\n/)
    .map((l) => cleanSingleLine(l))
    .filter((l) => l.length >= 35);

  // Loại bỏ các câu tiêu ngữ, dòng trùng với trích yếu mở đầu hoặc nơi nhận cuối văn bản
  const bodyParas = paragraphs.filter(
    (p) =>
      !/^(?:CỘNG\s+HÒA|ĐẢNG\s+CỘNG\s+SẢN|Độc\s+lập|Kính\s+gửi|V\/v\s+|Về\s+việc\s+|Nơi\s+nhận|KT\.\s|TL\.\s|TRƯỞNG\s+PHÒNG|GIÁM\s+ĐỐC)/iu.test(
        p
      ) && !(titleLower && titleLower.includes(p.toLowerCase()))
  );

  // Ưu tiên chọn đoạn có từ khóa giao nhiệm vụ ("Đề nghị...", "Yêu cầu...", "Giao...", "Triển khai...")
  const directiveMatches = bodyParas.filter((p) =>
    /(?<![\p{L}\d])(?:Đề\s+nghị|Yêu\s+cầu|Giao\s+|Phân\s+công|Thực\s+hiện|Tham\s+mưu|Tổng\s+hợp|Rà\s+soát|Xây\s+dựng|Chuẩn\s+bị|Báo\s+cáo)(?![\p{L}\d])/iu.test(
      p
    )
  );

  const chosen = (directiveMatches.length > 0 ? directiveMatches : bodyParas).slice(0, 2);
  if (chosen.length === 0) return '';

  const joined = chosen.join('\n');
  return joined.length > 480 ? `${joined.slice(0, 477).trim()}...` : joined;
}

/**
 * Hàm tổng hợp: Phân tích đầy đủ thông tin từ Buffer tệp tải lên + Tên tệp (hoặc đoạn chữ dán trực tiếp)
 */
export function analyzeVietnameseDocument({ buffer = null, filename = '', rawTextInput = '' }) {
  const extractedFileText = buffer ? extractRawTextFromFile(buffer, filename) : '';
  const effectiveText = cleanTextBlocks(rawTextInput || extractedFileText);

  const hasReadableContent = effectiveText.replace(/\s+/g, '').length >= 20;
  const readSource = rawTextInput
    ? 'pasted_text'
    : hasReadableContent
    ? 'file_content'
    : 'filename';

  const documentRef = parseDocumentRef(hasReadableContent ? effectiveText : '', filename);
  const { title, source_type } = parseAbstractAndSource(
    hasReadableContent ? effectiveText : '',
    filename,
    documentRef
  );
  const priority = parsePriority(hasReadableContent ? effectiveText : '', filename);
  const deadlineInfo = hasReadableContent ? parseSuggestedDeadline(effectiveText) : null;
  const description = hasReadableContent ? parseDirectiveSummary(effectiveText, title) : '';

  return {
    read_source: readSource,
    document_ref: documentRef,
    title,
    source_type,
    priority,
    suggested_due_date: deadlineInfo?.iso || null,
    deadline_phrase: deadlineInfo?.matched_phrase || '',
    description,
  };
}

function cleanTextBlocks(raw = '') {
  return String(raw || '')
    .replace(/\u0000/g, '')
    .replace(/\r\n/g, '\n')
    .replace(/[ \f\v]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
