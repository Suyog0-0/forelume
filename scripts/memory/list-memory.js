/**
 * Purpose: list timestamped memory records in chronological order without changing them.
 * Usage: node scripts/memory/list-memory.js
 * Required arguments: none.
 * Example: npm run memory:list
 * Expected output: one UTC filename per historical record, or a clear empty-state message.
 * Errors: reports an unreadable memory directory and does not modify any files.
 */
import { memoryFiles } from "../_context-utils.js";

const files = await memoryFiles();
if (files.length) files.forEach((name) => console.log(name));
else console.log("No timestamped memory records exist.");
