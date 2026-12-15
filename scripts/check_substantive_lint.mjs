import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";

export function summarizeLint(report) {
  if (!Array.isArray(report) || !report.length) throw Error("Invalid ESLint report");
  const result = { formatting: 0, substantive: 0, warnings: 0 };
  for (const file of report) {
    if (!Array.isArray(file.messages)) throw Error("Invalid ESLint file report");
    for (const message of file.messages) {
      if (message.fatal || message.severity === 2) {
        if (!message.fatal && message.ruleId === "prettier/prettier") result.formatting++;
        else result.substantive++;
      } else if (message.severity === 1) result.warnings++;
      else throw Error("Unknown ESLint severity");
    }
  }
  return result;
}

export function passesQualityBudget(summary, limits) {
  if (!Number.isSafeInteger(limits.formatting) || limits.formatting < 0 ||
      !Number.isSafeInteger(limits.warnings) || limits.warnings < 0)
    throw Error("Invalid ESLint debt limits");
  return summary.substantive === 0 && summary.formatting <= limits.formatting &&
    summary.warnings <= limits.warnings;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const summary = summarizeLint(JSON.parse(readFileSync(process.argv[2], "utf8")));
  console.log("ESLint errors: formatting=" + summary.formatting + ", substantive=" + summary.substantive + "; warnings=" + summary.warnings);
  // Explicit measured debt ceiling, not a rule exception or a claim of
  // clean formatting. Future improvements must lower this committed limit.
  const limits = JSON.parse(readFileSync(process.argv[3], "utf8"));
  if (!passesQualityBudget(summary, limits)) {
    console.error("ESLint quality budget exceeded");
    process.exitCode = 1;
  }
}
