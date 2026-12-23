export type DiffLineKind = 'context' | 'added' | 'removed';

export interface DiffLine {
  kind: DiffLineKind;
  oldLine: number | null;
  newLine: number | null;
  text: string;
}

export interface DiffSummary {
  lines: DiffLine[];
  addedCount: number;
  removedCount: number;
  contextCount: number;
}

export interface SecurityPatchProposal {
  patchedCode: string;
  appliedFixes: string[];
}

/**
 * Pure line-by-line LCS diff generator for interactive Code Copilot reviews.
 */
export function computeLineDiff(original: string, proposed: string): DiffSummary {
  const a = original.replace(/\r\n/g, '\n').split('\n');
  const b = proposed.replace(/\r\n/g, '\n').split('\n');

  const n = a.length;
  const m = b.length;
  const dp: number[][] = Array.from({ length: n + 1 }, () => Array<number>(m + 1).fill(0));

  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      if (a[i] === b[j]) {
        dp[i][j] = dp[i + 1][j + 1] + 1;
      } else {
        dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
  }

  const lines: DiffLine[] = [];
  let i = 0;
  let j = 0;
  let oldNum = 1;
  let newNum = 1;
  let addedCount = 0;
  let removedCount = 0;
  let contextCount = 0;

  while (i < n && j < m) {
    if (a[i] === b[j]) {
      lines.push({ kind: 'context', oldLine: oldNum, newLine: newNum, text: a[i] });
      i += 1;
      j += 1;
      oldNum += 1;
      newNum += 1;
      contextCount += 1;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      lines.push({ kind: 'removed', oldLine: oldNum, newLine: null, text: a[i] });
      i += 1;
      oldNum += 1;
      removedCount += 1;
    } else {
      lines.push({ kind: 'added', oldLine: null, newLine: newNum, text: b[j] });
      j += 1;
      newNum += 1;
      addedCount += 1;
    }
  }

  while (i < n) {
    lines.push({ kind: 'removed', oldLine: oldNum, newLine: null, text: a[i] });
    i += 1;
    oldNum += 1;
    removedCount += 1;
  }

  while (j < m) {
    lines.push({ kind: 'added', oldLine: null, newLine: newNum, text: b[j] });
    j += 1;
    newNum += 1;
    addedCount += 1;
  }

  return { lines, addedCount, removedCount, contextCount };
}

export function formatUnifiedDiff(
  filename: string,
  original: string,
  proposed: string
): string {
  const diff = computeLineDiff(original, proposed);
  const body = diff.lines.map((line) => {
    const prefix = line.kind === 'added' ? '+' : line.kind === 'removed' ? '-' : ' ';
    return `${prefix}${line.text}`;
  });
  return [`--- a/${filename}`, `+++ b/${filename}`, `@@ -1 +1 @@`, ...body].join('\n');
}

/**
 * Generates an explicit, reviewable safe remediation suggestion for common TS/JS security pitfalls.
 */
export function suggestSafeCodeRemediation(sourceCode: string): SecurityPatchProposal {
  let next = sourceCode;
  const appliedFixes: string[] = [];

  if (/\beval\s*\(/.test(next)) {
    next = next.replace(/\beval\s*\(([^)]+)\)/g, 'JSON.parse(String($1))');
    appliedFixes.push('Nahrazeno eval(...) za bezpečnější JSON.parse(String(...)) bez spuštění kódu.');
  }

  if (/\.innerHTML\s*=/.test(next)) {
    next = next.replace(/\.innerHTML\s*=/g, '.textContent =');
    appliedFixes.push('Nahrazeno .innerHTML za .textContent proti XSS injekci.');
  }

  if (/new Function\s*\(/.test(next)) {
    next = next.replace(/new Function\s*\(/g, '/* BLOCKED_DYNAMIC_FN */ ((');
    appliedFixes.push('Označen a zablokován dynamický konstruktor new Function.');
  }

  if (/\bprocess\.env\.[A-Z0-9_]+\b/.test(next) && !/validateEnv/.test(next)) {
    next = `// Bezpečná validace vstupu před použitím v produkci\n${next}`;
    appliedFixes.push('Přidána hlavička upozornění pro kontrolu čtení proměnných prostředí.');
  }

  if (/SELECT\s+.*\$\{[^}]+\}/i.test(next)) {
    next = next.replace(
      /(SELECT\s+[^`'"]+)\$\{([^}]+)\}/gi,
      '$1? /* Použijte parametrizovaný dotaz místo interpolace ($2) */'
    );
    appliedFixes.push('Interpolace v SQL dotazu nahrazena parametrickým zástupcem ?.');
  }

  if (appliedFixes.length === 0) {
    if (!next.includes('strictNullChecks') && !next.includes('validateInput')) {
      next = `${next.trimEnd()}\n\nexport function assertSafeInput(value: string): string {\n  const clean = value.trim();\n  if (!clean) throw new Error('Vstup nesmí být prázdný.');\n  return clean;\n}\n`;
      appliedFixes.push('Doplněna čistá validační funkce assertSafeInput() pro otestování v sandboxu.');
    }
  }

  return {
    patchedCode: next,
    appliedFixes,
  };
}
