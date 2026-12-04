import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const memoryDir = path.join(projectRoot, ".ai", "memory");
export const memoryPattern = /^memory-(\d{4}-\d{2}-\d{2}-\d{2}-\d{2}-\d{2})\.md$/;
export const pathFromRoot = (...segments: string[]): string => path.join(projectRoot, ...segments);

export function utcTimestamp(date: Date = new Date()): { display: string; file: string } {
  const stamp = date.toISOString().replace(/\.\d{3}Z$/, "Z");
  return {
    display: stamp.replace("T", " ").replace("Z", " UTC"),
    file: stamp.slice(0, 19).replace("T", "-").replaceAll(":", "-"),
  };
}

export async function memoryFiles(): Promise<string[]> {
  const entries = await fs.readdir(memoryDir, { withFileTypes: true });
  return entries.filter((entry) => entry.isFile() && memoryPattern.test(entry.name)).map((entry) => entry.name).sort();
}

export async function readText(relativePath: string): Promise<string> {
  return fs.readFile(pathFromRoot(relativePath), "utf8");
}

export function option(args: readonly string[], name: string): string | undefined {
  const index = args.indexOf(name);
  return index === -1 ? undefined : args[index + 1];
}

export function requireOption(args: readonly string[], name: string): string {
  const value = option(args, name);
  if (!value || value.startsWith("--")) throw new Error(`${name} requires a non-empty value.`);
  return value;
}

export function singleLine(value: string): string {
  return value.replace(/[\r\n]+/g, " ").trim();
}
