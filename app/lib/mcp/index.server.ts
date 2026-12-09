import { createMcpServer } from "./server";
import { instructions, PROMPTS, TOOLS } from "./tools";

export const mcpServer = createMcpServer({ tools: TOOLS, prompts: PROMPTS, instructions });
