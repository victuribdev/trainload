#!/usr/bin/env node
import { parseArgs } from "node:util";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createServer } from "./server.ts";

const { values } = parseArgs({ options: { root: { type: "string" } } });
const server = createServer({ root: values.root ?? process.cwd() });
await server.connect(new StdioServerTransport());
