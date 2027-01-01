"use client";

import React, { useMemo } from "react";

/**
 * Standard ISO/IEC 15417 Code 128 symbol bar/space width patterns (indices 0..106).
 * Each symbol 0..105 consists of 6 alternating bar/space widths summing to 11 modules.
 * Symbol 106 (STOP) consists of 7 alternating bar/space widths summing to 13 modules.
 */
const CODE128_PATTERNS: readonly string[] = [
  "212222", "222122", "222221", "121223", "121322", "131222", "122213", "122312", "132212", "221213",
  "221312", "231212", "112232", "122132", "122231", "113222", "123122", "123221", "223211", "221132",
  "221231", "213212", "223112", "312131", "311222", "321122", "321221", "312212", "322112", "322211",
  "212123", "212321", "232121", "111323", "131123", "131321", "112313", "132113", "132311", "211313",
  "231113", "231311", "112133", "112331", "132131", "113123", "113321", "133121", "313121", "211331",
  "231131", "213113", "213311", "213131", "311123", "311321", "331121", "312113", "312311", "332111",
  "314111", "221411", "431111", "111224", "111422", "121124", "121421", "141122", "141221", "112214",
  "112412", "122114", "122411", "142112", "142211", "241211", "221114", "413111", "241112", "134111",
  "111242", "121142", "121241", "114212", "124112", "124211", "411212", "421112", "421211", "212141",
  "214121", "412121", "111143", "111341", "131141", "114113", "114311", "411113", "411311", "113141",
  "114131", "311141", "411131", "211412", "211214", "211232", "2331112",
];

const START_B = 104;
const START_C = 105;
const STOP = 106;

export interface EncodedBarcode {
  bars: Array<{ x: number; width: number }>;
  totalModules: number;
  quietZone: number;
}

/**
 * Encodes an ASCII string into ISO/IEC 15417 Code 128 bar rectangles.
 * Automatically uses Code 128C (double-density numeric) for even-length digit-only codes >= 4 chars
 * to produce wider, easier-to-scan bars on mobile screens, and Code 128B for all other ASCII codes.
 */
export function encodeCode128(rawValue: string, quietZone = 12): EncodedBarcode | null {
  const value = rawValue.trim();
  if (!value) return null;

  // Keep only printable ASCII characters supported by Code 128B (32..126)
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code < 32 || code > 126) return null;
  }

  const values: number[] = [];
  const isEvenDigits = /^\d{4,}$/.test(value) && value.length % 2 === 0;

  if (isEvenDigits) {
    values.push(START_C);
    for (let i = 0; i < value.length; i += 2) {
      values.push(parseInt(value.slice(i, i + 2), 10));
    }
  } else {
    values.push(START_B);
    for (let i = 0; i < value.length; i++) {
      values.push(value.charCodeAt(i) - 32);
    }
  }

  // ISO/IEC 15417 Modulo 103 checksum
  let checksum = values[0]!;
  for (let i = 1; i < values.length; i++) {
    checksum += values[i]! * i;
  }
  values.push(checksum % 103);
  values.push(STOP);

  const bars: Array<{ x: number; width: number }> = [];
  let cursor = quietZone;

  for (const symVal of values) {
    const pattern = CODE128_PATTERNS[symVal];
    if (!pattern) return null;
    for (let i = 0; i < pattern.length; i++) {
      const w = pattern.charCodeAt(i) - 48; // '1'..'4' -> 1..4
      if (i % 2 === 0) {
        bars.push({ x: cursor, width: w });
      }
      cursor += w;
    }
  }

  return {
    bars,
    totalModules: cursor + quietZone,
    quietZone,
  };
}

interface Code128BarcodeProps {
  value: string;
  height?: number;
  className?: string;
}

export function Code128Barcode({
  value,
  height = 84,
  className = "",
}: Code128BarcodeProps) {
  const encoded = useMemo(() => encodeCode128(value, 12), [value]);

  if (!encoded) {
    return (
      <div className="py-6 text-center text-xs text-[#5B6470] font-semibold">
        لا يوجد كود باركود صالح للعرض
      </div>
    );
  }

  return (
    <svg
      viewBox={`0 0 ${encoded.totalModules} ${height}`}
      preserveAspectRatio="none"
      role="img"
      aria-label={`باركود دخول العضو ${value}`}
      className={`block w-full select-none ${className}`}
      style={{ height: `${height}px`, backgroundColor: "#FFFFFF" }}
    >
      <rect
        x={0}
        y={0}
        width={encoded.totalModules}
        height={height}
        fill="#FFFFFF"
      />
      {encoded.bars.map((bar, idx) => (
        <rect
          key={idx}
          x={bar.x}
          y={0}
          width={bar.width}
          height={height}
          fill="#000000"
          shapeRendering="crispEdges"
        />
      ))}
    </svg>
  );
}
