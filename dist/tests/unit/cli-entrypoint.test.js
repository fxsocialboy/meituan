import { describe, expect, it } from "vitest";
describe("CLI entrypoint", () => {
    it("declares a no-argument branch that starts chat mode", async () => {
        const fs = await import("node:fs/promises");
        const source = await fs.readFile(new URL("../../src/cli/index.ts", import.meta.url), "utf-8");
        expect(source).toContain("async function runChatMode()");
        expect(source).toContain("if (process.argv.slice(2).length === 0)");
        expect(source).toContain("await runChatMode()");
    });
});
